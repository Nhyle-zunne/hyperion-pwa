export interface ProgressReadCache<T> {
  userId: string
  hash: string
  updatedAt: string | null
  snapshot: T
}

export function progressReadBody<T>(cache: ProgressReadCache<T> | null, userId: string):
  { action: 'read'; known_snapshot_hash?: string }

export function resolveProgressRead<T>(
  response: { not_modified?: unknown; snapshot_hash?: unknown; updated_at?: unknown; data?: T | null } | null,
  cache: ProgressReadCache<T> | null,
  userId: string
): { retryFull: boolean; data?: { data?: T | null; updated_at?: unknown; snapshot_hash?: unknown } | null }
