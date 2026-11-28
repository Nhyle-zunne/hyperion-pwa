import assert from 'node:assert/strict'

type Handler = (request: Request) => Promise<Response>

Deno.test('retired incremental section endpoints require the bookmarks protocol and never touch old RPCs', async () => {
  const user = '11111111-1111-4111-8111-111111111111'
  const originalFetch = globalThis.fetch
  const originalServe = Deno.serve
  let handler: Handler | undefined
  let remoteCalls = 0

  Object.assign(Deno, { serve: (fn: Handler) => { handler = fn; return {} } })
  Deno.env.set('SUPABASE_URL', 'http://fixture.invalid')
  Deno.env.set('SUPABASE_ANON_KEY', 'fixture-anon')
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'fixture-service')
  globalThis.fetch = (async () => {
    remoteCalls++
    throw new Error('Retired section endpoints must not reach the database')
  }) as typeof fetch

  const token = 'fixture.' + btoa(JSON.stringify({ role: 'authenticated', sub: user, exp: Date.now() / 1000 + 600 })) + '.fixture'
  const request = (body: Record<string, unknown>, authorized = true) => handler!(new Request('http://fixture.invalid/functions/v1/learning-progress', {
    method: 'POST', headers: authorized ? { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }))

  try {
    await import('../functions/learning-progress/index.ts')
    assert.equal((await request({ action: 'read-sections', keys: ['hyperion-bookmarks'] }, false)).status, 401)
    for (const action of ['read-sections', 'write-sections', 'recover-saved']) {
      const legacy = await request({ action, keys: ['hyperion-history'], updates: [] })
      assert.equal(legacy.status, 426, `Old clients must upgrade before accessing ${action}`)
      assert.equal((await legacy.json()).upgrade_required, true)

      const compatible = await request({ action, cloud_policy: 'bookmarks-only-v1', keys: ['hyperion-bookmarks'] })
      assert.equal(compatible.status, 410, `${action} is retired even for compatible clients`)
    }
    assert.equal(remoteCalls, 0, 'Historical delta RPCs must never be invoked')
  } finally {
    globalThis.fetch = originalFetch
    Object.assign(Deno, { serve: originalServe })
  }
})
