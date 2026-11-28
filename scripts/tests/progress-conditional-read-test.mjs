import assert from 'node:assert/strict'
import { test } from 'node:test'
import { progressReadBody, resolveProgressRead, fetchProgressWithCache } from '../../src/lib/progressConditionalRead.mjs'

const snapshot = { version: 1, savedAt: 123, storage: { 'hyperion-history': 'example' } }
const cache = { userId: 'alice', hash: 'a'.repeat(64), updatedAt: '2026-11-29T01:00:00Z', snapshot }

test('a known same-owner snapshot requests only a conditional progress read', () => {
  assert.deepEqual(progressReadBody(cache, 'alice'), { action: 'read', known_snapshot_hash: cache.hash })
  assert.deepEqual(progressReadBody(cache, 'bob'), { action: 'read' })
  assert.deepEqual(progressReadBody(null, 'alice'), { action: 'read' })
})

test('an explicitly matching server hash restores only that account cached snapshot', () => {
  const server = { not_modified: true, snapshot_hash: cache.hash, updated_at: cache.updatedAt }
  const resolved = resolveProgressRead(server, cache, 'alice')
  assert.equal(resolved.retryFull, false)
  assert.deepEqual(resolved.data?.data, snapshot)
  assert.equal(resolved.data?.updated_at, cache.updatedAt)
  resolved.data.data.storage['hyperion-history'] = 'changed locally'
  assert.equal(cache.snapshot.storage['hyperion-history'], 'example', 'a restore cannot mutate the verified cache')
})

test('a missing or mismatched cache never turns a not-modified reply into empty cloud data', () => {
  const server = { not_modified: true, snapshot_hash: cache.hash, updated_at: cache.updatedAt }
  for (const [known, owner] of [[null, 'alice'], [cache, 'bob'], [{ ...cache, hash: 'b'.repeat(64) }, 'alice'], [{ ...cache, updatedAt: 'stale' }, 'alice']]) {
    assert.deepEqual(resolveProgressRead(server, known, owner), { retryFull: true })
  }
})

test('a full server response always overrides cached content', () => {
  const fresh = { data: { version: 1, savedAt: 456 }, snapshot_hash: 'b'.repeat(64), updated_at: 'new' }
  assert.deepEqual(resolveProgressRead(fresh, cache, 'alice'), { retryFull: false, data: fresh })
  assert.deepEqual(resolveProgressRead({ data: null, updated_at: null }, cache, 'alice'), { retryFull: false, data: { data: null, updated_at: null } })
})

test('the read flow returns verified cached data after one conditional request', async () => {
  const calls = []
  const result = await fetchProgressWithCache(async body => {
    calls.push(body)
    return { data: { not_modified: true, snapshot_hash: cache.hash, updated_at: cache.updatedAt }, error: null }
  }, cache, 'alice')
  assert.deepEqual(result.data, snapshot)
  assert.deepEqual(calls, [{ action: 'read', known_snapshot_hash: cache.hash }])
})

test('the read flow retries a mismatched acknowledgement exactly once with a full request', async () => {
  const calls = []
  const updated = { data: { version: 1, savedAt: 999 }, snapshot_hash: 'b'.repeat(64), updated_at: 'new' }
  const result = await fetchProgressWithCache(async body => {
    calls.push(body)
    return { data: calls.length === 1 ? { not_modified: true, snapshot_hash: 'b'.repeat(64), updated_at: 'new' } : updated, error: null }
  }, cache, 'alice')
  assert.equal(result, updated)
  assert.deepEqual(calls, [{ action: 'read', known_snapshot_hash: cache.hash }, { action: 'read' }])
})

test('the read flow never accepts an unverifiable full retry or a network error', async () => {
  await assert.rejects(fetchProgressWithCache(async () => ({ data: null, error: new Error('offline') }), cache, 'alice'), /offline/)
  await assert.rejects(fetchProgressWithCache(async () => ({ data: { not_modified: true, snapshot_hash: 'b'.repeat(64) }, error: null }), cache, 'alice'), /Full progress read/)
})
