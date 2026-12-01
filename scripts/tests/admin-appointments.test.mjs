import assert from 'node:assert/strict'
import { test } from 'node:test'
import { adminAccess, appointmentChange } from '../../supabase/functions/_shared/adminAccess.ts'

const owner = { id: 'owner', email: 'zagfunne@gmail.com', email_confirmed_at: '2026-01-01' }
const configured = { id: 'configured', email: 'ops@example.com', email_confirmed_at: '2026-01-01' }
const user = { id: 'user', email: 'passer@example.com', email_confirmed_at: '2026-01-01' }
const appointed = { ...user, app_metadata: { hyperion_admin: true } }
const emails = [owner.email, configured.email]

test('only the verified, configured owner can manage appointments', () => {
  assert.equal(adminAccess(owner, emails), 'owner')
  assert.equal(adminAccess(owner, []), 'none')
  assert.equal(adminAccess({ ...owner, email_confirmed_at: undefined }, emails), 'configured')
  assert.equal(adminAccess(configured, emails), 'configured')
  assert.equal(adminAccess(appointed, emails), 'appointed')
})
test('appointment access requires the dedicated server-controlled boolean', () => {
  assert.equal(adminAccess({ ...user, user_metadata: { hyperion_admin: true } }, emails), 'none')
  assert.equal(adminAccess({ ...user, app_metadata: { is_admin: true, role: 'admin', hyperion_admin: 'true' } }, emails), 'none')
  assert.equal(adminAccess({ ...appointed, app_metadata: { hyperion_admin: false } }, emails), 'none')
  assert.equal(adminAccess({ ...appointed, id: '' }, emails), 'none')
})
test('appointment change rejects non-owners, protected accounts, stale emails and unverified grants', () => {
  assert.equal(appointmentChange(appointed, owner, owner.email, true, emails)?.status, 403)
  assert.equal(appointmentChange(configured, user, user.email, true, emails)?.status, 403)
  assert.equal(appointmentChange(owner, owner, owner.email, false, emails)?.status, 409)
  assert.equal(appointmentChange(owner, configured, configured.email, false, emails)?.status, 409)
  assert.equal(appointmentChange(owner, user, 'old@example.com', true, emails)?.status, 409)
  const unverified = { ...appointed, email_confirmed_at: undefined }
  assert.equal(appointmentChange(owner, unverified, user.email, true, emails)?.status, 409)
  assert.equal(appointmentChange(owner, unverified, user.email, false, emails), null)
  assert.equal(appointmentChange(owner, user, user.email.toUpperCase(), true, emails), null)
})
