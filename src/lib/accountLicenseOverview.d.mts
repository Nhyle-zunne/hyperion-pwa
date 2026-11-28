export function getAccountLicenseEmptyMode(input: {
  accountUserId: string | null
  overviewRead: { userId: string; failed: boolean } | null
  signedLicenseUserId: string | null
  savedSnapshotUserId: string | null
  savedLicenseActive: boolean
}): 'checking' | 'empty' | 'saved' | 'unavailable'

export function getAccountLicenseVisibleRows<T>(accountUserId: string | null, display: {
  userId: string
  owned: T[]
  inactiveLicenses: T[]
} | null): { owned: T[]; inactiveLicenses: T[] }

export function getAccountOrderRows<T>(accountUserId: string | null, display: {
  userId: string
  rows: T[]
} | null): T[]
