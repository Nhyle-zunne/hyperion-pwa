import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { createClient } from '@supabase/supabase-js'
import ts from 'typescript'

const compile = name => ts.transpileModule(
  readFileSync(new URL(`../../supabase/functions/reconcile-google-play-subscriptions/${name}`, import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText
const noop = { exports: {} }
vm.runInNewContext(compile('noop.ts'), noop)
const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'pem', type: 'pkcs8' })

function fixture({ failBatch = false, failIndividual = false, stale = false } = {}) {
  const links = Array.from({ length: 6 }, (_, index) => ({
    id: `00000000-0000-4000-8000-00000000000${6 - index}`,
    user_id: `10000000-0000-4000-8000-00000000000${index}`,
    last_reconciliation_attempt_at: `2026-11-20T12:00:0${index}.123456+00:00`,
    subscription_state: 'SUBSCRIPTION_STATE_ACTIVE',
    purchase_token: `fixture-token-${index}`,
    purchase_token_sha256: createHash('sha256').update(`fixture-token-${index}`).digest('hex'),
  }))
  const stamps = []
  const verified = []
  const changes = []
  const json = (body, status = 200) => Response.json(body, { status })
  const dbFetch = async (input, init) => {
    const url = new URL(input)
    const endpoint = url.pathname.split('/').at(-1)
    if (endpoint === 'verify_google_play_reconciliation_cron_token') return json(true)
    if (endpoint === 'sync_google_play_subscription_atomic') {
      changes.push(JSON.parse(init.body))
      return json(null)
    }
    if (endpoint === 'google_play_entitlements') return json([])
    assert.equal(endpoint, 'google_play_purchase_links')
    if (init.method === 'GET') {
      assert.equal(url.searchParams.get('order'), 'last_reconciliation_attempt_at.asc,id.asc')
      assert.equal(url.searchParams.get('limit'), '20')
      return json(links)
    }
    assert.equal(init.method, 'PATCH')
    assert.equal(url.searchParams.get('subscription_state'), 'neq.SUBSCRIPTION_STATE_REPLACED')
    assert.equal(url.searchParams.get('select'), 'id')
    assert.ok(Number.isFinite(Date.parse(JSON.parse(init.body).last_reconciliation_attempt_at)))
    const orFilter = url.searchParams.get('or')
    const selected = links.filter(link => orFilter
      ? orFilter.includes(`and(id.eq.${link.id},user_id.eq.${link.user_id},last_reconciliation_attempt_at.eq.${link.last_reconciliation_attempt_at})`)
      : url.searchParams.get('id') === `eq.${link.id}`
        && url.searchParams.get('user_id') === `eq.${link.user_id}`
        && url.searchParams.get('last_reconciliation_attempt_at') === `eq.${link.last_reconciliation_attempt_at}`)
    assert.ok(selected.length > 0)
    stamps.push(selected.map(link => link.purchase_token))
    if ((failBatch && orFilter && stamps.length === 1) || (failIndividual && !orFilter && selected[0] === links[1])) {
      return json({ message: 'Write failed' }, 503)
    }
    return json(selected.filter(link => !(stale && link === links[1])).reverse().map(({ id }) => ({ id })))
  }
  const googleFetch = async input => {
    const url = new URL(input)
    if (url.hostname === 'oauth2.googleapis.com') return json({ access_token: 'fixture', expires_in: 3600 })
    assert.equal(url.hostname, 'androidpublisher.googleapis.com')
    const token = url.pathname.split('/').at(-1)
    verified.push(token)
    if (token === links[2].purchase_token) return json({}, 404)
    return json({ subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', lineItems: [{
      productId: 'hyperion_oic_nw_pass', expiryTime: '2099-01-01T00:00:00.000Z',
    }] })
  }
  const env = {
    SUPABASE_URL: 'https://fixture.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'fixture@example.invalid', private_key: privateKey }),
  }
  let handler
  vm.runInNewContext(compile('index.ts'), {
    exports: {},
    require: name => name === './noop.ts' ? noop.exports : {
      createClient: (url, key, options) => createClient(url, key, { ...options, global: { fetch: dbFetch } }),
    },
    Deno: { serve: fn => { handler = fn }, env: { get: key => env[key] } },
    crypto, btoa, atob, TextEncoder, Uint8Array, URLSearchParams, Response, fetch: googleFetch,
    console: { warn() {} },
  })
  return {
    stamps, verified, changes,
    send: async () => {
      const response = await handler(new Request('https://fixture.invalid', {
        method: 'POST',
        headers: { 'x-hyperion-google-play-reconcile-token': 'x'.repeat(48) },
      }))
      assert.equal(response.status, 200)
      return response.json()
    },
  }
}

const order = Array.from({ length: 6 }, (_, index) => `fixture-token-${index}`)

test('claims in small batches, verifies in selected order, and still revokes a missing Google token', async () => {
  const run = fixture()
  const response = await run.send()
  assert.deepEqual(run.stamps, [order.slice(0, 4), order.slice(4)])
  assert.deepEqual(run.verified, order)
  assert.equal(response.revoked, 1)
  assert.equal(response.verified, 5)
  assert.equal(run.changes[2].p_subscription_state, 'SUBSCRIPTION_STATE_EXPIRED')
  assert.deepEqual(run.changes[2].p_entitlements, [])
})

test('falls back after a batch write error and skips only the failed individual write', async () => {
  const run = fixture({ failBatch: true, failIndividual: true })
  const response = await run.send()
  assert.deepEqual(run.stamps, [order.slice(0, 4), ...order.slice(0, 4).map(token => [token]), order.slice(4)])
  assert.deepEqual(run.verified, order.filter((_, index) => index !== 1))
  assert.equal(response.failed, 1)
  assert.equal(response.revoked, 1)
})

test('does not verify a stale selection unconfirmed by the guarded update', async () => {
  const run = fixture({ stale: true })
  const response = await run.send()
  assert.equal(run.stamps.length, 2)
  assert.deepEqual(run.verified, order.filter((_, index) => index !== 1))
  assert.equal(response.failed, 1)
})
