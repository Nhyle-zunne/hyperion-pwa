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
