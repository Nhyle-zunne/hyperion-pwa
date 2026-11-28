import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isCloudMasteryMark, isMasteryCloudCapacityError, mergeCloudMasteryMarks, serializeCloudMastery } from '../../src/lib/masteryCloudPolicy.mjs'

const question = 'D-F1-C1-014'
const track_id = 'DECK_OIC_NW'

test('only canonical paid-bank marks are eligible for cloud', () => {
  assert.equal(isCloudMasteryMark({ track_id, question_id: question, mastered: true, changed_at_ms: 100 }), true)
  assert.equal(isCloudMasteryMark({ track_id, question_id: 'local:free:1', mastered: true, changed_at_ms: 100 }), false)
  assert.equal(isCloudMasteryMark({ track_id, question_id: 'G-C1-P10-004', mastered: true, changed_at_ms: 100 }), false)
  assert.equal(isCloudMasteryMark({ track_id, question_id: question, mastered: true, changed_at_ms: 0 }), false)
})

test('newer unmark survives two-device merges and tie favors unmark', () => {
  const older = { track_id, question_id: question, mastered: true, changed_at_ms: 100 }
  const removed = { ...older, mastered: false, changed_at_ms: 110 }
  assert.deepEqual(mergeCloudMasteryMarks([older], [removed]), [removed])
  assert.deepEqual(mergeCloudMasteryMarks([removed], [older]), [removed])
  assert.deepEqual(mergeCloudMasteryMarks([older], [{ ...removed, changed_at_ms: 100 }]), [{ ...removed, changed_at_ms: 100 }])
})

test('serialized mastery excludes local-only entries and retains removal markers', () => {
  const removed = { track_id, question_id: question, mastered: false, changed_at_ms: 110 }
  const raw = serializeCloudMastery([removed, { ...removed, question_id: 'local:free:1' }])
  assert.deepEqual(JSON.parse(raw), [removed])
})

test('capacity overflow is distinguishable from malformed cloud data so bookmarks can still sync', () => {
  const largeSet = Array.from({ length: 3001 }, (_, index) => ({
    track_id, question_id: `D-F1-C1-${String(index + 1).padStart(3, '0')}`,
    mastered: true, changed_at_ms: index + 1
  }))
  assert.throws(() => serializeCloudMastery(largeSet), error => isMasteryCloudCapacityError(error))
  assert.equal(isMasteryCloudCapacityError(new Error('Invalid cloud mastery records')), false)
})
