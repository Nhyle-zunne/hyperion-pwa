import assert from 'node:assert/strict'
import { test } from 'node:test'
import { legacyMasteryRanges } from '../../src/lib/masteryLegacyRanges.mjs'

const fingerprint = 'a'.repeat(64)
test('offline paid marks can be reconciled by authenticated canonical pages', () => {
  const marks = [1, 7, 180, 201].map(n => ({
    track_id: 'DECK_OIC_NW', question_id: 'local:paid:D-F1-C7-' + String(n).padStart(3, '0') + ':' + fingerprint, mastered: true
  }))
  assert.deepEqual(legacyMasteryRanges(marks), [
    { track: 'DECK_OIC_NW', competenceId: 'C7', part: undefined, offset: 0, limit: 7 },
    { track: 'DECK_OIC_NW', competenceId: 'C7', part: undefined, offset: 179, limit: 22 }
  ])
})

test('free marks and malformed/question-cross-track marks never trigger paid fetches', () => {
  assert.deepEqual(legacyMasteryRanges([
    { track_id: 'DECK_OIC_NW', question_id: 'local:free:D-F1-C1-001:' + fingerprint, mastered: true },
    { track_id: 'GMDSS_GOC', question_id: 'local:paid:D-F1-C1-001:' + fingerprint, mastered: true },
    { track_id: 'ENGINE_MGT', question_id: 'local:free:EM-C3-005:' + fingerprint, mastered: false },
    { track_id: 'GMDSS_GOC', question_id: 'local:paid:G-C2-P3-022:' + fingerprint, mastered: true }
  ]), [{ track: 'GMDSS_GOC', competenceId: 'C2', part: 3, offset: 21, limit: 1 }])
})

test('unmark tombstones from old offline packs are reconciled too', () => {
  assert.deepEqual(legacyMasteryRanges([
    { track_id: 'ENGINE_OIC_EW', question_id: 'local:paid:EW-C4-011:' + fingerprint, mastered: false },
    { track_id: 'ENGINE_MGT', question_id: 'local:paid:EM-C8-002:' + fingerprint, mastered: false }
  ]), [
    { track: 'ENGINE_OIC_EW', competenceId: 'C4', part: undefined, offset: 10, limit: 1 },
    { track: 'ENGINE_MGT', competenceId: 'C8', part: undefined, offset: 1, limit: 1 }
  ])
})
