import assert from 'node:assert/strict'
import { test } from 'node:test'

const { BOOKMARKS_CLOUD_POLICY, projectBookmarkSnapshot, projectBookmarkUploadWithMastery, overlayCloudBookmarks } =
  await import('../../src/lib/bookmarksCloudPolicy.mjs')

const bookmarks = JSON.stringify({ state: { items: [{ id: 'Q1', savedAt: 10 }] }, version: 0 })
const ledger = JSON.stringify({ version: 1, bookmarks: { Q0: { at: 11, deleted: true } }, vault: { WRONG: { at: 12, deleted: true } } })
const local = {
  version: 1, savedAt: 15, activeSessionChangedAt: 13,
  activeSession: { questions: [{ id: 'Q2' }], answers: {}, track: 'DECK_OIC_NW' },
  changedSections: ['vault'], storage: {
    'hyperion-history': '{"local":"study history"}',
    'hyperion-vault': '{"local":"mistakes"}',
    'hyperion-study-time': '{"local":"time"}',
    'hyperion-bookmarks': bookmarks,
    'hyperion-progress-deletions': ledger
  }
}

test('cloud projection contains bookmarks and only bookmark deletion markers', () => {
  assert.equal(BOOKMARKS_CLOUD_POLICY, 'bookmarks-mastery-v1')
  const result = projectBookmarkSnapshot(local)
  assert.deepEqual(Object.keys(result.storage).sort(), ['hyperion-bookmarks', 'hyperion-mastered', 'hyperion-progress-deletions'])
  assert.equal(result.storage['hyperion-bookmarks'], bookmarks)
  const savedLedger = JSON.parse(result.storage['hyperion-progress-deletions'])
  assert.deepEqual(savedLedger, { version: 1, bookmarks: { Q0: { at: 11, deleted: true } } })
  assert.equal(result.activeSession, null)
  assert.deepEqual(result.changedSections, [])
})

test('cloud bookmark overlay leaves all other local study sections intact', () => {
  const remote = projectBookmarkSnapshot({ ...local, storage: {
    'hyperion-bookmarks': JSON.stringify({ version: 0, state: { items: [{ id: 'REMOTE', savedAt: 20 }] } }),
    'hyperion-progress-deletions': JSON.stringify({ version: 1, bookmarks: { Q1: { at: 30, deleted: true } } })
  } })
  const combined = overlayCloudBookmarks(local, remote)
  assert.equal(combined.storage['hyperion-history'], local.storage['hyperion-history'])
  assert.equal(combined.storage['hyperion-vault'], local.storage['hyperion-vault'])
  assert.equal(combined.storage['hyperion-study-time'], local.storage['hyperion-study-time'])
  assert.deepEqual(combined.activeSession, local.activeSession)
  assert.equal(combined.activeSessionChangedAt, 13)
  assert.equal(combined.storage['hyperion-bookmarks'], remote.storage['hyperion-bookmarks'])
  assert.deepEqual(JSON.parse(combined.storage['hyperion-progress-deletions']).bookmarks, { Q1: { at: 30, deleted: true } })
})

test('new cloud policy includes mastery sidecar but never other study collections', () => {
  const marks = JSON.stringify([{ track_id: 'DECK_OIC_NW', question_id: 'D-F1-C1-014', mastered: false, changed_at_ms: 123 }])
  const projected = projectBookmarkSnapshot({ ...local, storage: { ...local.storage, 'hyperion-mastered': marks } })
  assert.equal(BOOKMARKS_CLOUD_POLICY, 'bookmarks-mastery-v1')
  assert.deepEqual(Object.keys(projected.storage).sort(), ['hyperion-bookmarks', 'hyperion-mastered', 'hyperion-progress-deletions'])
  assert.equal(projected.storage['hyperion-mastered'], marks)
  assert.equal(projected.storage['hyperion-history'], undefined)
})

test('an existing bookmark snapshot cannot drop updated local mastery during upload merge', () => {
  const localMarks = JSON.stringify([{ track_id: 'DECK_OIC_NW', question_id: 'D-F1-C1-014', mastered: false, changed_at_ms: 222 }])
  const original = { ...local, storage: { ...local.storage, 'hyperion-mastered': localMarks } }
  const legacyMergedBookmarks = { ...local, storage: { ...local.storage, 'hyperion-bookmarks': 'merged-bookmarks' } }
  const upload = projectBookmarkUploadWithMastery(original, legacyMergedBookmarks)
  assert.equal(upload.storage['hyperion-bookmarks'], 'merged-bookmarks')
  assert.equal(upload.storage['hyperion-mastered'], localMarks)
  assert.equal(projectBookmarkUploadWithMastery({ ...original, storage: { ...original.storage, 'hyperion-mastered': null } }, legacyMergedBookmarks).storage['hyperion-mastered'], null)
  assert.equal(projectBookmarkUploadWithMastery(
    { ...original, storage: { ...original.storage, 'hyperion-mastered': null } },
    legacyMergedBookmarks,
    { ...local, storage: { 'hyperion-mastered': localMarks } }
  ).storage['hyperion-mastered'], localMarks)
})
