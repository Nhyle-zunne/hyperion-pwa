// A conditional response contains no snapshot. Reuse an in-memory copy only
// when the server confirms the exact account-bound hash and row revision.
export function progressReadBody(cache, userId) {
  return cache?.userId === userId && /^[a-f0-9]{64}$/.test(cache.hash)
    ? { action: 'read', known_snapshot_hash: cache.hash }
    : { action: 'read' }
}

export function resolveProgressRead(response, cache, userId) {
  if (response?.not_modified !== true) return { retryFull: false, data: response }
  if (!cache || cache.userId !== userId || response.snapshot_hash !== cache.hash || response.updated_at !== cache.updatedAt) {
    return { retryFull: true }
  }
  return { retryFull: false, data: { ...response, data: structuredClone(cache.snapshot) } }
}

export async function fetchProgressWithCache(invoke, cache, userId) {
  const first = await invoke(progressReadBody(cache, userId))
  if (first.error) throw first.error
  const resolved = resolveProgressRead(first.data, cache, userId)
  if (!resolved.retryFull) return resolved.data
  const full = await invoke({ action: 'read' })
  if (full.error) throw full.error
  if (full.data?.not_modified === true) throw new Error('Full progress read was not returned.')
  return full.data
}
