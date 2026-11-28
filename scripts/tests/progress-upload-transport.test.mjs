import assert from 'node:assert/strict'
import { test } from 'node:test'
import { invokeCompressedProgressWrite } from '../../src/lib/progressUploadTransport.ts'

const config = { url: 'https://example.supabase.co', anonKey: 'public-anon-key' }
const largeBody = {
  action: 'write-sessions',
  sessions: [{ sessionId: 'session-1', snapshot: { finished: false, questions: Array.from({ length: 100 }, (_, i) => ({ id: `item-${i}`, text: 'Repeated question wording for upload compression '.repeat(6) })) } }]
}

test('small uploads keep the Supabase invocation and authorization token', async () => {
  const calls = []
  const result = await invokeCompressedProgressWrite({ action: 'write-sessions', sessions: [] }, 'token', () => true,
    async (body, token) => { calls.push({ body, token }); return { data: { ok: true }, error: null } },
    { ...config, fetcher: async () => { throw new Error('small uploads should not use fetch') } })
  assert.deepEqual(result, { data: { ok: true }, error: null })
  assert.deepEqual(calls, [{ body: { action: 'write-sessions', sessions: [] }, token: 'token' }])
})

test('large archive uploads use gzip without modifying the JSON or acknowledgements', async () => {
  let seen = null
  const result = await invokeCompressedProgressWrite(largeBody, 'owner-jwt', () => true,
    async () => { throw new Error('large uploads should use compressed fetch') },
    { ...config, fetcher: async (url, options) => {
      const bytes = await new Response(options.body).arrayBuffer()
      const decoded = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
      seen = { url, headers: options.headers, bytes: bytes.byteLength, decoded }
      return new Response(JSON.stringify({ ok: true, sessionIds: ['session-1'] }), { status: 200 })
    } })
  assert.deepEqual(result, { data: { ok: true, sessionIds: ['session-1'] }, error: null })
  assert.equal(seen.url, 'https://example.supabase.co/functions/v1/learning-progress')
  assert.equal(seen.headers.Authorization, 'Bearer owner-jwt')
  assert.equal(seen.headers.apikey, 'public-anon-key')
  assert.equal(seen.headers['Content-Encoding'], 'gzip')
  assert.deepEqual(seen.decoded, largeBody)
  assert.ok(seen.bytes < JSON.stringify(largeBody).length / 4, 'repeated archive content compresses')
})

test('HTTP failures return status for existing archive retry backoff', async () => {
  const result = await invokeCompressedProgressWrite(largeBody, 'token', () => true,
    async () => { throw new Error('should be compressed') },
    { ...config, fetcher: async () => new Response(JSON.stringify({ error: 'Revision conflict' }), { status: 409 }) })
  assert.equal(result.data, null)
  assert.match(result.error.message, /Revision conflict/)
  assert.equal(result.error.context.status, 409)
})

test('missing gzip configuration falls back to the existing Supabase invocation', async () => {
  let called = false
  const result = await invokeCompressedProgressWrite(largeBody, 'token', () => true,
    async (body) => { called = true; assert.deepEqual(body, largeBody); return { data: { ok: true }, error: null } },
    { url: '', anonKey: '' })
  assert.equal(called, true)
  assert.equal(result.data.ok, true)
})

test('browsers without CompressionStream keep the original upload path', async () => {
  const previous = globalThis.CompressionStream
  globalThis.CompressionStream = undefined
  try {
    const result = await invokeCompressedProgressWrite(largeBody, 'token', () => true,
      async (body) => { assert.deepEqual(body, largeBody); return { data: { ok: true }, error: null } }, config)
    assert.equal(result.data.ok, true)
  } finally {
    globalThis.CompressionStream = previous
  }
})

test('revoked account access prevents network requests before and after compression', async () => {
  for (const accesses of [[false], [true, false]]) {
    let checks = 0
    const result = await invokeCompressedProgressWrite(largeBody, 'token', () => accesses[Math.min(checks++, accesses.length - 1)],
      async () => { throw new Error('revoked owner should not invoke') },
      { ...config, fetcher: async () => { throw new Error('revoked owner should not fetch') } })
    assert.equal(result.data, null)
    assert.match(result.error.message, /paused/)
  }
})
