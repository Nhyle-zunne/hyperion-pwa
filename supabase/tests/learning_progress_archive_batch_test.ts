import assert from 'node:assert/strict'

type Handler = (req: Request) => Promise<Response>

Deno.test('retired session archive batches never reach storage, even with a legacy override', async () => {
  const user = '11111111-1111-4111-8111-111111111111'
  const originalFetch = globalThis.fetch
  const originalServe = Deno.serve
  let handler: Handler | undefined
  let remoteCalls = 0

  Object.assign(Deno, { serve: (fn: Handler) => { handler = fn; return {} } })
  Deno.env.set('SUPABASE_URL', 'http://fixture.invalid')
  Deno.env.set('SUPABASE_ANON_KEY', 'fixture-anon')
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'fixture-service')
  Deno.env.set('ENABLE_LEGACY_CLOUD_SESSION_WRITES', 'true')
  globalThis.fetch = (async () => {
    remoteCalls++
    throw new Error('Retired archive uploads must never access the database')
  }) as typeof fetch

  const token = 'fixture.' + btoa(JSON.stringify({ role: 'authenticated', sub: user, exp: Date.now() / 1000 + 600 })) + '.fixture'
  const send = (body: unknown, authorized = true) => handler!(new Request('http://fixture.invalid/functions/v1/learning-progress', {
    method: 'POST', headers: authorized ? { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }))
  const snapshot = { sessionId: 'audit-1', track: 'DECK_OIC_NW', questions: [], answers: {} }

  try {
    await import('../functions/learning-progress/index.ts')
    assert.equal((await send({ action: 'write-sessions', sessions: [{ sessionId: 'audit-1', snapshot }] }, false)).status, 401)
    for (const body of [
      { action: 'write-sessions', sessions: [{ sessionId: 'audit-1', snapshot }] },
      { action: 'write-sessions', sessions: [] },
      { action: 'write-sessions', sessions: [{ sessionId: 'wrong', snapshot }] },
      { action: 'write-session', sessionId: 'audit-1', snapshot }
    ]) {
      const response = await send(body)
      assert.equal(response.status, 410)
      assert.equal((await response.json()).local_only, true)
    }
    assert.equal(remoteCalls, 0, 'No archive RPC, entitlement request or fallback upsert is permitted')
  } finally {
    globalThis.fetch = originalFetch
    Object.assign(Deno, { serve: originalServe })
    Deno.env.delete('ENABLE_LEGACY_CLOUD_SESSION_WRITES')
  }
})
