export const BOOKMARKS_CLOUD_POLICY = 'bookmarks-mastery-v1'

const BOOKMARKS_KEY = 'hyperion-bookmarks'
const DELETIONS_KEY = 'hyperion-progress-deletions'
const MASTERY_KEY = 'hyperion-mastered'

function bookmarkDeletionLedger(raw) {
  if (typeof raw !== 'string') return null
  try {
    const ledger = JSON.parse(raw)
    if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) return null
    const bookmarks = ledger.bookmarks && typeof ledger.bookmarks === 'object' && !Array.isArray(ledger.bookmarks)
      ? ledger.bookmarks : {}
    return JSON.stringify({ version: 1, bookmarks })
  } catch {
    return null
  }
}

export function projectBookmarkSnapshot(snapshot) {
  const storage = snapshot?.storage ?? {}
  return {
    version: 1,
    savedAt: Number(snapshot?.savedAt) || 0,
    activeSessionChangedAt: 0,
    changedSections: [],
    activeSession: null,
    storage: {
      [BOOKMARKS_KEY]: storage[BOOKMARKS_KEY] ?? null,
      [DELETIONS_KEY]: bookmarkDeletionLedger(storage[DELETIONS_KEY]),
      [MASTERY_KEY]: storage[MASTERY_KEY] ?? null
    }
  }
}

// The legacy bookmark-merging routine only understands its historical storage
// keys; restore the local mastery sidecar after it has merged bookmark rows.
export function projectBookmarkUploadWithMastery(local, mergedBookmarks, remote = null) {
  const upload = projectBookmarkSnapshot(mergedBookmarks)
  // If local mastery exceeds cloud capacity, keep the last verified remote
  // snapshot intact without creating a spurious server-side revision.
  upload.storage[MASTERY_KEY] = local?.storage?.[MASTERY_KEY] ?? remote?.storage?.[MASTERY_KEY] ?? null
  return upload
}

// Cloud data overlays only the two bookmark fields; the caller's existing
// merge logic combines the bookmark rows and deletion markers afterward.
export function overlayCloudBookmarks(local, remote) {
  if (!remote) return local
  return {
    ...local,
    storage: {
      ...local.storage,
      [BOOKMARKS_KEY]: remote.storage?.[BOOKMARKS_KEY] ?? null,
      [DELETIONS_KEY]: bookmarkDeletionLedger(remote.storage?.[DELETIONS_KEY])
    }
  }
}
