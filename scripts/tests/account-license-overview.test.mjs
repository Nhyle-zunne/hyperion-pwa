import assert from 'node:assert/strict'
import test from 'node:test'

const { getAccountLicenseEmptyMode, getAccountLicenseVisibleRows, getAccountOrderRows } = await import('../../src/lib/accountLicenseOverview.mjs').catch(() => ({}))

const check = (overrides = {}) => getAccountLicenseEmptyMode({
  accountUserId: 'account-a',
  overviewRead: { userId: 'account-a', failed: true },
  signedLicenseUserId: 'account-a',
  savedSnapshotUserId: 'account-a',
  savedLicenseActive: true,
  ...overrides,
})

test('failed online license lookup reports verified same-account offline access', () => {
  assert.equal(typeof getAccountLicenseEmptyMode, 'function')
  assert.equal(check(), 'saved')
})

test('a successful empty online lookup remains an actual no-license state', () => {
  assert.equal(check({ overviewRead: { userId: 'account-a', failed: false } }), 'empty')
})

test('unverified or mismatched leases never appear as another account subscription', () => {
  assert.equal(check({ savedLicenseActive: false }), 'unavailable')
  assert.equal(check({ signedLicenseUserId: 'account-b' }), 'unavailable')
  assert.equal(check({ savedSnapshotUserId: 'account-b' }), 'unavailable')
  assert.equal(check({ savedSnapshotUserId: null }), 'unavailable')
})

test('a failed lookup without a verified lease asks for sync instead of claiming no licenses', () => {
  assert.equal(check({ signedLicenseUserId: null, savedSnapshotUserId: null }), 'unavailable')
})

test('initial and previous-account lookups remain pending for the current account', () => {
  assert.equal(check({ overviewRead: null }), 'checking')
  assert.equal(check({ overviewRead: { userId: 'account-b', failed: true } }), 'checking')
  assert.equal(check({ accountUserId: null }), 'checking')
})

test('account switches never show previously loaded licenses or license history', () => {
  assert.equal(typeof getAccountLicenseVisibleRows, 'function')
  const stored = { userId: 'account-a', owned: [{ product_code: 'engine_mgt' }], inactiveLicenses: [{ product_code: 'gmdss' }] }
  assert.deepEqual(getAccountLicenseVisibleRows('account-b', stored), { owned: [], inactiveLicenses: [] })
  assert.deepEqual(getAccountLicenseVisibleRows(null, stored), { owned: [], inactiveLicenses: [] })
  assert.deepEqual(getAccountLicenseVisibleRows('account-a', stored), { owned: stored.owned, inactiveLicenses: stored.inactiveLicenses })
})

test('account switches never reuse an older account pending order list', () => {
  assert.equal(typeof getAccountOrderRows, 'function')
  const stored = { userId: 'account-a', rows: [{ id: 'old-order', status: 'pending' }] }
  assert.deepEqual(getAccountOrderRows('account-b', stored), [])
  assert.deepEqual(getAccountOrderRows(null, stored), [])
  assert.deepEqual(getAccountOrderRows('account-a', stored), stored.rows)
})
