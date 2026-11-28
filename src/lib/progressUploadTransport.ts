type ProgressResponse = { data: any; error: any }
type ProgressInvoke = (body: Record<string, unknown>, accessToken: string) => Promise<ProgressResponse>

type ProgressTransport = {
  url?: string
  anonKey?: string
  fetcher?: typeof fetch
}

/** Reuse the Edge Function's gzip request contract for large progress and archive writes. */
export async function invokeCompressedProgressWrite(
  body: Record<string, unknown>,
  accessToken: string,
  canSend: () => boolean,
  invoke: ProgressInvoke,
  { url, anonKey, fetcher = fetch }: ProgressTransport
): Promise<ProgressResponse> {
  if (!canSend()) return { data: null, error: new Error('Cloud synchronization paused.') }
  const serialized = JSON.stringify(body)
  if (
    typeof CompressionStream === 'undefined' ||
    !url || !anonKey ||
    new TextEncoder().encode(serialized).byteLength < 4096
  ) {
    return invoke(body, accessToken)
  }

  const compressedBody = await new Response(
    new Blob([serialized]).stream().pipeThrough(new CompressionStream('gzip'))
  ).arrayBuffer()

  if (!canSend()) return { data: null, error: new Error('Cloud synchronization paused.') }
  const response = await fetcher(`${url}/functions/v1/learning-progress`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip'
    },
    body: compressedBody
  })
  const data = await response.json()
  if (!response.ok) {
    const error = new Error(
      typeof data?.error === 'string' ? data.error : 'The progress service rejected the save.'
    ) as Error & { context?: { status: number } }
    error.context = { status: response.status }
    return { data: null, error }
  }
  return { data, error: null }
}
