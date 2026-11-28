/** Pages needed to resolve offline marks saved before canonical IDs were available. */
export function legacyMasteryRanges(marks) {
  const groups = new Map()
  for (const mark of marks) {
    if (typeof mark?.mastered !== 'boolean' || typeof mark.question_id !== 'string') continue
    const match = /^local:paid:(D-F[1-3]-C\d+|G-C[12]-P\d+|EW-C\d+|DM-C\d+|EM-C\d+)-(\d{3,}):[a-f0-9]{64}$/.exec(mark.question_id)
    if (!match) continue
    const prefix = match[1]
    const track = prefix.startsWith('D-') ? 'DECK_OIC_NW'
      : prefix.startsWith('G-') ? 'GMDSS_GOC'
        : prefix.startsWith('EW-') ? 'ENGINE_OIC_EW'
          : prefix.startsWith('DM-') ? 'DECK_MGT' : 'ENGINE_MGT'
    if (track !== mark.track_id) continue
    const competenceId = prefix.match(/C\d+/)?.[0]
    const part = prefix.match(/-P(\d+)/)?.[1]
    const ordinal = Number(match[2])
    if (!competenceId || !Number.isSafeInteger(ordinal) || ordinal < 1 || ordinal > 100000) continue
    const groupId = track + ':' + prefix
    const group = groups.get(groupId) ?? { track, competenceId, part: part ? Number(part) : undefined, ordinals: new Set() }
    group.ordinals.add(ordinal)
    groups.set(groupId, group)
  }
  const result = []
  for (const group of groups.values()) {
    const ordinals = [...group.ordinals].sort((a, b) => a - b)
    let start = -1, end = -1
    const flush = () => {
      if (start < 0) return
      result.push({ track: group.track, competenceId: group.competenceId, part: group.part,
        offset: start - 1, limit: end - start + 1 })
    }
    for (const ordinal of ordinals) {
      if (start < 0) { start = end = ordinal; continue }
      if (ordinal - end <= 25 && ordinal - start < 200) { end = ordinal; continue }
      flush()
      start = end = ordinal
    }
    flush()
  }
  return result
}
