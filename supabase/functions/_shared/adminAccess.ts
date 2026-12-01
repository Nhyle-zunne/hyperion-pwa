export type AdminIdentity = {
  id: string
  email?: string
  email_confirmed_at?: string
  app_metadata?: Record<string, unknown>
}
type AdminAccess = 'owner' | 'configured' | 'appointed' | 'none'
const ownerEmail = 'zagfunne@gmail.com'

function normalizedEmail(email?: string): string {
  return email?.trim().toLowerCase() || ''
}

export function configuredAdminEmails(value = ''): string[] {
  return value.toLowerCase().split(/[;,\s]+/).filter(Boolean)
}

export function adminAccess(user: AdminIdentity | null, configuredEmails: readonly string[]): AdminAccess {
  if (!user?.id) return 'none'
  const email = normalizedEmail(user.email)
  if (email && configuredEmails.includes(email)) {
    return email === ownerEmail && user.email_confirmed_at ? 'owner' : 'configured'
  }
  return user.app_metadata?.hyperion_admin === true ? 'appointed' : 'none'
}

export function appointmentChange(
  actor: AdminIdentity,
  target: AdminIdentity,
  targetEmail: string,
  enabled: boolean,
  configuredEmails: readonly string[]
): { status: number; error: string } | null {
  if (adminAccess(actor, configuredEmails) !== 'owner') {
    return { status: 403, error: 'Only the owner can change admin access.' }
  }
  const access = adminAccess(target, configuredEmails)
  if (actor.id === target.id || access === 'owner' || access === 'configured') {
    return { status: 409, error: 'This account’s admin access is managed in server settings.' }
  }
  if (!normalizedEmail(targetEmail) || normalizedEmail(target.email) !== normalizedEmail(targetEmail)) {
    return { status: 409, error: 'The account email changed. Reload the user list and try again.' }
  }
  if (enabled && !target.email_confirmed_at) {
    return { status: 409, error: 'This user must verify their email before you can appoint them.' }
  }
  return null
}
