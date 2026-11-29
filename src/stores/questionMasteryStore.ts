import { openDB, type DBSchema } from 'idb'
import { create } from 'zustand'
import { localProgressIdentity, subscribeLocalProgressReady } from '../lib/localProgressIdentity'
import { fingerprintQuestion } from '../lib/questionFingerprint.mjs'
import { isCloudMasteryMark, mergeCloudMasteryMarks, serializeCloudMastery, type CloudMasteryMark } from '../lib/masteryCloudPolicy.mjs'
import { legacyMasteryRanges } from '../lib/masteryLegacyRanges.mjs'
import type { Question, TrackId } from '../types/question'

type Owner = string | null
type MasteryChange = {
  track_id: TrackId
  question_id: string
  mastered: boolean
  changed_at_ms: number
}
type MasteryRecord = MasteryChange & { owner: string }
type Marks = Record<string, MasteryRecord>
type MasteryState = { owner: Owner | undefined; ready: boolean; storageError: boolean; records: Marks }

interface MasteryDB extends DBSchema {
  marks: {
    key: [string, TrackId, string]
    value: MasteryRecord
    indexes: { owner: string }
  }
}

const LOCAL_PREFIX = 'local:'
const key = (track: TrackId, id: string) => track + ':' + id
let database: ReturnType<typeof openDB<MasteryDB>> | undefined
function openMasteryDB() {
  database ??= openDB<MasteryDB>('hyperion-question-mastery', 1, {
    upgrade(db) {
      db.createObjectStore('marks', { keyPath: ['owner', 'track_id', 'question_id'] })
        .createIndex('owner', 'owner')
    }
  }).catch(error => {
    database = undefined
    throw error
  })
  return database
}

export const useQuestionMasteryStore = create<MasteryState>(() => ({
  owner: undefined, ready: false, storageError: false, records: {}
}))

const legacyPrefix = (question: Question, free: boolean) => LOCAL_PREFIX + (free ? 'free:' : 'paid:') + question.id + ':'
async function legacyId(question: Question, free: boolean) {
  const fingerprint = await fingerprintQuestion(question)
  return fingerprint ? legacyPrefix(question, free) + fingerprint : undefined
}

export async function masteryQuestionId(question: Question, free: boolean): Promise<string | undefined> {
  // The free bank is device-only, even if a fixture shares a canonical ID.
  return free ? legacyId(question, true) : question.canonicalQuestionId || legacyId(question, false)
}

export function masteryQuestionLabel(questionId: string): string {
  const originalId = questionId.replace(/^local:(?:free|paid):/, '').replace(/:[a-f0-9]{64}$/, '')
  const match = originalId.match(/^(?:D-F\d+|G|EW|DM|EM)-(C\d+)(?:-P(\d+))?-(\d+)$/)
  return match ? [`Competency ${match[1]}`, match[2] && `Part ${Number(match[2])}`, `Question ${Number(match[3])}`].filter(Boolean).join(' · ') : originalId
}

type ActiveOwner = { owner: Owner }
let activeOwner: ActiveOwner | undefined
let notifyMarksChanged: ((cloudChanged?: boolean) => void) | undefined

async function readMarks(active: ActiveOwner): Promise<MasteryRecord[]> {
  return (await openMasteryDB()).getAllFromIndex('marks', 'owner', active.owner ?? '')
}

function publishMarks(active: ActiveOwner, marks: MasteryRecord[]) {
  if (active !== activeOwner) return
  useQuestionMasteryStore.setState({
    ready: true, storageError: false,
    records: Object.fromEntries(marks.map(mark => [key(mark.track_id, mark.question_id), mark]))
  })
}

export async function setQuestionMastered(owner: Owner, track: TrackId, id: string, mastered: boolean) {
  const active = activeOwner
  if (!active || active.owner !== owner || !useQuestionMasteryStore.getState().ready) return
  const db = await openMasteryDB()
  if (active !== activeOwner) return
  const tx = db.transaction('marks', 'readwrite')
  const previous = await tx.store.get([owner ?? '', track, id])
  if (active !== activeOwner || previous?.mastered === mastered) {
    await tx.done
    return
  }
  const mark: MasteryRecord = {
    owner: owner ?? '', track_id: track, question_id: id, mastered,
    changed_at_ms: Math.max(Date.now(), (previous?.changed_at_ms ?? 0) + 1)
  }
  await tx.store.put(mark)
  await tx.done
  if (active !== activeOwner) return
  useQuestionMasteryStore.setState(({ records }) => ({ records: { ...records, [key(track, id)]: mark } }))
  notifyMarksChanged?.(isCloudMasteryMark(mark))
}

function isAtLeastAsRecent(incoming: MasteryChange, current: MasteryChange): boolean {
  return incoming.changed_at_ms > current.changed_at_ms ||
    (incoming.changed_at_ms === current.changed_at_ms && (!incoming.mastered || current.mastered))
}

/** Reads one owner's cloud-eligible marks directly from IndexedDB, not from a possibly stale UI store. */
export async function exportCloudQuestionMastery(owner: string): Promise<string> {
  const records = await (await openMasteryDB()).getAllFromIndex('marks', 'owner', owner)
  return serializeCloudMastery(records.filter(isCloudMasteryMark))
}

/** Merge remote changes (including unmarks) by timestamp. Missing cloud data never deletes local marks. */
export async function mergeCloudQuestionMastery(owner: string, raw: string | null | undefined): Promise<string> {
  if (raw == null) return exportCloudQuestionMastery(owner)
  const decoded: unknown = JSON.parse(raw)
  if (!Array.isArray(decoded) || decoded.length > 3000 || raw.length > 262144 ||
      decoded.some(mark => !isCloudMasteryMark(mark))) throw new Error('Invalid cloud mastery records')
  const remote = decoded as CloudMasteryMark[]
  const db = await openMasteryDB()
  const tx = db.transaction('marks', 'readwrite')
  const local = await tx.store.index('owner').getAll(owner)
  const combined = mergeCloudMasteryMarks(local, remote)
  const previous = new Map(local.map(mark => [key(mark.track_id, mark.question_id), mark]))
  let changed = false
  for (const mark of combined) {
    const old = previous.get(key(mark.track_id, mark.question_id))
    if (!old || old.mastered !== mark.mastered || old.changed_at_ms !== mark.changed_at_ms) {
      await tx.store.put({ ...mark, owner })
      changed = true
    }
  }
  await tx.done
  const active = activeOwner
  if (changed && active?.owner === owner) {
    const marks = await readMarks(active)
    if (active === activeOwner) {
      publishMarks(active, marks)
      notifyMarksChanged?.()
    }
  }
  return serializeCloudMastery(combined)
}

/** Promote an old offline mark only when its original row and full prompt fingerprint match. */
async function promoteLegacyMarks(questions: Question[], free: boolean, active: ActiveOwner, records: Marks) {
  if (free) return // Free Reviewer marks stay local, never promoted to cloud-eligible canonical IDs.
  const prefixes = new Set(Object.values(records).filter(mark => mark.question_id.startsWith(LOCAL_PREFIX))
    .map(mark => key(mark.track_id, mark.question_id.slice(0, -64))))
  if (!prefixes.size) return
  const candidates = await Promise.all(questions.flatMap(question => {
    if (!question.canonicalQuestionId || !prefixes.has(key(question.track, legacyPrefix(question, free)))) return []
    return [legacyId(question, free).then(id => ({ question, id }))]
  }))
  if (!candidates.length || active !== activeOwner) return
  const db = await openMasteryDB()
  if (active !== activeOwner) return
  const tx = db.transaction('marks', 'readwrite')
  const owner = active.owner ?? ''
  let moved = false
  for (const { question, id } of candidates) {
    const canonicalId = question.canonicalQuestionId
    if (!id || !canonicalId || active !== activeOwner) continue
    const old = await tx.store.get([owner, question.track, id])
    if (!old) continue
    const current = await tx.store.get([owner, question.track, canonicalId])
    if (!current || !isAtLeastAsRecent(current, old)) {
      await tx.store.put({ ...old, question_id: canonicalId })
    }
    await tx.store.delete([owner, question.track, id])
    moved = true
  }
  await tx.done
  if (moved && active === activeOwner) {
    publishMarks(active, await readMarks(active))
    notifyMarksChanged?.(true)
  }
}

/** Resolve older paid offline marks only against licensed canonical question data.
 * Failed or changed questions leave the original IndexedDB marks intact.
 */
export async function reconcileLegacyPaidMastery(owner: string): Promise<void> {
  const active = activeOwner
  if (!active || active.owner !== owner || !useQuestionMasteryStore.getState().ready ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)) return
  const ranges = legacyMasteryRanges(await readMarks(active))
  if (!ranges.length || active !== activeOwner) return
  const { fetchCanonicalMasteryPage } = await import('../lib/questionBank')
  for (const range of ranges) {
    if (active !== activeOwner) return
    const questions = await fetchCanonicalMasteryPage(range.track, range.competenceId, range.part, range.offset, range.limit)
    if (active !== activeOwner) return
    if (questions.length) await findMasteredQuestionIds(questions, false)
  }
}

export async function findMasteredQuestionIds(questions: Question[], free: boolean): Promise<Set<string>> {
  const active = activeOwner
  let { ready, records } = useQuestionMasteryStore.getState()
  if (!active || !ready) return new Set()
  await promoteLegacyMarks(questions, free, active, records)
  if (active !== activeOwner) return new Set()
  records = useQuestionMasteryStore.getState().records
  const legacyPrefixes = new Set(Object.values(records).filter(mark => mark.mastered && mark.question_id.startsWith(LOCAL_PREFIX))
    .map(mark => key(mark.track_id, mark.question_id.slice(0, -64))))
  const matches = await Promise.all(questions.map(async question => {
    if (question.canonicalQuestionId && !free) return records[key(question.track, question.canonicalQuestionId)]?.mastered === true
    if (!legacyPrefixes.has(key(question.track, legacyPrefix(question, free)))) return false
    const id = await legacyId(question, free)
    return !!id && records[key(question.track, id)]?.mastered === true
  }))
  return active === activeOwner ? new Set(questions.filter((_, index) => matches[index]).map(question => question.id)) : new Set()
}

export function observeLocalQuestionMastery(): () => void {
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('hyperion-question-mastery')
  const refreshLocal = (active: ActiveOwner) => {
    void readMarks(active).then(marks => publishMarks(active, marks)).catch(() => {
      if (active === activeOwner) useQuestionMasteryStore.setState({ storageError: true })
    })
  }

  const identityChanged = () => {
    const owner = localProgressIdentity()
    if (owner === activeOwner?.owner) return
    activeOwner = owner === undefined ? undefined : { owner }
    useQuestionMasteryStore.setState({ owner, ready: false, storageError: false, records: {} })
    if (activeOwner) refreshLocal(activeOwner)
  }

  notifyMarksChanged = cloudChanged => {
    channel?.postMessage(activeOwner?.owner)
    if (cloudChanged !== undefined && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('hyperion:mastery-local-change', {
        detail: { owner: activeOwner?.owner, cloudChanged }
      }))
    }
  }
  if (channel) {
    channel.onmessage = ({ data }) => {
      if (activeOwner && data === activeOwner.owner) refreshLocal(activeOwner)
    }
  }
  const unsubscribeIdentity = subscribeLocalProgressReady(identityChanged)
  identityChanged()

  return () => {
    activeOwner = undefined
    notifyMarksChanged = undefined
    unsubscribeIdentity()
    channel?.close()
  }
}
