export const BOOKMARKS_CLOUD_POLICY: 'bookmarks-only-v1'
export function projectBookmarkSnapshot<T extends { version: 1; savedAt: number; storage: Record<string, string | null> }>(snapshot: T): T
export function overlayCloudBookmarks<T extends { storage: Record<string, string | null> }>(local: T, remote: T | null): T
