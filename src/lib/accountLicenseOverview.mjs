export function getAccountLicenseEmptyMode({
  accountUserId,
  overviewRead,
  signedLicenseUserId,
  savedSnapshotUserId,
  savedLicenseActive,
}) {
  if (!accountUserId || overviewRead?.userId !== accountUserId) return 'checking'
  if (!overviewRead.failed) return 'empty'
  return savedLicenseActive && signedLicenseUserId === accountUserId && savedSnapshotUserId === accountUserId
    ? 'saved'
    : 'unavailable'
}

export function getAccountLicenseVisibleRows(accountUserId, display) {
  return accountUserId && display?.userId === accountUserId
    ? { owned: display.owned, inactiveLicenses: display.inactiveLicenses }
    : { owned: [], inactiveLicenses: [] }
}

export function getAccountOrderRows(accountUserId, display) {
  return accountUserId && display?.userId === accountUserId ? display.rows : []
}
