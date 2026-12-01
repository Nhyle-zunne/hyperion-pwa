import * as adminPolicy from '../../supabase/functions/_shared/adminAccess.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const file = new URL('../../supabase/functions/learning-progress/index.ts', import.meta.url)
const source = await readFile(file, 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText
const userId = '11111111-1111-4111-8111-111111111111'
const token = 'fixture.' + Buffer.from(JSON.stringify({ role: 'authenticated', sub: userId, exp: Date.now()/1000 + 600 })).toString('base64url') + '.fixture'

function setup() {
  let handler
  const calls = []
  const records = []
  const admin = {
    rpc: async (name) => {
      calls.push(name)
      if (name === 'compare_user_learning_progress') return { data: 'missing', error: null }
      if (name === 'get_learning_progress_owned_tracks') return { data: [], error: null }
      throw new Error('Unexpected RPC ' + name)
    },
    from: (name) => ({
      insert: (entry) => {
        records.push({ table: name, entry })
        return { select: () => ({ maybeSingle: async () => ({ data: { updated_at: '2026-11-29T00:00:00Z' }, error: null }) }) }
      }
    })
  }
  const environment = {
    Deno: {
      serve: (fn) => { handler = fn },
      env: { get: (key) => ({ SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'fixture', SUPABASE_SERVICE_ROLE_KEY: 'fixture', ENABLE_LEGACY_CLOUD_SESSION_WRITES: 'true' })[key] ?? '' }
    },
    Request, Response, Headers, TextEncoder, TextDecoder, Blob, CompressionStream, DecompressionStream, URL, crypto, atob,
    console,
    require: (name) => {
      if (name === 'npm:@supabase/supabase-js@2') return { createClient: (_url, key) => key === 'fixture' ? admin : admin }
      if (name.endsWith('/adminAccess.ts')) return adminPolicy
      if (name.endsWith('/activePaidEntitlements.ts')) return { loadActivePaidEntitlements: async () => [] }
      throw new Error('Unexpected import ' + name)
    },
    exports: {}
  }
  vm.runInNewContext(compiled, environment, { filename: 'learning-progress/index.ts' })
  const send = (body) => handler(new Request('https://fixture.invalid/functions/v1/learning-progress', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }))
  return { send, calls, records }
}

test('new cloud session archives are declined rather than falsely acknowledged', async () => {
  const { send, calls, records } = setup()
  const session = { sessionId: 'local-1', track: 'DECK_OIC_NW', questions: [], answers: {}, finished: false }
  for (const body of [
    { action: 'write-session', sessionId: 'local-1', snapshot: session },
    { action: 'write-sessions', sessions: [{ sessionId: 'local-1', snapshot: session }] }
  ]) {
    const response = await send(body)
    assert.equal(response.status, 410, 'Cloud archives are retired; encrypted sessions remain local')
    assert.equal((await response.json()).local_only, true)
  }
  assert.deepEqual(calls, [], 'Retired uploads must not query entitlements or write archives')
  assert.deepEqual(records, [])
})

test('never-licensed free accounts cannot insert any progress row', async () => {
  const { send, records } = setup()
  const response = await send({ action: 'write', cloud_policy: 'bookmarks-only-v1', expected_updated_at: null, data: { version: 1, storage: {}, savedAt: 1 } })
  assert.equal(response.status, 403)
  assert.deepEqual(records, [], 'A free-account write must not create an empty progress snapshot')
})
