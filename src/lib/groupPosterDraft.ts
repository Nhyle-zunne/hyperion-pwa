import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

export type GroupPosterDraft = {
  month: string
  passers: { id: number; name: string; trackId: string; date: string; photoName?: string; useOriginal?: boolean; cutoutIntensity?: number; headSizePercent?: number; xOffsetPercent?: number; yOffsetPercent?: number }[]
}

export type GroupPosterPhotoChange = { id: number; file: Blob | null }

interface GroupPosterDraftDatabase extends DBSchema {
  drafts: { key: string; value: GroupPosterDraft }
  photos: { key: [string, number]; value: Blob }
}

let databasePromise: Promise<IDBPDatabase<GroupPosterDraftDatabase>> | undefined

function database() {
  return databasePromise ??= openDB<GroupPosterDraftDatabase>('hyperion-group-poster-drafts', 1, {
    upgrade(db) {
      db.createObjectStore('drafts')
      db.createObjectStore('photos')
    },
  }).catch(error => {
    databasePromise = undefined
    throw error
  })
}

export async function loadGroupPosterDraft(ownerId: string) {
  const db = await database()
  const tx = db.transaction(['drafts', 'photos'], 'readonly')
  const draft = await tx.objectStore('drafts').get(ownerId)
  if (!draft) return null
  const photos = await Promise.all(draft.passers.map(passer => tx.objectStore('photos').get([ownerId, passer.id])))
  await tx.done
  return { draft, photos }
}

export async function saveGroupPosterDraft(
  ownerId: string, draft: GroupPosterDraft, photoChanges: readonly GroupPosterPhotoChange[],
) {
  const db = await database()
  if (!photoChanges.length) {
    await db.put('drafts', draft, ownerId)
    return
  }
  // Commit photo replacements and deletes with the corresponding passer list.
  // Ordinary text edits never rewrite stored photo blobs.
  const tx = db.transaction(['drafts', 'photos'], 'readwrite')
  const photos = tx.objectStore('photos')
  await Promise.all([
    tx.objectStore('drafts').put(draft, ownerId),
    ...photoChanges.map(({ id, file }) => {
      const key: [string, number] = [ownerId, id]
      return file ? photos.put(file, key) : photos.delete(key)
    }),
    tx.done,
  ])
}
