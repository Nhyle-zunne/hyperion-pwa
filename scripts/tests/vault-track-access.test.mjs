import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveTrackRouteSelection } from '../../src/lib/trackRouteSelection.mjs'

const tracks = {
  oic_nw: 'DECK_OIC_NW',
  gmdss: 'GMDSS_GOC',
  engine_ew: 'ENGINE_OIC_EW',
  deck_mgt: 'DECK_MGT',
  engine_mgt: 'ENGINE_MGT'
}

test('resolves a canonical track ID to its route alias without changing entitlement scope', () => {
  assert.deepEqual(resolveTrackRouteSelection('GMDSS_GOC', tracks, 'oic_nw'), {
    key: 'gmdss', track: 'GMDSS_GOC'
  })
})

test('preserves existing lowercase route aliases', () => {
  assert.deepEqual(resolveTrackRouteSelection('gmdss', tracks, 'oic_nw'), {
    key: 'gmdss', track: 'GMDSS_GOC'
  })
})

test('normalizes every canonical track ID to its matching route alias', () => {
  for (const [key, track] of Object.entries(tracks)) {
    assert.deepEqual(resolveTrackRouteSelection(track, tracks, 'oic_nw'), { key, track })
  }
})

test('unknown and missing tracks retain the safe default route', () => {
  const fallback = { key: 'oic_nw', track: 'DECK_OIC_NW' }
  assert.deepEqual(resolveTrackRouteSelection('not-a-track', tracks, 'oic_nw'), fallback)
  assert.deepEqual(resolveTrackRouteSelection(null, tracks, 'oic_nw'), fallback)
})

import { readFileSync } from 'node:fs'

test('online saved-question authorization checks the server before using the local free-sample match', () => {
  const source = readFileSync(new URL('../../src/lib/questionBank.ts', import.meta.url), 'utf8')
  const start = source.indexOf('export async function authorizeQuestionSetAccess')
  const end = source.indexOf('export async function authorizeQuestionSet(', start)
  assert.notEqual(start, -1)
  assert.notEqual(end, -1)
  const policy = source.slice(start, end)
  const serverAuthorization = policy.indexOf('if (supabase)')
  const localFreeSampleShortcut = policy.indexOf('if (!supabase && await matchesSavedFreeQuestionSet')
  assert.notEqual(serverAuthorization, -1)
  assert.ok(localFreeSampleShortcut > serverAuthorization,
    'a local public-sample match must not override the server-verified paid entitlement')
})
