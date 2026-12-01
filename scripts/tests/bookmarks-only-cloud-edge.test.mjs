import * as adminPolicy from '../../supabase/functions/_shared/adminAccess.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = await readFile(new URL('../../supabase/functions/learning-progress/index.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const userId = '11111111-1111-4111-8111-111111111111'
const token = 'fixture.' + Buffer.from(JSON.stringify({ role: 'authenticated', sub: userId, exp: Date.now() / 1000 + 600 })).toString('base64url') + '.fixture'

function setup({ paid = false, current = paid, row = null } = {}) {
  let handler
  const calls = []
  const records = []
  const admin = {
    rpc: async (name, body) => {
      calls.push([name, body])
      if (name === 'get_learning_progress_owned_tracks') return { data: paid ? [{ track_id: 'DECK_OIC_NW' }] : [], error: null }
      if (name === 'compare_user_learning_progress') return { data: row ? 'changed' : 'missing', error: null }
      throw new Error('Unexpected RPC ' + name)
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      insert: entry => {
        records.push(entry)
        return { select: () => ({ maybeSingle: async () => ({ data: { updated_at: '2026-11-29T00:00:00Z' }, error: null }) }) }
      }
    })
  }
  const env = {
    Deno: { serve: fn => { handler = fn }, env: { get: key => ({ SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' })[key] ?? '' } },
    Request, Response, Headers, TextEncoder, TextDecoder, Blob, CompressionStream, DecompressionStream, URL, crypto, atob,
    console,
    require: name => {
      if (name === 'npm:@supabase/supabase-js@2') return { createClient: () => admin }
      if (name.endsWith('/adminAccess.ts')) return adminPolicy
      if (name.endsWith('/activePaidEntitlements.ts')) return { loadActivePaidEntitlements: async () => current ? [{ track_id: 'DECK_OIC_NW' }] : [] }
      throw new Error('Unexpected import ' + name)
    }, exports: {}
  }
  vm.runInNewContext(compiled, env)
  return {
    calls, records,
    send: body => handler(new Request('https://fixture.invalid/functions/v1/learning-progress', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }))
  }
}

test('compatible clients read only bookmarks from existing full database snapshots', async () => {
  const previous = {
    data: {
      version: 1, savedAt: 10, activeSession: { questions: [], answers: {}, track: 'DECK_OIC_NW' },
      storage: {
        'hyperion-history': 'PRIVATE HISTORY',
        'hyperion-vault': 'PRIVATE MISTAKES',
        'hyperion-bookmarks': JSON.stringify({ version: 0, state: { items: [] } }),
        'hyperion-progress-deletions': JSON.stringify({ version: 1, bookmarks: {}, vault: { PRIVATE: { at: 3, deleted: true } } })
      }
    }, updated_at: '2026-11-29T00:00:00Z'
  }
  const { send } = setup({ row: previous })
  const response = await send({ action: 'read', cloud_policy: 'bookmarks-only-v1' })
  assert.equal(response.status, 200)
  const data = (await response.json()).data
  assert.deepEqual(Object.keys(data.storage).sort(), ['hyperion-bookmarks', 'hyperion-progress-deletions'])
  assert.equal(data.activeSession, null)
  assert.equal(JSON.parse(data.storage['hyperion-progress-deletions']).vault, undefined)
})

test('upgraded clients read compact mastery and old bookmark-only clients ignore it', async () => {
  const mastered = JSON.stringify([
    { track_id: 'DECK_OIC_NW', question_id: 'D-F1-C1-014', mastered: true, changed_at_ms: 100 },
    { track_id: 'GMDSS_GOC', question_id: 'G-C1-P1-006', mastered: false, changed_at_ms: 101 }
  ])
  const row = { data: { version: 1, savedAt: 20, storage: {
    'hyperion-bookmarks': null, 'hyperion-mastered': mastered,
    'hyperion-history': 'NOT A CLOUD RECORD'
  } }, updated_at: '2026-11-29T00:00:00Z' }
  const { send } = setup({ paid: true, row })
  const next = await send({ action: 'read', cloud_policy: 'bookmarks-mastery-v1' })
  assert.equal(next.status, 200)
  assert.deepEqual(JSON.parse((await next.json()).data.storage['hyperion-mastered']), JSON.parse(mastered), 'all existing owned marks must remain visible for merging')
  const previous = await send({ action: 'read', cloud_policy: 'bookmarks-only-v1' })
  assert.equal(previous.status, 200)
  assert.equal((await previous.json()).data.storage['hyperion-mastered'], undefined)
})

test('historically paid user retains past-track mastery when only another track is currently licensed', async () => {
  const marks = JSON.stringify([
    { track_id: 'DECK_OIC_NW', question_id: 'D-F1-C1-014', mastered: true, changed_at_ms: 100 },
    { track_id: 'GMDSS_GOC', question_id: 'G-C1-P1-006', mastered: false, changed_at_ms: 101 }
  ])
  const row = { data: { version: 1, storage: { 'hyperion-mastered': marks } }, updated_at: '2026-11-29T00:00:00Z' }
  const { send } = setup({ paid: true, current: false, row })
  const read = await send({ action: 'read', cloud_policy: 'bookmarks-mastery-v1' })
  assert.equal(read.status, 200)
  assert.deepEqual(JSON.parse((await read.json()).data.storage['hyperion-mastered']), JSON.parse(marks))
})

test('paid upgraded client writes canonical marks but never local or free fallback IDs', async () => {
  const { send, records } = setup({ paid: true })
  const response = await send({ action: 'write', cloud_policy: 'bookmarks-mastery-v1', expected_updated_at: null,
    data: { version: 1, savedAt: 22, storage: { 'hyperion-mastered': JSON.stringify([
      { track_id: 'DECK_OIC_NW', question_id: 'D-F1-C1-014', mastered: true, changed_at_ms: 100 },
      { track_id: 'DECK_OIC_NW', question_id: 'local:free:Q1:123', mastered: true, changed_at_ms: 101 }
    ]) } }
  })
  assert.equal(response.status, 200)
  assert.equal(records.length, 1)
  assert.deepEqual(JSON.parse(records[0].data.storage['hyperion-mastered']).map(row => row.question_id), ['D-F1-C1-014'])
})

test('malformed and oversized mastery payloads cannot reach cloud SQL writes', async () => {
  for (const raw of ['{"wrong":true}', JSON.stringify([{ track_id: 'DECK_OIC_NW', question_id: 'D-F1-C1-014', mastered: 'yes', changed_at_ms: 1 }]), 'x'.repeat(300_000)]) {
    const { send, records } = setup({ paid: true })
    const response = await send({ action: 'write', cloud_policy: 'bookmarks-mastery-v1', expected_updated_at: null,
      data: { version: 1, storage: { 'hyperion-mastered': raw } }
    })
    assert.equal(response.status, 400)
    assert.equal(records.length, 0)
  }
})

test('compatible paid clients cannot store a full study snapshot', async () => {
  const { send, records } = setup({ paid: true })
  const response = await send({
    action: 'write', cloud_policy: 'bookmarks-only-v1', expected_updated_at: null,
    data: { version: 1, savedAt: 1, activeSession: { questions: [], answers: {} }, storage: {
      'hyperion-history': 'PRIVATE HISTORY', 'hyperion-vault': 'PRIVATE MISTAKES',
      'hyperion-progress-deletions': JSON.stringify({ version: 1, bookmarks: {}, vault: { PRIVATE: { at: 3, deleted: true } } })
    } }
  })
  assert.equal(response.status, 200)
  assert.equal(records.length, 1)
  assert.deepEqual(Object.keys(records[0].data.storage).sort(), ['hyperion-bookmarks', 'hyperion-progress-deletions'])
  assert.equal(JSON.parse(records[0].data.storage['hyperion-progress-deletions']).vault, undefined)
})

test('malformed bookmark deletion markers are rejected before saving', async () => {
  const { send, records } = setup({ paid: true })
  const response = await send({
    action: 'write', cloud_policy: 'bookmarks-only-v1', expected_updated_at: null,
    data: { version: 1, savedAt: 1, storage: {
      'hyperion-progress-deletions': JSON.stringify({ version: 1, bookmarks: { Q1: { at: 'invalid', deleted: true } } })
    } }
  })
  assert.equal(response.status, 400)
  assert.equal(records.length, 0)
})

test('old full-snapshot clients cannot read partial cloud data or upload study progress', async () => {
  const { send, calls } = setup()
  for (const action of ['read', 'write', 'read-sections', 'write-sections', 'recover-saved']) {
    const response = await send({ action, data: { version: 1, storage: {} } })
    assert.equal(response.status, 426, `${action} must require a compatible bookmarks-only client`)
  }
  assert.equal(calls.length, 0, 'legacy requests must stop before database access')
})

test('bookmarks-only client cannot use old incremental or recovery endpoints', async () => {
  const { send, calls } = setup()
  for (const action of ['read-sections', 'write-sections', 'recover-saved']) {
    const response = await send({ action, cloud_policy: 'bookmarks-only-v1', keys: ['hyperion-history'] })
    assert.equal(response.status, 410)
  }
  assert.equal(calls.length, 0)
})
