import assert from 'node:assert/strict'
import { test } from 'node:test'

const { BOOKMARKS_CLOUD_POLICY, projectBookmarkSnapshot, overlayCloudBookmarks } =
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
  assert.equal(BOOKMARKS_CLOUD_POLICY, 'bookmarks-only-v1')
  const result = projectBookmarkSnapshot(local)
  assert.deepEqual(Object.keys(result.storage).sort(), ['hyperion-bookmarks', 'hyperion-progress-deletions'])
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
