import { getCachedOfflineEntitlementSnapshot as readRealSnapshot } from '../../src/lib/offlineQuestionCache'
export * from '../../src/lib/offlineQuestionCache'

// The account fixture substitutes the already-verified snapshot boundary. Real
// signature, expiry and owner validation remain covered by the lease regressions.
export async function getCachedOfflineEntitlementSnapshot(expectedUserId?: string) {
  const owner = localStorage.getItem('fixture-signed-admin-owner')
    || (localStorage.getItem('fixture-admin') === 'yes' ? '11111111-1111-4111-8111-111111111111' : null)
  if (owner) return !expectedUserId || expectedUserId === owner
    ? { userId: owner, isAdmin: true, trackExpiries: {}, verifiedAt: Date.now() }
    : null
  return readRealSnapshot(expectedUserId)
}
