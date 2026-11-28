// Sync only stable question-bank identifiers shared with Android. Device-only
// Free Reviewer examples and fingerprint fallbacks are intentionally excluded.
const canonicalIds = {
  DECK_OIC_NW: /^D-F[1-3]-C\d+(?:-P\d+)?-\d{3,}$/,
  GMDSS_GOC: /^G-C[12]-P\d+-\d{3,}$/,
  ENGINE_OIC_EW: /^EW-C\d+-\d{3,}$/,
  DECK_MGT: /^DM-C\d+-\d{3,}$/,
  ENGINE_MGT: /^EM-C\d+-\d{3,}$/
}

export function isCloudMasteryMark(mark) {
  return mark && typeof mark === 'object' && !Array.isArray(mark) &&
    Object.hasOwn(canonicalIds, mark.track_id) &&
    typeof mark.question_id === 'string' && mark.question_id.length <= 160 &&
    canonicalIds[mark.track_id].test(mark.question_id) &&
    typeof mark.mastered === 'boolean' && Number.isSafeInteger(mark.changed_at_ms) &&
    mark.changed_at_ms > 0 && mark.changed_at_ms <= 999999999999999
}

export function mergeCloudMasteryMarks(local, remote) {
  const merged = new Map()
  for (const mark of [...local, ...remote]) {
    if (!isCloudMasteryMark(mark)) continue
    const id = mark.track_id + ':' + mark.question_id
    const previous = merged.get(id)
    if (!previous || mark.changed_at_ms > previous.changed_at_ms ||
      (mark.changed_at_ms === previous.changed_at_ms && previous.mastered && !mark.mastered)) {
      merged.set(id, { track_id: mark.track_id, question_id: mark.question_id, mastered: mark.mastered, changed_at_ms: mark.changed_at_ms })
    }
  }
  return [...merged.values()].sort((a, b) => (a.track_id + ':' + a.question_id).localeCompare(b.track_id + ':' + b.question_id))
}

export function serializeCloudMastery(marks) {
  const value = JSON.stringify(mergeCloudMasteryMarks(marks, []))
  if (value.length > 262144 || JSON.parse(value).length > 3000) throw new Error('Mastery cloud capacity reached; marks remain safely stored on this device.')
  return value
}

export function isMasteryCloudCapacityError(error) {
  return error instanceof Error && error.message.startsWith('Mastery cloud capacity reached;')
}
