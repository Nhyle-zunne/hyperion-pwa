import { supabase } from '../lib/supabase'
import { useOfflineAdminAccess } from './useOfflineAdminAccess'

export function useAdminCheckoutAccess(userId: string | undefined) {
  // Role discovery reuses the verified, account-bound signed license. Every
  // checkout/admin operation still performs its own fresh server authorization.
  const enabled = Boolean(userId && supabase?.functions?.invoke)
  const access = useOfflineAdminAccess(enabled, userId)
  return { allowed: enabled && access.allowed, checked: !enabled || access.checked }
}
