import { assertSquareCorners } from './square-corners-browser-helper.mjs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import { PWA_PURCHASE_PAUSE_NOTICE } from '../../src/lib/pwaPurchaseAvailability.ts'

// Existing browser scenarios deliberately start with the public switch off;
// separate cases above verify public access when it is enabled.
const PWA_PURCHASES_PAUSED = true

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(), args: ['--no-sandbox'] })
try {
  const posterPage = await browser.newPage()
  await posterPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    const loadFont = document.fonts.load.bind(document.fonts)
    document.fonts.load = (...args) => args[0].includes('Allura') ? new Promise(() => {}) : loadFont(...args)
  })
  await posterPage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=group-poster')
  await posterPage.getByRole('tab', { name: 'Group' }).click()
  await posterPage.waitForFunction(() => {
    const canvas = document.querySelector('.admin-poster__group-canvas')
    return canvas?.getContext('2d')?.getImageData(100, 100, 1, 1).data[3] === 255
  }, null, { timeout: 6000 })
  const passerPanel = id => posterPage.locator(`#group-passer-panel-${id}`)
  const passerToggle = id => posterPage.locator(`#group-passer-toggle-${id}`)
  await posterPage.getByLabel('Licensure examination month').fill('2026-11')
  await posterPage.locator('#poster-group-panel').getByLabel('Full name', { exact: true }).fill('First Passer')
  await posterPage.locator('#poster-group-panel').getByLabel('Licensure track').selectOption('gmdss')
  await posterPage.locator('#poster-group-panel').getByLabel('Examination date').fill('2026-11-27')
  for (const id of ['poster-photo', 'group-passer-photo-1']) {
    assert.equal(await posterPage.evaluate(id => {
      const input = document.getElementById(id)
      window.recheckFixturePosterAccess()
      return input !== null && input === document.getElementById(id)
    }, id), true, 'Foreground access rechecks keep the native file input mounted')
  }
  await posterPage.locator('#poster-group-panel').getByLabel('Upload portrait').setInputFiles({
    name: 'test-portrait.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1cAAAAASUVORK5CYII=', 'base64'),
  })
  await posterPage.getByText('Selected photo: test-portrait.png', { exact: true }).waitFor({ timeout: 3000 })
  await posterPage.getByRole('button', { name: 'Add passer', exact: true }).first().click()
  assert.equal(await passerToggle(1).getAttribute('aria-expanded'), 'false')
  assert.equal(await passerToggle(2).getAttribute('aria-expanded'), 'true')
  await passerPanel(2).getByLabel('Full name', { exact: true }).fill('Second Passer')
  await posterPage.getByRole('button', { name: 'Move up passer 2' }).click()
  await passerToggle(2).press('Enter')
  assert.equal(await posterPage.locator('.admin-poster__passer-panel:visible').count(), 0)
  await passerToggle(1).press('Enter')
  assert.equal(await posterPage.locator('.admin-poster__passer-panel:visible').count(), 1)
  await posterPage.getByRole('img', { name: 'Portrait for First Passer' }).waitFor()
  const draftSaved = () => posterPage.getByText('Group draft saved on this device.', { exact: true }).waitFor()
  await draftSaved()
  await posterPage.evaluate(() => window.dispatchEvent(new Event('focus')))
  assert.equal(await posterPage.locator('#poster-group-panel').getByLabel('Full name', { exact: true }).first().inputValue(), 'Second Passer')
  await posterPage.reload()
  await posterPage.getByRole('tab', { name: 'Group', selected: true }).waitFor()
  await posterPage.waitForFunction(() => document.querySelector('#group-passer-name-2')?.value === 'Second Passer', null, { timeout: 3000 })
  assert.equal(await posterPage.getByLabel('Licensure examination month').inputValue(), '2026-11')
  assert.equal(await passerToggle(2).getAttribute('aria-expanded'), 'true')
  await passerToggle(1).click()
  assert.equal(await passerPanel(1).getByLabel('Examination date').inputValue(), '2026-11-27')
  await posterPage.getByRole('img', { name: 'Portrait for First Passer' }).waitFor()
  assert.equal(await passerPanel(1).getByLabel('Licensure track').inputValue(), 'gmdss')
  await posterPage.evaluate(() => window.emitFixtureAuth('SIGNED_OUT'))
  await posterPage.getByText('Administrator access is required', { exact: false }).waitFor()
  await posterPage.evaluate(() => window.emitFixtureAuth('SIGNED_IN'))
  await passerToggle(1).waitFor()
  if (await passerToggle(1).getAttribute('aria-expanded') !== 'true') await passerToggle(1).click()
  await posterPage.getByRole('img', { name: 'Portrait for First Passer' }).waitFor()
  await passerToggle(2).click()
  await posterPage.getByRole('button', { name: 'Remove passer 1' }).click()
  await draftSaved()
  await posterPage.reload()
  await posterPage.getByRole('img', { name: 'Portrait for First Passer' }).waitFor()
  await posterPage.getByText('Selected photo: test-portrait.png', { exact: true }).waitFor()
  const names = posterPage.locator('#poster-group-panel').getByLabel('Full name', { exact: true })
  assert.equal(await names.count(), 1)
  assert.equal(await names.first().inputValue(), 'First Passer')
  await posterPage.evaluate(() => {
    localStorage.setItem('fixture-signed-admin-owner', '22222222-2222-4222-8222-222222222222')
    window.switchFixtureAccount()
  })
  await posterPage.waitForFunction(() => document.querySelector('#group-passer-name-1')?.value === '')
  assert.equal(await posterPage.getByRole('img', { name: 'Portrait for First Passer' }).count(), 0)
  console.log('PASS: group poster draft restores fields, order and portraits after focus, reload and reauthentication, with separate drafts for each admin')
  await posterPage.close()

  const refreshPage = await browser.newPage()
  await refreshPage.clock.install()
  await refreshPage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=account')
  const reads = () => refreshPage.evaluate(() => ({
    checkout: window.accountFixtureCalls.filter(call => call.action === 'select:payment_settings').length,
    claims: window.accountFixtureCalls.filter(call => call.action === 'select:manual_checkout_claims').length,
  }))
  await refreshPage.waitForFunction(() =>
    window.accountFixtureCalls.some(call => call.action === 'select:payment_settings') &&
    window.accountFixtureCalls.filter(call => call.action === 'select:manual_checkout_claims').length >= 2)
  const initialReads = await reads()
  const resume = () => refreshPage.evaluate(async () => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  await resume()
  assert.deepEqual(await reads(), initialReads, 'Returning to a recently checked tab must reuse payment status')
  await refreshPage.clock.fastForward(60_001)
  await resume()
  assert.deepEqual(await reads(), { checkout: initialReads.checkout + 1, claims: initialReads.claims + 2 },
    'After the refresh window, a focus/visibility pair loads fresh availability and claims once')
  await refreshPage.close()

  for (const signedAdmin of [false, true]) {
    const rolePage = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    await rolePage.addInitScript(signed => {
      if (signed) localStorage.setItem('fixture-signed-admin-owner', '11111111-1111-4111-8111-111111111111')
    }, signedAdmin)
    await rolePage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=account')
    await rolePage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'select:entitlements'))
    assert.equal(await rolePage.getByRole('button', { name: 'Admin', exact: true }).count(), Number(signedAdmin), 'Only the verified owner-bound signed role exposes administrator navigation')
    assert.equal(await rolePage.evaluate(() => window.accountFixtureCalls.filter(call => call.action.startsWith('admin-payment-review:')).length), 0, 'Ordinary account views never probe the administrator payment endpoint')
    if (signedAdmin) {
      await rolePage.evaluate(() => window.switchFixtureAccount())
      await rolePage.waitForFunction(() => document.body.textContent.includes('Other Member'))
      assert.equal(await rolePage.getByRole('button', { name: 'Admin', exact: true }).count(), 0, 'Another account cannot inherit the administrator role')
    }
    if (!signedAdmin) {
      await rolePage.evaluate(() => {
        localStorage.setItem('fixture-signed-admin-owner', '11111111-1111-4111-8111-111111111111')
        window.dispatchEvent(new Event('hyperion:license-server-refreshed'))
      })
      await rolePage.getByRole('button', { name: 'Admin', exact: true }).waitFor()
      await rolePage.evaluate(() => {
        localStorage.removeItem('fixture-signed-admin-owner')
        window.dispatchEvent(new Event('hyperion:license-server-refreshed'))
      })
      await rolePage.getByRole('button', { name: 'Admin', exact: true }).waitFor({ state: 'detached' })
      for (const section of ['basket', 'lifetime', 'qr']) {
        await rolePage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=' + section)
        await rolePage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'select:payment_settings'))
        assert.equal(await rolePage.evaluate(() => window.accountFixtureCalls.filter(call => call.action.startsWith('admin-payment-review:')).length), 0, 'Customer checkout does not probe the administrator payment endpoint')
      }
    }
    await rolePage.close()
  }
  for (const guest of [false, true]) {
    const deniedPage = await browser.newPage()
    if (guest) await deniedPage.addInitScript(() => localStorage.setItem('fixture-guest', 'yes'))
    await deniedPage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=admin-payments')
    await deniedPage.getByRole('alert').filter({ hasText: 'Administrator access is required' }).waitFor()
    assert.equal(await deniedPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action.startsWith('admin-payment-review:')).length), 0, 'A customer or guest deep link never starts payment administration requests')
    await deniedPage.close()
  }
  const paymentAdminPage = await browser.newPage()
  await paymentAdminPage.addInitScript(() => localStorage.setItem('fixture-admin', 'yes'))
  await paymentAdminPage.clock.install()
  await paymentAdminPage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=admin-payments')
  const paymentSwitch = paymentAdminPage.getByRole('switch', { name: 'Enable website purchases' })
  await paymentSwitch.waitFor()
  const listCount = () => paymentAdminPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'admin-payment-review:list').length)
  assert.equal(await listCount(), 1, 'A signed administrator still performs a freshly authorized list request')
  for (const status of [401, 403]) {
    await paymentAdminPage.evaluate(value => localStorage.setItem('fixture-admin-reject-status', String(value)), status)
    await paymentAdminPage.getByRole('button', { name: 'Refresh submissions', exact: true }).click()
    await paymentAdminPage.getByRole('button', { name: 'Retry', exact: true }).waitFor()
    const rejectedCount = await listCount()
    await paymentAdminPage.clock.fastForward(240_001)
    await paymentAdminPage.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    assert.equal(await listCount(), rejectedCount, 'Explicit authentication/role denial stops automatic retries despite a stale signed role')
    await paymentAdminPage.evaluate(() => localStorage.removeItem('fixture-admin-reject-status'))
    await paymentAdminPage.getByRole('button', { name: 'Retry', exact: true }).click()
    await paymentSwitch.waitFor()
    assert.equal(await listCount(), rejectedCount + 1, 'Manual retry can recover a freshly authorized administrator')
    await paymentAdminPage.clock.fastForward(120_001)
    await paymentAdminPage.waitForFunction(expected => window.accountFixtureCalls.filter(call => call.action === 'admin-payment-review:list').length === expected, rejectedCount + 2)
  }
  await paymentAdminPage.evaluate(() => window.switchFixtureAccount())
  await paymentAdminPage.getByRole('alert').filter({ hasText: 'Administrator access is required' }).waitFor()
  const switchedCount = await listCount()
  await paymentAdminPage.clock.fastForward(240_001)
  assert.equal(await listCount(), switchedCount, 'Changing account unmounts payment administration and its poller')
  await paymentAdminPage.close()
  if (process.env.HYPERION_ADMIN_ROLE_ONLY === 'true') {
    console.log('PASS: signed-role discovery, cold arrival, revocation, owner switch and customer checkout without admin probes')
    await browser.close()
    process.exit(0)
  }

  // The same global prompt applies to new sign-ins and existing accounts lacking a label.
  const categoryPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await categoryPage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=account')
  const collapsedProfileToggle = categoryPage.getByRole('button', { name: 'Show profile' })
  await collapsedProfileToggle.waitFor()
  assert.equal(await collapsedProfileToggle.getAttribute('aria-expanded'), 'false', 'Mobile profile starts collapsed')
  assert.equal(await categoryPage.locator('#account-profile-content').isVisible(), false, 'Mobile account fields are hidden until requested')
  await collapsedProfileToggle.click()
  const expandedProfileToggle = categoryPage.getByRole('button', { name: 'Hide profile' })
  assert.equal(await expandedProfileToggle.getAttribute('aria-expanded'), 'true', 'Mobile profile can be expanded')
  assert.equal(await categoryPage.locator('#account-profile-content').isVisible(), true)
  await expandedProfileToggle.click()
  assert.equal(await categoryPage.locator('#account-profile-content').isVisible(), false, 'Mobile profile can be collapsed again')
  await collapsedProfileToggle.click()
  assert.equal(await categoryPage.getByRole('dialog', { name: 'Choose your track category' }).count(), 0,
    'Already-tagged accounts are not prompted again')
  await categoryPage.evaluate(() => window.clearFixtureTrackCategory())
  const categoryDialog = categoryPage.getByRole('dialog', { name: 'Choose your track category' })
  await categoryDialog.waitFor()
  for (const label of ['DECK', 'ENGINE', 'GMDSS']) {
    assert.equal(await categoryDialog.getByRole('button', { name: new RegExp(label) }).count(), 1)
  }
  assert.equal(await categoryDialog.getByRole('button', { name: 'SAVE TRACK CATEGORY' }).isDisabled(), true)
  await categoryDialog.getByRole('button', { name: /DECK/ }).click()
  await categoryDialog.getByRole('button', { name: /GMDSS/ }).click()
  assert.equal(await categoryDialog.getByRole('button', { name: /DECK/ }).getAttribute('aria-pressed'), 'true')
  assert.equal(await categoryDialog.getByRole('button', { name: /GMDSS/ }).getAttribute('aria-pressed'), 'true')
  await categoryDialog.getByRole('button', { name: /ENGINE/ }).click()
  assert.equal(await categoryDialog.getByRole('button', { name: /ENGINE/ }).getAttribute('aria-pressed'), 'true')
  assert.equal(await categoryDialog.getByRole('button', { name: /DECK/ }).getAttribute('aria-pressed'), 'false')
  assert.equal(await categoryDialog.getByRole('button', { name: /GMDSS/ }).getAttribute('aria-pressed'), 'false')
  await categoryDialog.getByRole('button', { name: /DECK/ }).click()
  await categoryDialog.getByRole('button', { name: /GMDSS/ }).click()
  await categoryDialog.getByRole('button', { name: 'SAVE TRACK CATEGORY' }).click()
  await categoryDialog.waitFor({ state: 'hidden' })
  const categoryTags = categoryPage.getByTitle('Self-selected account category (not a license)')
  await categoryTags.filter({ hasText: /^DECK$/ }).waitFor()
  await categoryTags.filter({ hasText: /^GMDSS$/ }).waitFor()
  assert.deepEqual(await categoryTags.allTextContents(), ['DECK', 'GMDSS'])
  for (const width of [1920, 390]) {
    await categoryPage.setViewportSize({ width, height: 1080 })
    const heading = await categoryPage.getByRole('heading', { name: 'Synthetic Member', exact: true }).boundingBox()
    const tags = categoryPage.getByTitle('Self-selected account category (not a license)')
    const deck = await tags.nth(0).boundingBox()
    const gmdss = await tags.nth(1).boundingBox()
    assert(heading && deck && gmdss, 'The name and both track tags are visible')
    assert(deck.y >= heading.y + heading.height && gmdss.y >= heading.y + heading.height, 'Both track tags appear below the profile name')
    assert.equal(deck.y, gmdss.y, 'Both track tags share the same row')
  }
  assert.deepEqual(await categoryPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'update-profile').map(call => call.data)),
    [{ track_category: 'DECK+GMDSS' }], 'Saving the prompt records both tags without creating licenses')
  const editCategories = categoryPage.getByRole('group', { name: 'Your track categories' })
  assert.equal(await editCategories.isVisible(), true, 'Profile categories are editable without first opening edit mode')
  assert.equal(await editCategories.getByRole('button', { name: 'DECK' }).getAttribute('aria-pressed'), 'true')
  assert.equal(await editCategories.getByRole('button', { name: 'GMDSS' }).getAttribute('aria-pressed'), 'true')
  await editCategories.getByRole('button', { name: 'GMDSS' }).click()
  await categoryPage.getByRole('button', { name: 'SAVE CHANGES' }).click()
  await categoryPage.waitForFunction(() =>
    document.querySelector('[title="Self-selected account category (not a license)"]')?.textContent === 'DECK')
  await categoryPage.evaluate(() => { window.dispatchEvent(new Event('offline')); window.clearFixtureTrackCategory() })
  assert.equal(await categoryPage.getByRole('dialog', { name: 'Choose your track category' }).count(), 0,
    'Missing metadata must not block disconnected reviewer use')
  await categoryPage.evaluate(() => window.dispatchEvent(new Event('online')))
  await categoryPage.getByRole('dialog', { name: 'Choose your track category' }).waitFor()
  await categoryPage.close()
  console.log('PASS: required account category prompt, profile edits, and offline safety')

  const desktopProfilePage = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await desktopProfilePage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=account')
  await desktopProfilePage.getByRole('heading', { name: 'Your profile' }).waitFor()
  assert.equal(await desktopProfilePage.locator('#account-profile-content').isVisible(), true, 'Desktop profile stays expanded by default')
  assert.equal(await desktopProfilePage.locator('.profile-mobile-toggle').isVisible(), false, 'Desktop does not show a redundant profile toggle')
  await desktopProfilePage.close()

  // Real admin editor UI in a synthetic auth/API fixture. No network writes
  // to real question banks; this exercises click feedback and publish staging.
  const editorPage = await browser.newPage({ viewport: { width: 1531, height: 900 } })
  const editorErrors = []
  const editorApiCalls = []
  const editorSearchRequests = []
  let fixtureBankRevision = 'a'.repeat(40)
  const existingImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
  const existingRef = { sha256: createHash('sha256').update(existingImage).digest('hex'), mime: 'image/png', placement: 'question', alt: 'Saved question image' }
  let editorValidatedFiles = []
  editorPage.on('pageerror', error => editorErrors.push(error.message))
  await editorPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await editorPage.route('**/api/question-bank/admin', async route => {
    const body = route.request().postDataJSON()
    editorApiCalls.push(body.action)
    if (body.action === 'media-upload') {
      assert.equal(route.request().headers().authorization, 'Bearer fixture-token')
      assert.equal(body.mime, 'image/webp')
      uploadedImage = Buffer.from(body.base64, 'base64')
      await uploadHeld
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({
        track: body.track, mime: body.mime, bytes: uploadedImage.length,
        sha256: createHash('sha256').update(uploadedImage).digest('hex'), source: 'github'
      }) })
    }
    if (body.action === 'validate') editorValidatedFiles = body.files
    const path = body.action === 'editor-load' ? body.path : 'engine_mgt/em_c10.csv.enc'
    const csvText = [
      'No.,Question,A,B,C,D,Correct Answer,Explanation,HYPERION_MEDIA',
      '1,Why is water treated?,Prevent corrosion,A deliberately long choice that still starts at one line and remains scrollable without manual shrinking. A deliberately long choice that still starts at one line.,Reduce speed,Increase noise,A,Prevent scale,',
      '2,What does cooling do?,Remove heat,Increase wear,Stop flow,Raise friction,A,Temperature control,'+'\"'+JSON.stringify([existingRef]).replaceAll('\"','\"\"')+'\"',
      ...Array.from({ length: 38 }, (_, index) => `${index+3},Extra synthetic question ${index+3}?,One,Two,Three,Four,A,,`)
    ].join('\r\n')
    if (body.action === 'editor-search') {
      editorSearchRequests.push(body)
      assert.equal(body.query, 'cooling')
      const engine = { path: 'engine_mgt/em_c10.csv.enc', ordinal: 2, questionText: 'What does cooling do?', track: 'ENGINE_MGT', competenceId: 'C10', part: null, isRetired: false }
      const deck = { path: 'deck/oic_nw_c1.csv.enc', ordinal: 1, questionText: 'Cooling question in another track', track: 'DECK_OIC_NW', competenceId: 'C1', part: null, isRetired: false }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ results: body.track ? [engine] : body.cursor ? [deck] : [engine], nextCursor: !body.track && !body.cursor ? 2 : null, truncated: false, bankRevision: fixtureBankRevision }) })
    }
    const reply = body.action === 'inventory'
      ? { configured: true, assets: [
          { path: 'deck/oic_nw_c1.csv.enc', label: 'Deck OIC-NW · C1', track: 'DECK_OIC_NW', competenceId: 'C1', part: null, format: 'standard' },
          { path: 'gmdss/c1_part2.csv.enc', label: 'GMDSS GOC · C1 · Part 2', track: 'GMDSS_GOC', competenceId: 'C1', part: 2, format: 'gmdss' },
          { path: 'engine_ew/ew_c2.csv.enc', label: 'Engine OIC-EW · C2', track: 'ENGINE_OIC_EW', competenceId: 'C2', part: null, format: 'standard' },
          { path: 'deck_mgt/dm_c3.csv.enc', label: 'Deck Management · C3', track: 'DECK_MGT', competenceId: 'C3', part: null, format: 'standard' },
          { path, label: 'Engine Management · C10', track: 'ENGINE_MGT', competenceId: 'C10', part: null, format: 'standard' }
        ] }
      : body.action === 'editor-load'
        ? { path, csvText, baseHead: 'a'.repeat(40), bankRevision: fixtureBankRevision }
        : body.action === 'validate'
          ? { preview: { requestId: body.requestId, baseHead: 'a'.repeat(40), validationId: 'fixture-validation', files: [{ path, questionCount: 2, previousCount: 2, changed: 1, appended: 0, corrections: [] }] } }
          : { error: 'Synthetic fixture does not publish to GitHub.' }
    await route.fulfill({ status: body.action === 'publish' ? 400 : 200, contentType: 'application/json', body: JSON.stringify(reply) })
  })
  let uploadedImage
  let releaseUpload
  const uploadHeld = new Promise(resolve => { releaseUpload = resolve })
  // Admin uploads use the GitHub-backed Worker and published display reads use
  // the same protected Worker media route as the reviewer.
  await editorPage.route('**/api/question-bank/media?*', async route => {
    const url = new URL(route.request().url())
    const digest = url.searchParams.get('sha256')
    const bytes = digest === existingRef.sha256 ? existingImage : uploadedImage
    assert(bytes, 'Requested image was not uploaded in this fixture')
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest)
    return route.fulfill({ contentType: url.searchParams.get('mime') || 'image/png',
      headers: { 'X-Hyperion-Media-SHA256': digest }, body: bytes })
  })
  await editorPage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=question-editor')
  await editorPage.getByRole('heading', { name: 'Edit, retire or restore questions' }).waitFor()
  const presets = editorPage.getByRole('group', { name: 'Choose examination track' })
  assert.equal(await presets.locator('button[aria-pressed]').count(), 6, 'All five examination track presets are always available')
  const combobox = editorPage.getByRole('combobox', { name: 'Search track, competence or question bank' })
  const gmdssPreset = presets.getByRole('button', { name: 'Filter GMDSS GOC question banks' })
  const deckPreset = presets.getByRole('button', { name: 'Filter Deck Management question banks' })
  const enginePreset = presets.getByRole('button', { name: 'Filter Engine Management question banks' })
  const results = editorPage.locator('.admin-bank-picker__option:not(.admin-bank-picker__option--all)')

  // Clicking a track must never open the search box that the user left closed.
  assert.equal(await combobox.getAttribute('aria-expanded'), 'false', 'Search starts closed')
  await gmdssPreset.click()
  assert.equal(await gmdssPreset.getAttribute('aria-pressed'), 'true', 'Preset selects its track')
  assert.equal(await combobox.getAttribute('aria-expanded'), 'false', 'Selecting a track preserves a closed search dropdown')
  assert.equal(await results.count(), 0, 'No dropdown options appear until search is explicitly opened')
  assert.match(await editorPage.locator('.admin-bank-picker__preset-instruction').innerText(), /GMDSS GOC selected.*1 matching question set/)
  await gmdssPreset.click()
  assert.equal(await gmdssPreset.getAttribute('aria-pressed'), 'false', 'Clicking the selected preset deselects it')
  assert.equal(await editorPage.getByRole('button', { name: 'Show all tracks' }).count(), 0, 'Redundant Show all tracks link is absent')
  assert.equal(await combobox.getAttribute('aria-expanded'), 'false', 'Deselecting a track also keeps search closed')

  // If the search box was open, switching or deselecting a track must keep it open.
  await combobox.click()
  assert.equal(await results.count(), 5, 'Opening search with no preset shows all question banks')
  await gmdssPreset.click()
  assert.equal(await combobox.getAttribute('aria-expanded'), 'true', 'Changing track while searching keeps dropdown open')
  assert.equal(await results.count(), 1, 'GMDSS filters to its own part')
  assert.match(await results.first().innerText(), /C1.*Part 2/, 'GMDSS competence and part stay visible')
  await gmdssPreset.click()
  assert.equal(await combobox.getAttribute('aria-expanded'), 'true', 'Deselecting the active track keeps dropdown open')
  assert.equal(await results.count(), 5, 'Deselecting restores the full question-bank list')
  await deckPreset.click()
  assert.equal(await combobox.getAttribute('aria-expanded'), 'true', 'Switching tracks never toggles an open dropdown')
  assert.equal(await results.count(), 1, 'Deck Management shows its own competence')
  await deckPreset.click()
  assert.equal(await combobox.getAttribute('aria-expanded'), 'true', 'Deselecting a track preserves open dropdown state')
  assert.equal(await deckPreset.getAttribute('aria-pressed'), 'false', 'Clicking the selected track restores all-tracks state')
  assert.equal(await results.count(), 5, 'Deselecting restores the complete list without a separate link')

  await combobox.fill('Engine C10')
  assert.equal(await results.count(), 1, 'Global text search still works')
  await combobox.press('Enter')
  assert.equal(await editorPage.getByRole('button', { name: 'OPEN QUESTION BANK' }).isEnabled(), true, 'Selecting a competence enables Open')
  assert.equal(await combobox.getAttribute('aria-expanded'), 'false', 'Selecting a question bank closes the search')
  await deckPreset.click()
  assert.equal(await editorPage.getByRole('button', { name: 'OPEN QUESTION BANK' }).isDisabled(), true, 'Changing tracks clears a bank from the previous track')
  assert.equal(await combobox.getAttribute('aria-expanded'), 'false', 'Changing to a different track keeps a closed dropdown closed')
  await enginePreset.click()
  assert.equal(await combobox.getAttribute('aria-expanded'), 'false', 'Switching from one selected track to another does not force the dropdown open')
  await combobox.click()
  assert.equal(await results.count(), 1, 'Engine Management filter shows its C10 bank after explicit opening')
  await results.first().click()
  await editorPage.getByRole('button', { name: 'OPEN QUESTION BANK' }).click()
  await editorPage.getByText('Question #1', { exact: true }).waitFor()
  await editorPage.addStyleTag({ content: '#square-policy-probe { border-radius: 50% !important } #square-policy-probe::before { content: "probe"; border-radius: 99px !important }' })
  await editorPage.evaluate(() => {
    const probe = document.createElement('div')
    probe.id = 'square-policy-probe'
    probe.style.borderRadius = '80px'
    document.body.append(probe)
  })
  await assertSquareCorners(editorPage)
  await editorPage.locator('#square-policy-probe').evaluate(el => el.remove())
  const retirementCheckbox = editorPage.getByRole('checkbox', { name: 'Retired (exclude from new study sessions)' })
  await retirementCheckbox.focus()
  await editorPage.keyboard.press('Space')
  assert.equal(await retirementCheckbox.isChecked(), true, 'Square checkbox keeps native keyboard selection')
  await editorPage.emulateMedia({ forcedColors: 'active' })
  assert.equal(await retirementCheckbox.evaluate(el => getComputedStyle(el, '::before').transform), 'matrix(1, 0, 0, 1, 0, 0)', 'Checked marker remains visible in forced colors')
  await editorPage.emulateMedia({ forcedColors: 'none' })
  await editorPage.keyboard.press('Space')
  assert.equal(await retirementCheckbox.isChecked(), false, 'Square checkbox can be unchecked with the keyboard')
  const actions = editorPage.locator('.admin-qb-editor-actions')
  assert.equal(await actions.count(), 1, 'Both edit actions share a single, organized workflow bar')
  const queueButton = actions.locator('button.btn-primary')
  const actionFeedback = actions.locator('[role="status"], [role="alert"]')
  assert.equal(await actions.getByRole('button', { name: /APPLY QUESTION EDIT/i }).count(), 0, 'No separate apply action')
  assert.equal(await queueButton.isDisabled(), true, 'Unchanged questions cannot be queued')
  assert.equal(await queueButton.innerText(), 'No changes')
  assert.equal(await editorPage.getByText('Website and Android updates', { exact: true }).count(), 0)
  const imagePicker = editorPage.getByLabel('Attach question image', { exact: true })
  const imageDescription = editorPage.getByLabel('Image description (optional)', { exact: true })
  await imageDescription.waitFor()
  assert.equal(await imageDescription.inputValue(), '', 'A description need not be supplied to attach a diagram')
  await imagePicker.setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('bad') })
  await editorPage.getByRole('alert').filter({ hasText: /Choose a PNG, JPEG or WebP/ }).waitFor()
  assert.equal(await editorPage.getByRole('button', { name: 'Choose image', exact: true }).isEnabled(), true, 'Upload failure remains visible and retryable')
  const png = Buffer.from(await editorPage.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 20; canvas.height = 20; const ctx = canvas.getContext('2d'); ctx.fillStyle = '#167b40'; ctx.fillRect(0, 0, 20, 20); return canvas.toDataURL('image/png').split(',')[1] }), 'base64')
  await imagePicker.setInputFiles({ name: 'engine-diagram.png', mimeType: 'image/png', buffer: png })
  const imageProgress = editorPage.getByRole('progressbar', { name: 'Image upload progress' })
  await imageProgress.waitFor()
  await editorPage.waitForFunction(() => !!document.querySelector('progress[aria-label="Image upload progress"]'))
  assert.equal(await editorPage.getByRole('button', { name: 'Uploading image…', exact: true }).isDisabled(), true)
  assert.equal(await editorPage.getByText('1 image attached to this question’s draft.', { exact: false }).count(), 0, 'Sending bytes is not yet a verified attachment')
  releaseUpload()
  await editorPage.getByText('1 image attached to this question’s draft.', { exact: false }).waitFor({ timeout: 5000 }).catch(async error => { console.error(await editorPage.locator('body').innerText()); throw error })
  const previewImage = editorPage.getByAltText('Diagram for question 1', { exact: true })
  await previewImage.waitFor()
  await editorPage.waitForFunction(() => [...document.querySelectorAll('img')].some(img => img.alt === 'Diagram for question 1' && img.complete && img.naturalWidth > 0))
  await editorPage.getByTitle('Tap to enlarge diagram').click()
  await editorPage.getByRole('dialog', { name: 'Enlarged question diagram' }).waitFor()
  await editorPage.keyboard.press('Escape')
  assert.equal(await imagePicker.isVisible(), false, 'Native reset text cannot falsely say No file chosen after upload')
  assert.equal(await editorPage.getByRole('button', { name: 'Add another image', exact: true }).count(), 1)
  assert(await editorPage.getByRole('button', { name: 'Add another image', exact: true }).evaluate(el => el.clientWidth < el.parentElement.clientWidth * .8), 'Image action does not stretch across the card')
  assert.equal(await editorPage.getByText('Question · Diagram for question 1', { exact: false }).count(), 1, 'Blank description gets a valid default label')
  await editorPage.getByRole('button', { name: 'Remove', exact: true }).click()
  assert.equal(await editorPage.getByRole('button', { name: 'Choose image', exact: true }).count(), 1, 'Removing the last attachment restores choose state')
  await imageDescription.fill('Cooling diagram')
  await imagePicker.setInputFiles({ name: 'engine-diagram.png', mimeType: 'image/png', buffer: png })
  await editorPage.getByText('Question · Cooling diagram', { exact: false }).waitFor()
  await editorPage.getByLabel('Question text', { exact: true }).fill('')
  await editorPage.getByLabel('Explanation').fill('Better cooling explanation')
  await queueButton.click()
  assert.match(await actionFeedback.innerText(), /queue/i, 'One click validates the form and stages the edited CSV')
  await editorPage.getByRole('heading', { name: 'Upload queue (1)' }).waitFor()
  assert.equal(editorApiCalls.includes('publish'), false, 'Staging never publishes')
  assert.equal(await queueButton.isDisabled(), true, 'Already queued changes cannot be staged again')
  assert.equal(await queueButton.innerText(), 'Saved to queue')
  assert.equal(await actions.locator('..').getAttribute('class'), 'admin-qb-editor-sidebar')
  await editorPage.getByLabel('Explanation').fill('A second cooling explanation')
  await editorPage.getByRole('heading', { name: 'Upload queue (0)' }).waitFor()
  await queueButton.click()
  await editorPage.getByRole('heading', { name: 'Upload queue (1)' }).waitFor()
  await editorPage.getByRole('button', { name: 'VALIDATE BATCH', exact: true }).click()
  await editorPage.getByRole('heading', { name: 'Review before publishing' }).waitFor()
  assert.deepEqual(editorApiCalls.filter(a => a === 'validate'), ['validate'], 'Validation is a distinct deliberate step')
  assert.match(editorValidatedFiles[0].content, /HYPERION_MEDIA/, 'Queued CSV includes attachment column')
  assert.match(editorValidatedFiles[0].content, /1,,Prevent corrosion/, 'Question stem remains genuinely empty in the queued CSV')
  assert.match(editorValidatedFiles[0].content, /Cooling diagram/, 'Uploaded image metadata survives apply, queue and validation')
  assert.equal(editorApiCalls.includes('publish'), false)
  for (const width of [1531, 768, 390, 320]) {
    await editorPage.setViewportSize({ width, height: 900 })
    const presetBounds = await presets.boundingBox()
    assert(presetBounds && presetBounds.x >= 0 && presetBounds.x + presetBounds.width <= width, 'Track presets fit viewport width')
    const actionBounds = await queueButton.boundingBox()
    assert(actionBounds && actionBounds.height <= 44 && actionBounds.width < width, 'Queue action stays compact')
    if (width > 1000) assert(await editorPage.locator('.admin-qb-page').evaluate(el => el.clientWidth > 1000), 'Desktop editor uses the wide percentage layout')
    if (width > 1000) {
      const localSearch = editorPage.getByLabel('Find question by number or text', { exact: true })
      await localSearch.fill('What does cooling')
      assert((await editorPage.locator('.admin-qb-question-list').boundingBox()).height < 160, 'Filtered question lists shrink instead of leaving an empty box')
      await localSearch.fill('')
    }
    const frame = await editorPage.getByTitle('Tap to enlarge diagram').boundingBox()
    const controls = await editorPage.locator('.admin-qb-image-controls').boundingBox()
    assert(frame && controls && Math.abs(frame.height - 220) < 2, 'Image previews use a consistent frame height')
    const previewColumn = await editorPage.locator('.admin-qb-image-list').boundingBox()
    assert(frame.width > previewColumn.width * .9, 'Remove controls cannot create a phantom preview column on phones')
    assert(width >= 600 ? controls.x > frame.x + frame.width : controls.y > frame.y + frame.height, 'Image controls sit beside desktop previews and below phone previews')
    const listBounds = await editorPage.locator('.admin-qb-question-list').boundingBox()
    const sidebarActions = await actions.boundingBox()
    assert(sidebarActions && listBounds && sidebarActions.y >= listBounds.y + listBounds.height && sidebarActions.y - listBounds.y - listBounds.height < 24, 'Queue actions immediately follow the question list')
    const choiceA = editorPage.getByLabel('Choice A', { exact: true })
    const choiceB = editorPage.getByLabel('Choice B', { exact: true })
    const a = await choiceA.boundingBox(), b = await choiceB.boundingBox()
    assert(a && b && a.height <= 38 && b.height <= 38, 'Both short and long choices start at a compact one-line height')
    if (width > 1000) await editorPage.waitForFunction(() => { const form = document.querySelector('.admin-qb-question-form'), list = document.querySelector('.admin-qb-question-list'); return form && list && Math.abs(form.getBoundingClientRect().top - list.getBoundingClientRect().top) < 2 && list.getBoundingClientRect().height <= form.getBoundingClientRect().height + 2 })
    assert(width >= 600 ? Math.abs(a.y - b.y) < 5 : b.y > a.y, 'Choices pair on wider screens and stack on phones')
    const remove = editorPage.getByRole('button', { name: 'Remove', exact: true }).first()
    assert.equal(await remove.evaluate(el => getComputedStyle(el).color), 'rgb(220, 38, 38)', 'Remove has red text')
    assert(await editorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Admin editor fits available viewport width')
  }
  assert.deepEqual(editorErrors, [], 'No runtime errors in admin editor workflow')
  await editorPage.getByRole('button', { name: /#2.*What does cooling do/ }).click()
  await editorPage.getByAltText('Saved question image', { exact: true }).waitFor()
  await editorPage.waitForFunction(() => [...document.querySelectorAll('img')].some(img => img.alt === 'Saved question image' && img.complete && img.naturalWidth > 0))
  assert.equal(await editorPage.getByAltText('Cooling diagram', { exact: true }).count(), 0, 'Changing questions clears the previous image')
  assert.equal(await imageProgress.count(), 0, 'Progress does not leak into the next question')
  await editorPage.getByLabel('Choice B', { exact: true }).fill('A long choice that must remain fully editable. '.repeat(30))
  const longChoice = editorPage.getByLabel('Choice B', { exact: true })
  assert(await longChoice.evaluate(el => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto'), 'Long choices retain scrollable content within a compact field')
  await editorPage.getByLabel('Choice A', { exact: true }).fill('')
  await queueButton.click()
  assert.match(await actionFeedback.innerText(), /valid choices/i, 'Invalid current edits are not queued')
  assert.equal(await editorPage.getByRole('heading', { name: 'Upload queue (0)' }).count(), 1)
  assert.equal(await editorPage.getByRole('heading', { name: 'Review before publishing' }).count(), 0, 'Typing revokes an earlier validation preview')
  await actions.getByRole('button', { name: 'Discard changes', exact: true }).click()
  assert.equal(await editorPage.getByLabel('Choice A', { exact: true }).inputValue(), 'Remove heat')
  await editorPage.getByLabel('Explanation', { exact: true }).fill('Second question update')
  await queueButton.click()
  await editorPage.getByRole('button', { name: 'VALIDATE BATCH', exact: true }).click()
  await editorPage.getByRole('heading', { name: 'Review before publishing' }).waitFor()
  assert.match(editorValidatedFiles[0].content, /A second cooling explanation/, 'Earlier question edits remain in the updated full-bank file')
  assert.match(editorValidatedFiles[0].content, /Second question update/, 'The next question stages with one click')
  assert.equal(editorApiCalls.includes('publish'), false)
  await editorPage.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  assert.equal(await editorPage.getByRole('button', { name: 'Remove', exact: true }).first().evaluate(el => getComputedStyle(el).color), 'rgb(239, 68, 68)', 'Remove stays red in dark mode')
  await editorPage.locator('.admin-qb-editor-layout').screenshot({ path: '/tmp/compact-editor-mobile.png', animations: 'disabled' })
  await editorPage.setViewportSize({ width: 1531, height: 1000 })
  await editorPage.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await editorPage.locator('.admin-qb-editor-layout').screenshot({ path: '/tmp/compact-editor-desktop.png', animations: 'disabled' })
  await presets.getByRole('button', { name: 'Search all tracks and competences', exact: true }).click()
  const globalQuery = editorPage.getByRole('textbox', { name: 'Search questions across selected banks', exact: true })
  await globalQuery.fill('cooling')
  const searchesBefore = editorApiCalls.filter(action => action === 'editor-search').length
  assert.equal(searchesBefore, 0, 'Typing does not scan banks or call Supabase')
  await editorPage.getByRole('button', { name: 'Search questions', exact: true }).click()
  await editorPage.getByRole('button', { name: /Cooling question in another track/ }).waitFor()
  assert.equal(editorApiCalls.filter(action => action === 'editor-search').length, 2, 'All-track search follows bounded immutable pages')
  await editorPage.getByRole('button', { name: /Cooling question in another track/ }).click()
  await editorPage.getByText('Question #1', { exact: true }).waitFor()
  assert.equal(await editorPage.getByLabel('Question text', { exact: true }).inputValue(), 'Why is water treated?', 'Search result opens its exact bank and ordinal')
  await editorPage.getByLabel('Choice A', { exact: true }).fill('Unqueued change')
  await editorPage.getByRole('button', { name: /What does cooling do/ }).click()
  assert.equal(await editorPage.getByLabel('Choice A', { exact: true }).inputValue(), 'Unqueued change', 'Opening another result cannot discard current edits')
  await actions.getByRole('button', { name: 'Discard changes', exact: true }).click()
  await enginePreset.click()
  await combobox.click()
  await editorPage.getByRole('option', { name: /All competences/ }).click()
  await globalQuery.fill('cooling')
  await editorPage.getByRole('button', { name: 'Search questions', exact: true }).click()
  await editorPage.getByRole('button', { name: /What does cooling do/ }).waitFor()
  assert.equal(editorSearchRequests.at(-1).track, 'ENGINE_MGT', 'All competences searches only the selected track')
  await editorPage.getByRole('button', { name: /What does cooling do/ }).click()
  await editorPage.getByText('Question #2', { exact: true }).waitFor()
  assert.equal(await editorPage.getByLabel('Explanation', { exact: true }).inputValue(), 'Second question update', 'Returning to a staged bank preserves its queued edits')
  fixtureBankRevision = 'b'.repeat(40)
  await editorPage.getByRole('button', { name: 'Search questions', exact: true }).click()
  await editorPage.getByRole('button', { name: /What does cooling do/ }).waitFor()
  await editorPage.getByRole('button', { name: /What does cooling do/ }).click()
  await editorPage.getByRole('alert').filter({ hasText: /bank changed since your draft/i }).waitFor()
  assert.equal(await editorPage.getByLabel('Explanation', { exact: true }).inputValue(), 'Second question update', 'A newer search revision cannot silently replace a queued draft')
  await editorPage.getByRole('button', { name: 'Clear queue', exact: true }).click()
  await actions.getByRole('button', { name: 'Discard bank draft', exact: true }).click()
  await editorPage.getByRole('button', { name: /What does cooling do/ }).click()
  await editorPage.getByText('Question #2', { exact: true }).waitFor()
  assert.equal(await editorPage.getByLabel('Explanation', { exact: true }).inputValue(), 'Temperature control', 'Explicitly discarded drafts reopen from the current bank revision')
  const loadedBeforeRevisionChange = editorApiCalls.filter(action => action === 'editor-load').length
  fixtureBankRevision = 'c'.repeat(40)
  await editorPage.getByRole('button', { name: 'Search questions', exact: true }).click()
  await editorPage.getByRole('button', { name: /What does cooling do/ }).waitFor()
  const refreshedBank = editorPage.waitForResponse(response => response.url().endsWith('/api/question-bank/admin') && response.request().postDataJSON()?.action === 'editor-load')
  await editorPage.getByRole('button', { name: /What does cooling do/ }).click()
  await refreshedBank
  assert.equal(editorApiCalls.filter(action => action === 'editor-load').length, loadedBeforeRevisionChange + 1, 'A clean same-bank editor reloads when search sees a newer revision')
  await editorPage.setViewportSize({ width: 390, height: 900 })
  await presets.getByRole('button', { name: 'Search all tracks and competences', exact: true }).click()
  await globalQuery.fill('cooling')
  await editorPage.getByRole('button', { name: 'Search questions', exact: true }).click()
  await editorPage.getByRole('button', { name: /Cooling question in another track/ }).waitFor()
  assert(await editorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'All-track search fits a phone screen')
  await editorPage.getByRole('button', { name: /What does cooling do/ }).click()
  await editorPage.getByText('Question #2', { exact: true }).waitFor()
  await editorPage.locator('.admin-qb-editor-layout').screenshot({ path: '/tmp/admin-all-tracks-mobile.png', animations: 'disabled' })
  assert.deepEqual(editorErrors, [], 'No runtime errors after cross-bank searching and revision changes')
  await assertSquareCorners(editorPage)
  console.log('PASS: admin image upload, optional descriptions, removal, apply/queue metadata and responsive editor workflow')
  await editorPage.close()

  const visitorQrPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await visitorQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await visitorQrPage.getByRole('heading', { name: 'Checkout temporarily unavailable' }).waitFor()
  assert.equal(await visitorQrPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'A signed-in non-admin cannot reveal the QR receiving code while checkout is disabled')
  assert.equal(await visitorQrPage.locator('.qr-checkout-bank').count(), 0,
    'A non-admin cannot reveal bank transfer instructions through a direct link')
  await visitorQrPage.close()

  const publicQrPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await publicQrPage.addInitScript(() => localStorage.setItem('fixture-checkout-enabled', 'yes'))
  await publicQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await publicQrPage.locator('.qr-checkout-image-wrap img').waitFor()
  assert.equal(await publicQrPage.locator('.qr-checkout-bank').count(), 1,
    'A signed-in non-admin can see the official QR and bank details when purchasing is enabled')
  assert.equal(await publicQrPage.locator('.qr-checkout-eyebrow').innerText(), 'HYPERION MARITIME · MANUAL PAYMENT',
    'Customer checkout uses the shared payment label')
  assert.equal(await publicQrPage.getByText('ADMIN PREVIEW').count(), 0,
    'Customer checkout does not carry an admin-preview label')
  await publicQrPage.evaluate(() => {
    localStorage.setItem('fixture-checkout-enabled', 'no')
    window.dispatchEvent(new Event('focus'))
  })
  await publicQrPage.getByRole('heading', { name: 'Checkout temporarily unavailable' }).waitFor()
  assert.equal(await publicQrPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'Disabling checkout removes the QR from an existing public tab when it refreshes availability')
  await publicQrPage.close()

  const guestQrPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await guestQrPage.addInitScript(() => {
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-guest', 'yes')
  })
  await guestQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await guestQrPage.getByRole('heading', { name: 'Sign in to checkout' }).waitFor()
  assert.equal(await guestQrPage.locator('.qr-checkout-header').count(), 0,
    'A direct QR link must not show the checkout page before Google sign-in')
  assert.equal(await guestQrPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'Guests must sign in before seeing a payable QR and submitting an untraceable payment')
  await guestQrPage.getByRole('button', { name: 'SIGN IN WITH GOOGLE' }).click()
  await guestQrPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'sign-in-google'))
  assert.equal(await guestQrPage.evaluate(() => JSON.parse(localStorage.getItem('hyperion-oauth-return-to')).path),
    '/checkout/qr?items=oic_nw:month', 'Google sign-in must return to the selected QR checkout')
  await guestQrPage.close()

  const guestBasketPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await guestBasketPage.addInitScript(() => {
    localStorage.setItem('fixture-guest', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('hyperion-account-basket-v1', JSON.stringify([{ code: 'oic_nw', term: 'month' }]))
  })
  await guestBasketPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  await guestBasketPage.getByRole('heading', { name: 'Sign in to checkout' }).waitFor()
  assert.equal(await guestBasketPage.locator('.basket-selected-card, .basket-summary').count(), 0,
    'Guests cannot view the Checkout selection or order summary')
  await guestBasketPage.locator('.account-main').getByRole('button', { name: 'SIGN IN WITH GOOGLE' }).click()
  await guestBasketPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'sign-in-google'))
  assert.equal(await guestBasketPage.evaluate(() => JSON.parse(localStorage.getItem('hyperion-oauth-return-to')).path.toLowerCase()),
    '/basket', 'Google sign-in preserves the originally requested checkout route')
  await guestBasketPage.evaluate(() => {
    localStorage.removeItem('fixture-guest')
    window.emitFixtureAuth('SIGNED_IN')
  })
  await guestBasketPage.locator('.basket-summary').waitFor()
  assert.match(await guestBasketPage.locator('.basket-summary').innerText(), /₱79/)
  assert(await guestBasketPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Guest checkout fits a phone screen')
  await guestBasketPage.close()

  const guestLifetimePage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await guestLifetimePage.addInitScript(() => {
    localStorage.setItem('fixture-guest', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await guestLifetimePage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=lifetime`)
  await guestLifetimePage.getByRole('heading', { name: 'Sign in to checkout' }).waitFor()
  assert.equal(await guestLifetimePage.locator('.lifetime-checkout-summary').count(), 0,
    'Lifetime Checkout is unavailable to unsigned visitors')
  await guestLifetimePage.locator('.account-main').getByRole('button', { name: 'SIGN IN WITH GOOGLE' }).click()
  await guestLifetimePage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'sign-in-google'))
  assert.equal(await guestLifetimePage.evaluate(() => JSON.parse(localStorage.getItem('hyperion-oauth-return-to')).path),
    '/checkout?lifetime_product=engine_ew', 'Google sign-in keeps the selected Lifetime track')
  assert(await guestLifetimePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Guest Lifetime checkout fits a phone screen')
  await guestLifetimePage.close()

  const disconnectedQrPage = await browser.newPage()
  await disconnectedQrPage.addInitScript(() => {
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-checkout-fetch-fails', 'yes')
  })
  await disconnectedQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await disconnectedQrPage.getByRole('heading', { name: 'Checkout temporarily unavailable' }).waitFor()
  assert.equal(await disconnectedQrPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'An unavailable server-side setting must fail closed')
  await disconnectedQrPage.close()

  const publicBasketPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await publicBasketPage.addInitScript(() => {
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('hyperion-account-basket-v1', JSON.stringify([{ code: 'oic_nw', term: 'month' }]))
  })
  await publicBasketPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  const publicCheckout = publicBasketPage.getByRole('button', { name: 'CHECKOUT', exact: true })
  await publicCheckout.and(publicBasketPage.locator(':enabled')).waitFor()
  await publicCheckout.click()
  await publicBasketPage.locator('.qr-checkout-image-wrap img').waitFor()
  await publicBasketPage.close()

  const publicStorePage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await publicStorePage.addInitScript(() => localStorage.setItem('fixture-checkout-enabled', 'yes'))
  await publicStorePage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account`)
  const publicBuyNow = publicStorePage.locator('.account-product-card').first().getByRole('button', { name: 'BUY NOW', exact: true })
  await publicStorePage.waitForFunction(() => {
    const button = document.querySelector('.account-product-card .store-buy-button')
    return button && !button.disabled
  })
  await publicStorePage.evaluate(() => {
    localStorage.setItem('fixture-checkout-enabled', 'no')
    window.dispatchEvent(new Event('focus'))
  })
  await publicStorePage.waitForFunction(() => document.querySelector('.account-product-card .store-buy-button')?.disabled)
  assert.equal(await publicBuyNow.isDisabled(), true, 'Disabling website checkout also disables Buy Now in an existing store tab')
  await publicStorePage.close()

  const guestStorePage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await guestStorePage.addInitScript(() => {
    localStorage.setItem('fixture-guest', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await guestStorePage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account`)
  const guestBuyNow = guestStorePage.locator('.account-product-card').first().getByRole('button', { name: 'BUY NOW', exact: true })
  await guestStorePage.waitForFunction(() => {
    const button = document.querySelector('.account-product-card .store-buy-button')
    return button && !button.disabled
  })
  assert.equal(await guestBuyNow.isVisible(), true, 'BUY NOW is visible even without a signed-in account')
  await guestBuyNow.click()
  await guestStorePage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'sign-in-google'))
  assert.equal(await guestStorePage.getByRole('heading', { name: 'Checkout', exact: true }).count(), 0,
    'BUY NOW must start Google sign-in before navigating to Checkout')
  assert.equal(await guestStorePage.evaluate(() => JSON.parse(localStorage.getItem('hyperion-oauth-return-to')).path),
    '/checkout', 'Google returns a BUY NOW customer to the preserved basket')
  assert.equal(await guestStorePage.evaluate(() => JSON.parse(localStorage.getItem('hyperion-account-basket-v1')).length), 1,
    'The purchase selection survives the Google sign-in redirect')
  await guestStorePage.close()

  const publicLifetimePage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await publicLifetimePage.addInitScript(() => localStorage.setItem('fixture-checkout-enabled', 'yes'))
  await publicLifetimePage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=lifetime`)
  const lifetimeCheckoutButton = publicLifetimePage.getByRole('button', { name: 'CHECKOUT', exact: true })
  await lifetimeCheckoutButton.waitFor()
  await lifetimeCheckoutButton.click()
  await publicLifetimePage.locator('.qr-checkout-image-wrap img').waitFor()
  assert.equal(await publicLifetimePage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), 1,
    'Lifetime checkout creates one server-priced manual request before showing transfer instructions')
  assert.equal(await publicLifetimePage.evaluate(() =>
    window.accountFixtureCalls.filter(call => call.action === 'create-lifetime-checkout:create').length), 0,
    'Public Lifetime checkout also uses QR without initiating PayMongo')
  await publicLifetimePage.close()

  const adminEnabledQrPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await adminEnabledQrPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await adminEnabledQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await adminEnabledQrPage.locator('.qr-checkout-image-wrap img').waitFor()
  assert.equal(await adminEnabledQrPage.locator('.qr-checkout-eyebrow').innerText(), 'HYPERION MARITIME · MANUAL PAYMENT',
    'Administrators see the same payment label as customers, not an admin preview')
  assert.equal(await adminEnabledQrPage.getByText('ADMIN PREVIEW').count(), 0)
  assert.equal(await adminEnabledQrPage.locator('.qr-checkout-bank').count(), 1,
    'Administrator sees the same QR and bank-transfer columns as a paying customer when public checkout is ON')
  assert.equal(await adminEnabledQrPage.locator('.qr-checkout-image-wrap img').getAttribute('src'), '/qr-ph.png')
  await adminEnabledQrPage.close()

  const previewQrPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await previewQrPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await previewQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr-preview`)
  await previewQrPage.getByRole('combobox', { name: 'Reviewer track' }).selectOption('oic_nw')
  await previewQrPage.locator('.qr-checkout-image-wrap img').waitFor()
  assert.equal(await previewQrPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), 0,
    'Previewing a track does not silently create an unpaid request')
  await previewQrPage.getByRole('button', { name: 'CONTINUE TO CHECKOUT' }).click()
  await previewQrPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'create-manual-checkout-claim:'))
  await previewQrPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).waitFor()
  await previewQrPage.close()

  for (const { extraFlag, warning } of [
    { extraFlag: 'fixture-renewal-play', warning: 'Google Play license already covers this period' },
    { extraFlag: 'fixture-manual-price-mismatch', warning: 'saved request amount differs' },
  ]) {
    const guardedPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
    await guardedPage.addInitScript(flag => {
      localStorage.setItem('fixture-admin', 'yes')
      localStorage.setItem('fixture-checkout-enabled', 'yes')
      localStorage.setItem('fixture-manual-claim', 'yes')
      localStorage.setItem(flag, 'yes')
    }, extraFlag)
    await guardedPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
    await guardedPage.getByRole('alert').filter({ hasText: warning }).waitFor()
    assert.equal(await guardedPage.locator('.qr-checkout-image-wrap img').count(), 0,
      'A stored request cannot expose bank details after an entitlement or price mismatch')
    assert.equal(await guardedPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), 0,
      'Previously paid or mismatched checkouts must not create another request')
    await guardedPage.close()
  }

  const adminQrPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await adminQrPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await adminQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await adminQrPage.getByRole('heading', { name: 'QR Payment Checkout' }).waitFor()
  await adminQrPage.locator('.qr-checkout-image-wrap img').waitFor()
  await adminQrPage.waitForFunction(() => window.accountFixtureCalls.some(call =>
    call.action === 'create-manual-checkout-claim:' && call.data?.selection === 'oic_nw:month'))
  assert.match(await adminQrPage.getByRole('status').filter({ hasText: 'Your payment request is already pending verification' }).innerText(),
    /33333333-3333-4333-8333-333333333333/, 'Opening checkout immediately registers a pending request')
  const proofInstructions = adminQrPage.locator('.qr-checkout-grid > .qr-checkout-panel').nth(1)
  assert.equal(await proofInstructions.getByRole('heading', { level: 2 }).innerText(), '2. Send your payment receipt')
  const proofHelp = await proofInstructions.getByText(/^After paying, tap/).innerText()
  assert.match(proofHelp, /After paying.*SUBMIT PAYMENT PROOF.*Messenger.*receipt.*account/s,
    'Customers see simple instructions to submit a receipt without copying a text block')
  assert.doesNotMatch(proofHelp, /unverified|submission|administrator|\bID\b/i,
    'Customer instructions do not expose payment-review jargon')
  const saveQr = adminQrPage.getByRole('link', { name: 'Download QR Ph image' })
  assert.equal(await saveQr.getAttribute('href'), '/qr-ph.png', 'The displayed QR is the downloadable original image')
  assert.equal(await saveQr.getAttribute('download'), 'hyperion-qr-ph.png', 'QR image saves with a meaningful filename')
  await adminQrPage.waitForFunction(() => {
    const qr = document.querySelector('.qr-checkout-image-wrap img')
    return qr?.complete && qr.naturalWidth === 1024 && qr.naturalHeight === 1024
  })
  const downloadedQr = adminQrPage.waitForEvent('download')
  await saveQr.click()
  assert.equal((await downloadedQr).suggestedFilename(), 'hyperion-qr-ph.png', 'The overlay icon downloads the original QR file')
  assert.equal(await adminQrPage.getByRole('button', { name: 'Bank transfer' }).count(), 0, 'QR and bank details appear together without tabs')
  assert.equal(await adminQrPage.locator('.qr-checkout-bank dl > div').nth(1).locator('dd').innerText(), 'HYPERION MARITIME')
  assert.match(await adminQrPage.locator('.qr-checkout-bank').innerText(), /MARIBANK PHILIPPINES INC\..*14075599602/s)
  assert.doesNotMatch(await adminQrPage.locator('.qr-checkout-bank').innerText(), /BPI/i)
  assert.match(await adminQrPage.locator('.qr-checkout-transfer-notice').filter({ hasText: 'Use InstaPay only' }).innerText(), /Use InstaPay only\. Never use PESONet\./)
  const activationNotice = adminQrPage.locator('.qr-checkout-activation-notice')
  assert.match(await activationNotice.innerText(), /allow 24–48 hours.*verification and license activation.*after 48 hours/s,
    'Checkout explains the manual activation timeframe and when to follow up')
  assert.equal(await activationNotice.getByRole('link', { name: 'Hyperion Facebook page' }).getAttribute('href'),
    'https://www.facebook.com/HyperionMaritime/', 'Follow-ups use Hyperion’s existing Facebook page')
  assert.equal(await adminQrPage.locator('.qr-checkout-bank .qr-checkout-total').count(), 1,
    'The transfer amount belongs with the bank details, not below both payment columns')
  assert.equal(await adminQrPage.locator('#qr-checkout-details').count(), 0, 'The copyable payment text is removed')
  assert.match(await proofInstructions.locator('.qr-checkout-account-email').innerText(), /synthetic@example\.invalid/)
  for (const width of [1920, 1440, 1024, 860, 390, 320]) {
    await adminQrPage.setViewportSize({ width, height: 900 })
    const layout = await adminQrPage.evaluate(() => {
      const [qr, proof] = [...document.querySelectorAll('.qr-checkout-grid > .qr-checkout-panel')]
      const copy = document.querySelector('.qr-checkout-messenger')
      const page = document.querySelector('.qr-checkout-page')
      const image = document.querySelector('.qr-checkout-image-wrap')
      const qrImage = image.querySelector('img')
      const download = document.querySelector('.qr-checkout-download')
      const bank = document.querySelector('.qr-checkout-bank')
      const qrContent = document.querySelector('.qr-checkout-qr-content')
      const bankRows = [...document.querySelectorAll('.qr-checkout-bank dl > div')]
      const qrBox = qr.getBoundingClientRect()
      const proofBox = proof.getBoundingClientRect()
      const copyBox = copy.getBoundingClientRect()
      const imageBox = image.getBoundingClientRect()
      const qrImageBox = qrImage.getBoundingClientRect()
      const downloadBox = download.getBoundingClientRect()
      return {
        qr: { x: qrBox.x, y: qrBox.y, right: qrBox.right, bottom: qrBox.bottom },
        proof: { x: proofBox.x, y: proofBox.y, right: proofBox.right, bottom: proofBox.bottom },
        copy: { x: copyBox.x, right: copyBox.right, height: copyBox.height },
        pageWidth: page.getBoundingClientRect().width,
        bankBottom: bank.getBoundingClientRect().bottom,
        bankContentBottom: bank.lastElementChild.getBoundingClientRect().bottom,
        qrContentBottom: qrContent.getBoundingClientRect().bottom,
        qrImageWidth: qrImageBox.width,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        qrDownloadOverlay: downloadBox.x >= imageBox.x && downloadBox.right <= imageBox.right && downloadBox.y >= imageBox.y && downloadBox.bottom <= imageBox.bottom,
        downloadClearOfCode: downloadBox.left >= qrImageBox.right,
        separatedBankColumns: bankRows.every(row => {
          const value = row.querySelector('dd')
          const action = row.querySelector('button')
          const rowBox = row.getBoundingClientRect()
          const buttonBox = action.getBoundingClientRect()
          return getComputedStyle(value).borderLeftStyle === 'solid' && getComputedStyle(action).borderLeftStyle === 'solid' && buttonBox.right <= rowBox.right + 1 && buttonBox.right > rowBox.right - 12
        }),
      }
    })
    assert(layout.pageOverflow <= 1, `QR checkout must fit ${width}px without horizontal page scrolling`)
    assert(layout.qrDownloadOverlay, `QR download icon must overlay the image at ${width}px`)
    assert(layout.downloadClearOfCode, `QR download icon must not obscure scannable modules at ${width}px`)
    if (width >= 1440) assert(layout.qrImageWidth >= 280, `QR must be larger on desktop at ${width}px`)
    if (width === 390) assert(layout.qrImageWidth >= 240, 'QR must be large enough to scan on phones')
    assert(layout.separatedBankColumns, `Bank transfer rows need visually separated columns and right-aligned copy buttons at ${width}px`)
    assert(layout.bankBottom - layout.bankContentBottom < 16, `Bank instructions must use the available column height at ${width}px`)
    if (width >= 1440) assert(Math.abs(layout.bankBottom - layout.qrContentBottom) < 95,
      `QR and transfer columns must be proportionally aligned at ${width}px`)
    if (width >= 960) assert(layout.pageWidth >= Math.min(width - 100, 1050),
      `Desktop QR checkout must use its available width at ${width}px (rendered ${layout.pageWidth}px)`)
    assert(layout.copy.x >= 0 && layout.copy.right <= width && layout.copy.height >= 44,
      `Submit payment proof action must remain accessible at ${width}px`)
    if (width >= 960) {
      assert(layout.proof.x > layout.qr.right, `Desktop QR and proof panels must be side by side at ${width}px`)
      assert(Math.max(layout.qr.bottom, layout.proof.bottom) < 850,
        `Desktop checkout panels must remain above the fold in a 900px viewport at ${width}px (QR ${layout.qr.bottom.toFixed(1)}px, proof ${layout.proof.bottom.toFixed(1)}px)`)
    }
    else assert(layout.proof.y > layout.qr.y && Math.abs(layout.proof.x - layout.qr.x) <= 1,
      `Smaller screens must stack the QR and proof panels at ${width}px`)
  }
  await adminQrPage.setViewportSize({ width: 390, height: 900 })
  assert(await adminQrPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Bank details fit a phone viewport')
  await adminQrPage.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copiedBankDetails = text } } })
  })
  await adminQrPage.getByRole('button', { name: 'Copy bank', exact: true }).click()
  assert.equal(await adminQrPage.evaluate(() => window.copiedBankDetails), 'MARIBANK PHILIPPINES INC.')
  await adminQrPage.getByRole('button', { name: 'Copy account name', exact: true }).click()
  assert.equal(await adminQrPage.evaluate(() => window.copiedBankDetails), 'HYPERION MARITIME')
  await adminQrPage.getByRole('button', { name: 'Copy account number', exact: true }).click()
  assert.equal(await adminQrPage.evaluate(() => window.copiedBankDetails), '14075599602')
  await adminQrPage.context().route('https://m.me/**', route => route.fulfill({ contentType: 'text/html', body: 'Synthetic Messenger page' }))
  const checkoutUrl = adminQrPage.url()
  const priorClaimCount = await adminQrPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length)
  assert(priorClaimCount >= 1, 'Checkout records its payment request before the proof button is pressed')
  await adminQrPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).click()
  const confirmPayment = adminQrPage.getByRole('dialog', { name: 'Have you already sent the payment?' })
  await confirmPayment.waitFor()
  assert.match(await confirmPayment.innerText(), /completed.*transfer.*Messenger.*receipt/s)
  assert.equal(await adminQrPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), priorClaimCount,
    'Opening confirmation does not create a second pending request')
  await confirmPayment.getByRole('button', { name: 'NO', exact: true }).click()
  await confirmPayment.waitFor({ state: 'hidden' })
  assert.equal(await adminQrPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), priorClaimCount,
    'NO leaves the existing payment request untouched')
  await adminQrPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).click()
  await adminQrPage.getByRole('dialog', { name: 'Have you already sent the payment?' }).waitFor()
  await adminQrPage.keyboard.press('Escape')
  await adminQrPage.getByRole('dialog', { name: 'Have you already sent the payment?' }).waitFor({ state: 'hidden' })
  assert.equal(await adminQrPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), priorClaimCount,
    'Escape also dismisses without creating a second request')
  await adminQrPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).click()
  const messengerPopupPromise = adminQrPage.waitForEvent('popup')
  await adminQrPage.getByRole('dialog', { name: 'Have you already sent the payment?' }).getByRole('button', { name: 'YES', exact: true }).click()
  const messengerPopup = await messengerPopupPromise
  await messengerPopup.waitForURL('https://m.me/HyperionMaritime')
  assert.equal(adminQrPage.url(), checkoutUrl, 'Opening Messenger keeps the original checkout tab available')
  assert.equal(await adminQrPage.evaluate(() => window.copiedBankDetails), '14075599602',
    'Submitting proof does not copy a payment text to the clipboard')
  await messengerPopup.close()
  assert.equal(await adminQrPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).count(), 0,
    'The proof button is available only once per pending checkout')
  assert.equal(await adminQrPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), priorClaimCount,
    'Opening Messenger never creates another pending request')
  assert(await adminQrPage.evaluate(() => window.accountFixtureCalls.some(call => call.action === 'create-manual-checkout-claim:' && call.data?.selection === 'oic_nw:month')),
    'The server-priced claim was already saved on checkout entry')
  await adminQrPage.reload()
  await adminQrPage.getByRole('heading', { name: 'Payment request pending verification' }).waitFor()
  assert.equal(await adminQrPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), 0,
    'Reloading an existing pending checkout never inserts a second request')
  assert.match(await adminQrPage.locator('.qr-checkout-account-email').innerText(), /synthetic@example\.invalid/,
    'Returning customers can see which email to send with their Messenger receipt')
  assert.match(await adminQrPage.getByRole('status').filter({ hasText: 'Payment request pending verification' }).innerText(), /Request ID: 33333333-3333-4333-8333-333333333333.*Deck OIC-NW/s,
    'A pending request retains its exact reference and track for unambiguous Messenger matching')
  assert.equal(await adminQrPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).count(), 0,
    'The submit action stays unavailable after reload because the claim is stored server-side')
  assert.equal(await adminQrPage.getByRole('link', { name: 'OPEN MESSENGER', exact: true }).getAttribute('target'), '_blank',
    'Customers can reopen Messenger to finish sending their receipt without making another claim')
  assert.equal(await adminQrPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'A pending manual claim hides the payment QR to discourage duplicate transfers')
  for (const { width, height, direction } of [
    { width: 390, height: 900, direction: 'column' },
    { width: 736, height: 414, direction: 'row' },
    { width: 1280, height: 900, direction: 'row' },
  ]) {
    await adminQrPage.setViewportSize({ width, height })
    const actions = adminQrPage.locator('.qr-checkout-pending-actions')
    assert.deepEqual((await actions.locator('a').allTextContents()).map(value => value.trim()),
      ['VIEW PAYMENT HISTORY', 'OPEN MESSENGER', 'CHANGE REVIEWER DURATION'],
      `Checkout action order stays consistent at ${width}px`)
    assert.equal(await actions.evaluate(element => getComputedStyle(element).flexDirection), direction)
    const links = await actions.locator('a').evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect()
      return { x: rect.x, y: rect.y, height: rect.height, border: getComputedStyle(element).borderTopWidth }
    }))
    assert(links.every(link => link.border === '0px' && link.height >= 44), 'Pending checkout actions are unboxed and touch-sized')
    assert(direction === 'column'
      ? links.every((link, index) => index === 0 || link.y >= links[index - 1].y + links[index - 1].height - 1)
      : links.every((link, index) => index === 0 || (Math.abs(link.y - links[0].y) <= 1 && link.x > links[index - 1].x)))
    assert(await adminQrPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Actions fit the viewport')
  }
  assert.equal(await adminQrPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).count(), 0,
    'Pending checkout uses explanatory text instead of a large disabled submit button')
  await adminQrPage.getByRole('link', { name: 'CHANGE REVIEWER DURATION' }).click()
  await adminQrPage.getByLabel('Deck OIC-NW access duration').waitFor()
  assert.equal(await adminQrPage.getByLabel('Deck OIC-NW access duration').inputValue(), 'month',
    'Change duration opens the editor for the pending purchase, not a different-track checkout')
  await adminQrPage.close()

  const blockedMessengerPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await blockedMessengerPage.addInitScript(() => { localStorage.setItem('fixture-admin', 'yes'); localStorage.setItem('fixture-checkout-enabled', 'yes') })
  await blockedMessengerPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await blockedMessengerPage.locator('.qr-checkout-image-wrap img').waitFor()
  await blockedMessengerPage.evaluate(() => { window.open = () => null })
  await blockedMessengerPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).click()
  await blockedMessengerPage.getByRole('dialog', { name: 'Have you already sent the payment?' }).getByRole('button', { name: 'YES' }).click()
  await blockedMessengerPage.getByRole('heading', { name: 'Payment request pending verification' }).waitFor()
  assert.equal(await blockedMessengerPage.getByRole('link', { name: 'OPEN MESSENGER', exact: true }).getAttribute('target'), '_blank')
  assert.equal(await blockedMessengerPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).count(), 0)
  await blockedMessengerPage.close()

  const staleClaimPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await staleClaimPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await staleClaimPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await staleClaimPage.locator('.qr-checkout-image-wrap img').waitFor()
  await staleClaimPage.evaluate(() => { localStorage.setItem('fixture-manual-cancelled', 'yes'); window.open = () => null })
  await staleClaimPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).click()
  await staleClaimPage.getByRole('dialog', { name: 'Have you already sent the payment?' }).getByRole('button', { name: 'YES' }).click()
  await staleClaimPage.getByRole('alert').filter({ hasText: 'payment request is no longer active' }).waitFor()
  assert.equal(await staleClaimPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'Proof submission fails closed after another tab cancels the pending claim')
  await staleClaimPage.close()

  const expiredOnFocusPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await expiredOnFocusPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await expiredOnFocusPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await expiredOnFocusPage.locator('.qr-checkout-image-wrap img').waitFor()
  await expiredOnFocusPage.evaluate(() => {
    localStorage.setItem('fixture-manual-expired', 'yes')
    window.dispatchEvent(new Event('focus'))
  })
  await expiredOnFocusPage.getByRole('alert').filter({ hasText: 'payment request is no longer valid' }).waitFor()
  assert.equal(await expiredOnFocusPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'Returning to an expired checkout hides transfer instructions before payment')
  await expiredOnFocusPage.close()

  const licensedOnFocusPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await licensedOnFocusPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
  })
  await licensedOnFocusPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await licensedOnFocusPage.locator('.qr-checkout-image-wrap img').waitFor()
  await licensedOnFocusPage.evaluate(() => {
    localStorage.setItem('fixture-renewal-play', 'yes')
    window.dispatchEvent(new Event('focus'))
  })
  await licensedOnFocusPage.getByRole('alert').filter({ hasText: 'Google Play license already covers' }).waitFor()
  assert.equal(await licensedOnFocusPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'A license granted in another tab hides the still-open payment QR on return')
  await licensedOnFocusPage.close()

  const simultaneousCheckoutPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await simultaneousCheckoutPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-duplicate-conflict', 'yes')
  })
  await simultaneousCheckoutPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await simultaneousCheckoutPage.locator('.qr-checkout-image-wrap img').waitFor()
  await simultaneousCheckoutPage.evaluate(() => { window.open = () => null })
  const conflictRequests = await simultaneousCheckoutPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length)
  await simultaneousCheckoutPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).click()
  await simultaneousCheckoutPage.getByRole('dialog', { name: 'Have you already sent the payment?' }).getByRole('button', { name: 'YES' }).click()
  await simultaneousCheckoutPage.getByRole('heading', { name: 'Payment request pending verification' }).waitFor()
  assert.equal(await simultaneousCheckoutPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), conflictRequests,
    'A concurrent request discovered on checkout entry is never created again by the proof button')
  assert.match(await simultaneousCheckoutPage.locator('.qr-checkout-account-email').innerText(), /synthetic@example\.invalid/)
  assert.equal(await simultaneousCheckoutPage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).count(), 0,
    'An already-open request discovered during submission removes the second submit action')
  assert.equal(await simultaneousCheckoutPage.locator('.qr-checkout-bank').count(), 0)
  await simultaneousCheckoutPage.close()

  const lostResponsePage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await lostResponsePage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-lost-claim-response', 'yes')
  })
  await lostResponsePage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await lostResponsePage.locator('.qr-checkout-image-wrap img').waitFor()
  const lostResponseRequests = await lostResponsePage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length)
  await lostResponsePage.evaluate(() => { window.open = () => null })
  await lostResponsePage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).click()
  await lostResponsePage.getByRole('dialog', { name: 'Have you already sent the payment?' }).getByRole('button', { name: 'YES' }).click()
  await lostResponsePage.getByRole('heading', { name: 'Payment request pending verification' }).waitFor()
  assert.equal(await lostResponsePage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), lostResponseRequests,
    'A claim persisted before the response was lost must not be recreated when submitting proof')
  assert.equal(await lostResponsePage.getByRole('button', { name: 'SUBMIT PAYMENT PROOF' }).count(), 0,
    'A saved request remains blocked even if the network loses the creation response')
  assert.equal(await lostResponsePage.locator('.qr-checkout-image-wrap img').count(), 0)
  await lostResponsePage.close()

  const pendingCheckoutPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await pendingCheckoutPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-pending-orders', 'yes')
  })
  await pendingCheckoutPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await pendingCheckoutPage.getByRole('alert').filter({ hasText: /unresolved checkout/i }).waitFor()
  assert.equal(await pendingCheckoutPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), 0,
    'A prior unresolved payment blocks automatic request creation')
  assert.equal(await pendingCheckoutPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'Unresolved PayMongo payment prevents a new QR transfer for the same track')
  await pendingCheckoutPage.close()

  const customerCancelPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await customerCancelPage.addInitScript(() => {
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-manual-claim', 'yes')
  })
  await customerCancelPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account`)
  const cancelNotice = customerCancelPage.getByRole('status', { name: 'Pending payment verification' })
  await cancelNotice.waitFor()
  for (const { width, height, direction } of [
    { width: 390, height: 900, direction: 'column' },
    { width: 736, height: 414, direction: 'row' },
    { width: 1280, height: 900, direction: 'row' },
  ]) {
    await customerCancelPage.setViewportSize({ width, height })
    const actions = cancelNotice.locator('.manual-checkout-actions')
    assert.deepEqual((await actions.locator('a, button').allTextContents()).map(text => text.trim()),
      ['VIEW PAYMENT HISTORY', 'SWITCH REVIEWER DURATION', 'CANCEL PURCHASE'],
      `Pending purchase actions keep the requested order at ${width}px`)
    assert.equal(await actions.evaluate(element => getComputedStyle(element).flexDirection), direction,
      `Pending purchase actions ${direction === 'column' ? 'stack' : 'align horizontally'} at ${width}px`)
    const boxes = await actions.locator('a, button').evaluateAll(elements => elements.map(element => {
      const box = element.getBoundingClientRect()
      return { x: box.x, y: box.y, height: box.height, border: getComputedStyle(element).borderTopWidth }
    }))
    assert(boxes.every(box => box.border === '0px' && box.height >= 44), 'Text-only actions remain easy to tap without button boxes')
    assert(direction === 'column'
      ? boxes.every((box, index) => index === 0 || box.y >= boxes[index - 1].y + boxes[index - 1].height - 1)
      : boxes.every((box, index) => index === 0 || (Math.abs(box.y - boxes[0].y) <= 1 && box.x > boxes[index - 1].x)),
    `Actions follow their visual order at ${width}px`)
    assert(await customerCancelPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `Pending action layout does not overflow at ${width}px`)
  }
  customerCancelPage.once('dialog', dialog => dialog.accept())
  await cancelNotice.getByRole('button', { name: 'CANCEL PURCHASE' }).click()
  const cancelledNotice = customerCancelPage.getByRole('status', { name: 'Purchase cancellation' })
  await cancelledNotice.getByText(/Purchase request cancelled/i).waitFor()
  assert.equal(await cancelledNotice.getByRole('button', { name: 'CANCEL PURCHASE' }).count(), 0,
    'A cancelled request cannot be cancelled again')
  await customerCancelPage.getByRole('button', { name: 'My licenses' }).click()
  await customerCancelPage.getByRole('region', { name: 'Payment request status' }).getByText('CANCELLED', { exact: true }).waitFor()
  await customerCancelPage.getByRole('button', { name: 'Orders & payment history' }).click()
  await customerCancelPage.getByRole('region', { name: 'QR payment request history' }).getByText('CANCELLED', { exact: true }).waitFor()
  assert.equal(await customerCancelPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'cancel-manual-checkout-claim:').length), 1)
  await customerCancelPage.close()

  const switchDurationPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await switchDurationPage.addInitScript(() => {
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-manual-claim', 'yes')
  })
  await switchDurationPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account`)
  const switchNotice = switchDurationPage.getByRole('status', { name: 'Pending payment verification' })
  await switchNotice.getByRole('button', { name: 'SWITCH REVIEWER DURATION' }).click()
  await switchNotice.getByLabel('Deck OIC-NW access duration').selectOption('year')
  switchDurationPage.once('dialog', dialog => dialog.accept())
  await switchNotice.getByRole('button', { name: 'CONTINUE TO CHECKOUT' }).click()
  await switchDurationPage.getByRole('heading', { name: 'QR Payment Checkout' }).waitFor()
  await switchDurationPage.locator('.qr-checkout-image-wrap img').waitFor()
  assert.match(await switchDurationPage.locator('.qr-checkout-total').innerText(), /499\.00/)
  assert.equal(await switchDurationPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'cancel-manual-checkout-claim:').length), 1)
  assert.equal(await switchDurationPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'create-manual-checkout-claim:').length), 1,
    'Switching a cancelled monthly request to yearly automatically records one new pending request')
  await switchDurationPage.close()

  const distinctTrackPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await distinctTrackPage.addInitScript(() => {
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-manual-claim', 'yes')
    localStorage.setItem('hyperion-account-basket-v1', JSON.stringify([{ code: 'oic_nw', term: 'month' }, { code: 'engine_ew', term: 'year' }]))
  })
  await distinctTrackPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  await distinctTrackPage.getByText(/pending purchase.*excluded from this checkout/i).waitFor()
  const selectedTracks = distinctTrackPage.locator('.basket-selected-card')
  assert.equal(await selectedTracks.getByText('Deck OIC-NW').count(), 0)
  assert.equal(await selectedTracks.getByText('Engine OIC-EW').count(), 1)
  await distinctTrackPage.getByRole('button', { name: 'CHECKOUT', exact: true }).click()
  await distinctTrackPage.locator('.qr-checkout-image-wrap img').waitFor()
  assert.match(await distinctTrackPage.locator('.qr-checkout-total').innerText(), /499\.00/)
  await distinctTrackPage.close()

  const customerPendingPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await customerPendingPage.addInitScript(() => {
    localStorage.setItem('fixture-checkout-enabled', 'yes')
    localStorage.setItem('fixture-manual-claim', 'yes')
  })
  await customerPendingPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account`)
  await customerPendingPage.getByRole('status', { name: 'Pending payment verification' }).waitFor()
  const pendingTrackCard = customerPendingPage.getByRole('article', { name: 'Deck OIC-NW reviewer plan' })
  assert.equal(await pendingTrackCard.getByRole('button', { name: 'PENDING VERIFICATION' }).isDisabled(), true,
    'Bond Store blocks duplicate purchase requests for an already pending track')
  await customerPendingPage.getByRole('button', { name: 'My licenses' }).click()
  await customerPendingPage.getByRole('region', { name: 'Payment request status' }).waitFor()
  assert.match(await customerPendingPage.getByRole('region', { name: 'Payment request status' }).innerText(), /Deck OIC-NW.*PENDING VERIFICATION/s)
  const entitlementReadsBeforeApproval = await customerPendingPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'select:entitlements').length)
  await customerPendingPage.evaluate(() => {
    localStorage.setItem('fixture-manual-approved', 'yes')
    localStorage.setItem('fixture-manual-approved-at', new Date().toISOString())
    window.dispatchEvent(new Event('focus'))
  })
  await customerPendingPage.getByRole('region', { name: 'Payment request status' }).getByText('APPROVED', { exact: true }).waitFor()
  await customerPendingPage.waitForFunction(expected => window.accountFixtureCalls.filter(call => call.action === 'select:entitlements').length > expected, entitlementReadsBeforeApproval)
  assert.equal(await customerPendingPage.getByRole('status', { name: 'Pending payment verification' }).count(), 0,
    'The pending notice disappears after admin approval')
  await customerPendingPage.getByRole('button', { name: 'Orders & payment history' }).click()
  await customerPendingPage.getByRole('region', { name: 'QR payment request history' }).getByText('APPROVED', { exact: true }).waitFor()
  assert.match(await customerPendingPage.getByRole('region', { name: 'QR payment request history' }).innerText(), /Deck OIC-NW.*APPROVED/s)
  await customerPendingPage.evaluate(() => window.switchFixtureAccount())
  await customerPendingPage.waitForFunction(() => !document.querySelector('.manual-checkout-request'))
  assert.equal(await customerPendingPage.getByRole('status', { name: 'Pending payment verification' }).count(), 0,
    'Switching accounts does not expose another member\'s pending requests')
  await customerPendingPage.close()

  const adminDisabledQrPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await adminDisabledQrPage.addInitScript(() => localStorage.setItem('fixture-admin', 'yes'))
  await adminDisabledQrPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=qr`)
  await adminDisabledQrPage.locator('.qr-checkout-image-wrap img').waitFor()
  await adminDisabledQrPage.evaluate(() => window.switchFixtureAccount())
  await adminDisabledQrPage.getByRole('heading', { name: 'Checkout temporarily unavailable' }).waitFor()
  assert.equal(await adminDisabledQrPage.locator('.qr-checkout-image-wrap img').count(), 0,
    'Switching to a non-admin account revokes an already open QR preview')
  assert.equal(await adminDisabledQrPage.locator('.qr-checkout-bank').count(), 0,
    'Switching accounts revokes bank transfer details as well')
  await adminDisabledQrPage.close()

  const adminSettingsPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await adminSettingsPage.addInitScript(() => localStorage.setItem('fixture-admin', 'yes'))
  await adminSettingsPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=admin-payments`)
  const checkoutSwitch = adminSettingsPage.getByRole('switch', { name: 'Enable website purchases' })
  await checkoutSwitch.waitFor()
  assert.equal(await checkoutSwitch.getAttribute('aria-checked'), 'false', 'Checkout defaults to disabled')
  await checkoutSwitch.click()
  await adminSettingsPage.getByText('Website purchases enabled', { exact: true }).waitFor()
  assert.equal(await checkoutSwitch.getAttribute('aria-checked'), 'true')
  await adminSettingsPage.reload()
  const refreshedSwitch = adminSettingsPage.getByRole('switch', { name: 'Enable website purchases' })
  await refreshedSwitch.waitFor()
  await adminSettingsPage.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true')
  assert.equal(await refreshedSwitch.getAttribute('aria-checked'), 'true', 'Admin setting persists across reloads')
  await refreshedSwitch.click()
  await adminSettingsPage.getByText('Website purchases disabled', { exact: true }).waitFor()
  assert.equal(await refreshedSwitch.getAttribute('aria-checked'), 'false')
  assert.equal(await adminSettingsPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
    'Admin checkout switch fits a mobile screen')
  await adminSettingsPage.close()

  const adminClaimsPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await adminClaimsPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('fixture-manual-claims', 'yes')
  })
  await adminClaimsPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=admin-payments`)
  const pendingClaimsTab = adminClaimsPage.getByRole('tab', { name: 'PENDING 2' })
  await pendingClaimsTab.waitFor()
  assert.equal(await pendingClaimsTab.getAttribute('aria-selected'), 'true', 'Both pending states share the existing tab')
  assert.equal(await adminClaimsPage.getByRole('tablist', { name: 'Filter payment submissions by status' }).count(), 1)
  assert.equal(await adminClaimsPage.locator('.admin-claim-card').count(), 2, 'Both internal stages appear under Pending verification')
  assert.equal(await adminClaimsPage.locator('.admin-claim-card').filter({ hasText: 'Boss Sample Seafarer' }).count(), 2,
    'Pending Messenger cards show the Google account name for quick approval')
  assert.equal(await adminClaimsPage.getByRole('button', { name: 'Mark proof received' }).count(), 0)
  assert.equal(await adminClaimsPage.getByRole('button', { name: 'Approve & unlock' }).count(), 2,
    'Both pending claims can be approved in a single action')
  const activeClaimsTab = adminClaimsPage.getByRole('tab', { name: 'ACTIVE 2' })
  await activeClaimsTab.click()
  assert.equal(await adminClaimsPage.locator('.admin-claim-card').count(), 0)
  assert.equal(await adminClaimsPage.locator('.payment-main-row').count(), 2,
    'Approved manual claims and preserved PayMongo purchases share the same table')
  assert.equal(await adminClaimsPage.locator('.payment-main-row').filter({ hasText: 'Boss Sample Seafarer' }).count(), 1,
    'The approved manual claim keeps the Google name in the table')
  await adminClaimsPage.getByRole('tab', { name: 'FAILED 1' }).click()
  assert.equal(await adminClaimsPage.locator('.admin-claim-card').count(), 0)
  assert.equal(await adminClaimsPage.locator('.payment-main-row').count(), 1, 'Rejected manual claims use the payment table')
  await adminClaimsPage.getByRole('tab', { name: 'EXPIRED 1' }).click()
  assert.equal(await adminClaimsPage.locator('.admin-claim-card').count(), 0)
  assert.equal(await adminClaimsPage.locator('.payment-main-row').count(), 1, 'Expired manual claims use the payment table')
  await pendingClaimsTab.click()
  await adminClaimsPage.locator('.admin-claim-card').first().getByRole('button',{name:'Approve & unlock'}).click()
  await adminClaimsPage.getByText('Bank credit verified; licenses granted.',{exact:true}).waitFor()
  await adminClaimsPage.getByRole('tab',{name:'PENDING 1'}).waitFor()
  await adminClaimsPage.getByRole('tab',{name:'ACTIVE 3'}).waitFor()
  await adminClaimsPage.getByRole('tab',{name:'ACTIVE 3'}).click()
  assert.equal(await adminClaimsPage.locator('.payment-main-row').count(), 3, 'Newly approved claims move into the shared table')
  await adminClaimsPage.close()

  const nonAdminSettingsPage = await browser.newPage()
  await nonAdminSettingsPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=admin-payments`)
  assert.equal(await nonAdminSettingsPage.getByRole('switch', { name: 'Enable website purchases' }).count(), 0,
    'Non-admin accounts cannot access the website purchase switch')
  await nonAdminSettingsPage.close()
  const adminBasketPage = await browser.newPage()
  await adminBasketPage.addInitScript(() => {
    localStorage.setItem('fixture-admin', 'yes')
    localStorage.setItem('hyperion-account-basket-v1', JSON.stringify([{ code: 'oic_nw', term: 'month' }]))
  })
  await adminBasketPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  await adminBasketPage.getByRole('button', { name: 'CHECKOUT', exact: true }).waitFor()
  assert.equal(await adminBasketPage.getByRole('button', { name: 'CHECKOUT WITH QR PH' }).count(), 0)
  await adminBasketPage.close()

  const adminLifetimePage = await browser.newPage()
  await adminLifetimePage.addInitScript(() => localStorage.setItem('fixture-admin', 'yes'))
  await adminLifetimePage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=lifetime`)
  await adminLifetimePage.getByRole('button', { name: 'CHECKOUT', exact: true }).waitFor()
  await adminLifetimePage.close()
  console.log('PASS: QR checkout server availability, admin preview, public access, bank details and account isolation')

  const page = await browser.newPage({ viewport: { width: 1531, height: 900 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  const basket = [{ code: 'gmdss', term: 'month' }]
  await page.addInitScript(() => localStorage.setItem('hyperion-account-basket-v1', JSON.stringify([{ code: 'oic_nw', term: 'year' }])))
  await page.goto(process.env.HYPERION_RECOVERY_TEST_URL)
  const sidebar = page.locator('.account-sidebar')
  await page.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
  await sidebar.getByRole('heading', { name: 'Synthetic Member', exact: true }).waitFor()
  assert.equal((await sidebar.innerText()).includes('PayMongo'), false, 'Profile copy uses provider-neutral checkout wording')
  assert.equal(await sidebar.getByRole('group', { name: 'Your track categories' }).count(), 1, 'Desktop tag choices are visible by default')
  const categoryChoices = sidebar.getByRole('group', { name: 'Your track categories' }).locator('.account-profile-categories')
  assert.equal(await categoryChoices.evaluate(el => getComputedStyle(el).columnGap), '0px', 'Profile category choices form one compact segmented group')
  assert.equal(await categoryChoices.getByRole('button', { name: 'DECK' }).getAttribute('aria-pressed'), 'true', 'Selected category remains accessible')
  assert.equal(await sidebar.getByLabel('Full name', { exact: true }).inputValue(), 'Synthetic Member')
  assert.equal(await sidebar.getByLabel('Full name', { exact: true }).getAttribute('readonly'), null, 'Profile is editable immediately')
  assert.equal(await sidebar.getByRole('button', { name: 'EDIT PROFILE', exact: true }).count(), 0)
  assert.equal(await sidebar.getByRole('group', { name: 'Your track categories' }).count(), 1, 'Both deck-side tags can be changed in profile edit mode')
  const saveChanges = sidebar.getByRole('button', { name: 'SAVE CHANGES', exact: true })
  const cancelChanges = sidebar.getByRole('button', { name: 'CANCEL', exact: true })
  assert.equal(await sidebar.getByRole('group', { name: 'Account actions' }).count(), 1, 'Secondary account actions are grouped separately from Save')
  for (const name of ['Sign out', 'Delete account']) {
    const action = sidebar.getByRole('group', { name: 'Account actions' }).getByRole('button', { name, exact: true })
    assert.equal(await action.evaluate(el => getComputedStyle(el).borderTopWidth), '0px', `${name} is a low-emphasis action, not an outlined tile`)
    assert((await action.boundingBox())?.height >= 44, `${name} keeps a touch-friendly target`)
  }
  const deleteProfile = sidebar.getByRole('group', { name: 'Account actions' }).getByRole('button', { name: 'Delete account' })
  assert.equal(await deleteProfile.getAttribute('aria-expanded'), 'false', 'Destructive account action starts collapsed')
  await deleteProfile.click()
  assert.equal(await deleteProfile.getAttribute('aria-controls'), 'account-delete-panel', 'Expanded delete control identifies its confirmation panel')
  assert.equal(await sidebar.locator('#account-delete-panel').count(), 1, 'Existing account deletion confirmation is preserved')
  await deleteProfile.click()
  assert.equal(await deleteProfile.getAttribute('aria-expanded'), 'false', 'Delete panel can be closed without deleting anything')
  assert.equal(await saveChanges.count(), 0, 'Save Changes is hidden for a clean profile')
  assert.equal(await cancelChanges.count(), 0, 'Cancel is hidden for a clean profile')
  const profileName = sidebar.getByLabel('Full name', { exact: true })
  const profileCompany = sidebar.getByLabel('Company (optional)', { exact: true })
  const profileSchool = sidebar.getByLabel('School (optional)', { exact: true })
  const profileCategories = sidebar.getByRole('group', { name: 'Your track categories' })
  const engineCategory = profileCategories.getByRole('button', { name: 'ENGINE', exact: true })
  const savedCompany = await profileCompany.inputValue()
  const savedSchool = await profileSchool.inputValue()
  const savedEngine = await engineCategory.getAttribute('aria-pressed')

  await profileCompany.fill('Unsaved Company')
  await saveChanges.waitFor()
  await profileSchool.fill('Unsaved School')
  await profileName.fill('Unsaved Name')
  await engineCategory.click()
  assert.equal(await cancelChanges.evaluate(el => getComputedStyle(el).borderTopWidth), '0px', 'Cancel is a quiet text control rather than a competing box')
  await cancelChanges.click()
  await sidebar.getByRole('status').getByText('Changes discarded.').waitFor()
  assert.equal(await profileName.inputValue(), 'Synthetic Member')
  assert.equal(await profileCompany.inputValue(), savedCompany)
  assert.equal(await profileSchool.inputValue(), savedSchool)
  assert.equal(await engineCategory.getAttribute('aria-pressed'), savedEngine)
  assert.equal(await profileName.getAttribute('readonly'), null, 'Cancel leaves the profile editable')
  assert.equal(await saveChanges.count(), 0)
  assert.equal(await cancelChanges.count(), 0)
  assert.equal((await page.evaluate(() => window.accountFixtureCalls)).filter(call => call.action === 'update-profile').length, 0,
    'Cancel leaves the server profile untouched')

  const gmdssCategory = profileCategories.getByRole('button', { name: 'GMDSS', exact: true })
  await gmdssCategory.click()
  await saveChanges.waitFor()
  await gmdssCategory.click()
  await saveChanges.waitFor({ state: 'detached' })
  assert.equal(await cancelChanges.count(), 0, 'Manually reverting the last edit hides both actions')

  await profileName.fill('Updated Member')
  await saveChanges.click()
  await sidebar.getByRole('status').getByText('Your profile has been saved.').waitFor()
  assert.equal(await saveChanges.count(), 0)
  assert.equal(await cancelChanges.count(), 0)

  await page.setViewportSize({ width: 1920, height: 1080 })
  const desktopActions = await sidebar.getByRole('button', { name: 'Sign out', exact: true }).boundingBox()
  assert(desktopActions && desktopActions.y + desktopActions.height <= 1060,
    'Desktop profile actions fit in a 1920×1080 viewport without scrolling')
  await profileSchool.fill('Another School')
  await cancelChanges.waitFor()
  const saveAction = await saveChanges.boundingBox()
  assert(saveAction && saveAction.height <= 50, 'Desktop save button stays compact and single-line')
  await cancelChanges.click()
  assert.equal(await profileSchool.inputValue(), savedSchool)
  for (const width of [1531, 870, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const profileBox = await sidebar.boundingBox()
    const contentBox = await page.locator('.account-main').boundingBox()
    assert(contentBox)
    if (width > 800) {
      assert(profileBox && profileBox.x + profileBox.width <= contentBox.x, `Desktop checkout profile stays alongside the content at ${width}px`)
    } else {
      assert.equal(profileBox, null, 'Mobile checkout omits the redundant account profile')
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `No overflow at ${width}px`)
    const tabs = page.getByRole('navigation', { name: 'Account and subscriptions' }).getByRole('button')
    assert.equal(await tabs.count(), width > 800 ? 3 : 0, 'Account navigation is condensed away on mobile checkout only')
    if (width > 800) {
      const tabWidths = await tabs.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().width))
      assert(Math.max(...tabWidths) - Math.min(...tabWidths) < 1, `Equal tab widths at ${width}px`)
    }
    assert.equal(await page.getByRole('button', { name: 'Shopping cart', exact: true }).count(), 0, 'Checkout has no floating cart')
    if (width === 390) {
      const action = page.locator('.basket-checkout-action')
      assert.equal(await page.locator('.checkout-pay-button').count(), 0,
        'Public visitors never receive a payment action during the admin-only QR preview')
      if (PWA_PURCHASES_PAUSED) {
        assert.equal(await action.evaluate(el => getComputedStyle(el).position), 'static',
          'Paused checkout does not dock a disabled payment bar over the mobile content')
        assert.equal(await action.getByRole('status').count(), 1,
          'Paused checkout explains why payment is unavailable')
        assert.equal(await page.locator('.basket-checkout-action.is-payable').count(), 0)
      } else {
        assert.equal(await action.evaluate(el => getComputedStyle(el).position), 'fixed',
          'Mobile checkout total and payment action dock above the bottom navigation')
        const checkoutRect = await action.boundingBox()
        assert(checkoutRect && checkoutRect.y >= 0 && Math.abs(checkoutRect.y + checkoutRect.height - (900 - 72)) <= 4,
          `Mobile checkout bar must be anchored 72px above the viewport bottom, not halfway up content: ${JSON.stringify(checkoutRect)}`)
      }
      assert.equal(await page.locator('.route-transition').evaluate(el => getComputedStyle(el).transform), 'none', 'Mobile checkout must not inherit an animated transform containing block that traps fixed payment controls')
      const selectedTracks = await page.locator('.basket-selected-card').boundingBox()
      if (PWA_PURCHASES_PAUSED) {
        const pauseNotice = await page.getByText(PWA_PURCHASE_PAUSE_NOTICE, { exact: true }).first().boundingBox()
        assert(selectedTracks && pauseNotice && selectedTracks.y >= pauseNotice.y + pauseNotice.height - 2 &&
          selectedTracks.y - (pauseNotice.y + pauseNotice.height) < 80,
        'Selected tracks follow the mobile purchase-pause notice without redundant profile or tabs')
      } else {
        assert(selectedTracks && selectedTracks.y < 220, 'Selected tracks appear near the top without redundant profile and tabs')
      }
    }
    await page.screenshot({ path: `account-checkout-${width}.png`, fullPage: true })
  }
  // Existing PayMongo orders remain manageable, but new PayMongo checkout
  // sessions cannot be resumed during the admin-only QR transition.
  const pendingPage = await browser.newPage({ viewport: { width: 390, height: 900 } })
  await pendingPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await pendingPage.addInitScript(() => localStorage.setItem('fixture-pending-orders', 'yes'))
  await pendingPage.goto(process.env.HYPERION_RECOVERY_TEST_URL)
  await pendingPage.getByRole('heading', { name: 'Pending checkouts', exact: true }).waitFor()
  for (const width of [390, 320, 1531]) {
    await pendingPage.setViewportSize({ width, height: 900 })
    const rows = pendingPage.locator('.basket-pending-row')
    assert.equal(await rows.count(), 2, 'Each pending checkout retains its own safe cancellation control')
    const methods = await pendingPage.locator('.basket-payment-methods span').allTextContents()
    assert.deepEqual(methods, [], `Legacy checkout does not advertise payment options at ${width}px`)
    assert(await pendingPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Pending checkout has no horizontal overflow at ${width}px`)
    if (width <= 800) {
      const row = rows.first()
      const details = await row.locator('.basket-pending-detail').boundingBox()
      const actions = await row.locator('.basket-pending-actions').boundingBox()
      const resume = await row.getByText('RESUME UNAVAILABLE', { exact: true }).boundingBox()
      const cancel = await row.getByRole('button', { name: 'CANCEL' }).boundingBox()
      assert(details && actions && resume && cancel)
      assert(actions.y >= details.y + details.height - 2, 'Mobile pending payment actions appear beneath the full track details')
      assert(Math.abs(resume.y - cancel.y) < 12 && resume.width > 90 && cancel.width > 70, 'Resume-unavailable notice and Cancel remain readable')
      assert(actions.x >= 0 && actions.x + actions.width <= width, 'Pending checkout controls fit the mobile viewport')
    }
  }
  await pendingPage.close()
  await page.setViewportSize({ width: 1531, height: 900 })
  await page.getByRole('button', { name: 'Orders & payment history', exact: true }).click()
  await page.getByRole('heading', { name: 'Orders & payment history', exact: true }).waitFor()
  await sidebar.getByRole('heading', { name: 'Updated Member', exact: true }).waitFor()
  await page.setViewportSize({ width: 870, height: 900 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Orders fits beside the profile')
  await page.screenshot({ path: 'account-orders-870.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 900 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Orders fits on mobile')
  await page.screenshot({ path: 'account-orders-390.png', fullPage: true })
  for (const width of [1531, 870, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const cart = page.getByRole('button', { name: 'Shopping cart', exact: true })
    assert.equal(await cart.evaluate(button => getComputedStyle(button).position), 'fixed')
    const cartBox = await cart.boundingBox()
    assert(cartBox.x + cartBox.width <= width && cartBox.x > width - 100, 'Cart stays near the right viewport edge')
    assert(cartBox.y + cartBox.height <= 900 - (width < 900 ? 80 : 16), 'Cart clears mobile navigation and viewport edges')
    await page.evaluate(() => window.scrollTo(0, 200))
    assert(Math.abs((await cart.boundingBox()).y - cartBox.y) < 1, 'Cart stays fixed while account content scrolls')
    await page.evaluate(() => window.scrollTo(0, 0))
    assert.equal(await cart.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(255, 255, 255)', 'Cart circle is white')
    await cart.hover()
    assert.equal(await cart.evaluate(button => getComputedStyle(button).transform), 'none', 'Circle stays still on hover')
    const icon = cart.locator('span')
    const animation = await icon.evaluate(element => getComputedStyle(element).animationName)
    assert.notEqual(animation, 'none', 'Cart icon has an attention animation')
    const timing = await icon.evaluate(element => {
      const style = getComputedStyle(element)
      return { duration: parseFloat(style.animationDuration), delay: parseFloat(style.animationDelay), iterations: style.animationIterationCount }
    })
    assert.equal(timing.iterations, 'infinite', 'Cart icon repeats its attention animation')
    const frames = await icon.evaluate(element => {
      const animation = element.getAnimations()[0]
      animation.pause()
      const { duration, delay } = animation.effect.getTiming()
      const transforms = []
      for (const progress of [0.03, 0.5, 1.03, 1.5]) {
        animation.currentTime = delay + Number(duration) * progress
        transforms.push(getComputedStyle(element).transform)
      }
      return transforms
    })
    assert.notEqual(frames[0], frames[1], 'The cart wiggles, then pauses')
    assert.equal(frames[0], frames[2], 'The next cycle repeats the wiggle')
    assert.equal(frames[1], frames[3], 'Each cycle includes a stationary pause')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await icon.evaluate(element => getComputedStyle(element).animationName), 'none', 'Reduced motion disables the icon shake')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.mouse.move(0, 0)
  }
  await page.getByRole('button', { name: 'Shopping cart', exact: true }).click()
  await page.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hyperion-account-basket-v1'))), basket, 'Navigation preserves the saved cart')
  const calls = await page.evaluate(() => window.accountFixtureCalls)
  assert.equal(calls.filter(call => call.action === 'table:google_play_entitlements').length, 0, 'Profile layout must not load store entitlements')
  assert.equal(calls.filter(call => call.action === 'verify-checkout:').length, 0, 'Profile layout must not duplicate payment verification')
  assert.deepEqual(calls.find(call => call.action === 'update-profile').data, { full_name: 'Updated Member', company: 'Fixture Company', school: 'Fixture School', track_category: 'DECK' })
  // Checkout intentionally hides account tabs on phones; restore desktop
  // before using the desktop tab navigation to return to the store.
  await page.setViewportSize({ width: 1531, height: 900 })
  await page.getByRole('button', { name: 'Bond Store', exact: true }).click()
  await page.getByRole('heading', { name: 'Available reviewer tracks', exact: true }).waitFor()
  for (const [width, height, expectedColumns] of [[1650, 900, 5], [1531, 900, 5], [1366, 768, 5], [1280, 768, 5], [1024, 900, 3], [870, 900, 2], [390, 900, 1]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => window.scrollTo(0, 0))
    const boxes = await page.locator('.account-product-card').evaluateAll(cards => cards.map(card => {
      const rect = card.getBoundingClientRect()
      const button = card.querySelector('button.btn-primary')?.getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom, buyButtonBottom: button?.bottom }
    }))
    await assertSquareCorners(page)
    assert.equal(boxes.length, 5, 'All five track cards render')
    const storeStyles = await page.locator('.account-product-card').first().evaluate(el => ({ radius: getComputedStyle(el).borderRadius, actionBg: getComputedStyle(el.querySelector('button.btn-primary')).backgroundColor }))
    assert.equal(storeStyles.radius, '0px', 'Store cards share square corners with the purchase popup')
    assert.equal(storeStyles.actionBg, 'rgb(20, 125, 67)', 'Store and popup use the same purchase action color')

    assert.equal(boxes.filter(box => Math.abs(box.y - boxes[0].y) < 2).length, expectedColumns, `Responsive store has ${expectedColumns} columns at ${width}px`)
    assert(boxes.every(box => box.width >= 140 && box.x >= 0 && box.x + box.width <= width + 1), `Store cards have usable widths and no horizontal overflow at ${width}px`)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Bond Store has no horizontal scroll at ${width}px`)
    if (width >= 1280) {
      assert(boxes.every(box => box.bottom < height - 12), `All five default desktop track cards fit above the fold at ${width}x${height}`)
      assert(boxes.every(box => box.buyButtonBottom && box.buyButtonBottom < height - 12), 'All desktop buy buttons remain visible without scrolling')
    }
    if (width === 1366 || width === 390) await page.screenshot({ path: `account-store-${width}.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 1531, height: 900 })
  await page.evaluate(() => window.scrollTo(0, 0))
  const tabsAndProfile = await page.evaluate(() => ({
    profileY: document.querySelector('.account-sidebar').getBoundingClientRect().top,
    tabsY: document.querySelector('.account-section-tabs').getBoundingClientRect().top,
    rowY: document.querySelector('.account-layout').getBoundingClientRect().top,
    shellWidth: document.querySelector('.account-page').getBoundingClientRect().width
  }))
  // In this standalone test fixture there is no top navigation, so the profile's sticky top:80px can lift it above the row.
  assert(Math.abs(tabsAndProfile.tabsY - tabsAndProfile.rowY) < 2, 'Store tabs begin at the top of the account row')
  assert(Math.abs(tabsAndProfile.profileY - Math.max(tabsAndProfile.rowY, 80)) < 2, 'Profile card aligns with the row or its sticky safe offset')
  assert(tabsAndProfile.shellWidth > 1450, 'Desktop account shell has enough width for readable track cards')
  const cards = page.locator('.account-product-card')
  assert.equal(await cards.count(), 5)
  assert.equal(await cards.first().locator('.store-benefits-list li').count(), 11, 'Each card retains all eleven premium features')
  assert.equal(await cards.locator('.store-benefits-list li').count(), 55, 'All five store cards show eleven features')
  for (const track of ['Deck OIC-NW', 'Engine OIC-EW', 'GMDSS GOC', 'Deck Management', 'Engine Management']) {
    assert.equal(await cards.getByText(`Full ${track} question bank`).count(), 1,
      `${track} uses relevant question-bank benefit text`)
    assert.equal(await cards.getByText(`Use your ${track} license on Hyperion web and Android`).count(), 1,
      `${track} advertises the matching cross-platform license`)
  }
  assert.equal(await cards.last().locator('.store-benefits-list li').count(), 11)
  assert.equal(await cards.first().locator('.product-art .store-banner-symbol').count(), 3, 'Operational cards use original anchor, track, and level symbols')
  assert.equal(await cards.nth(1).locator('.product-art .store-banner-symbol').count(), 2, 'GMDSS card uses original anchor and radio symbol')
  const asset = await page.request.get(new URL('/store-art/hyperion-banner-sprite.png', page.url()).href)
  assert.equal(asset.status(), 200, 'Supplied Hyperion banner artwork is served as a local asset')
  assert((await asset.body()).length > 1000, 'Cropped transparent symbol sprite is present')
  const oicCard = cards.first()
  const readCard = async card => card.evaluate(el => {
    const r = el.getBoundingClientRect()
    const list = el.querySelector('.store-benefits-list').getBoundingClientRect()
    const cta = el.querySelector('button.btn-primary').getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, width: r.width, listHeight: list.height, ctaBottom: cta.bottom, scroll: document.documentElement.scrollHeight, matrix: getComputedStyle(el).transform }
  })
  const reveal = oicCard.getByRole('button', { name: 'See all 11 premium features' })
  const collapse = oicCard.getByRole('button', { name: 'Show fewer features ↑' })
  const gmdssCard = cards.nth(1)
  await page.mouse.move(0, 0)
  const baseCard = await readCard(oicCard)
  const gmdssBefore = await readCard(gmdssCard)
  await oicCard.hover()
  await page.waitForTimeout(120)
  const hover = await readCard(oicCard)
  assert.equal(hover.matrix, 'none', 'Bond Store does not animate, lift or scale on mouse hover')
  assert(Math.abs(hover.width - baseCard.width) < 1 && Math.abs(hover.top - baseCard.top) < 1,
    'Hover preserves the card footprint and position')
  assert(hover.listHeight <= baseCard.listHeight + 2, 'Hover does not reveal premium features')
  assert.equal(await page.locator('.account-product-slot.is-hovered,[data-store-lift]').count(), 0,
    'Hover does not create animated popups or settling layers')
  assert.equal(await reveal.getAttribute('aria-expanded'), 'false', 'Features remain collapsed until clicked')

  for (let index = 0; index < 3; index++) {
    await gmdssCard.hover()
    await oicCard.hover()
  }
  const gmdssAfter = await readCard(gmdssCard)
  const switched = await readCard(oicCard)
  assert(Math.abs(gmdssAfter.width - gmdssBefore.width) < 1,
    'Repeated movement between cards cannot enlarge neighboring plans')
  assert(Math.abs(switched.width - baseCard.width) < 1 && switched.matrix === 'none',
    'Repeated hovering never transforms or freezes a card')
  assert.equal(await oicCard.locator('..').evaluate(el => el.style.height), '',
    'No hover handler freezes the grid slot height')

  await reveal.click()
  await page.waitForTimeout(340)
  const opened = await readCard(oicCard)
  assert.equal(await collapse.getAttribute('aria-expanded'), 'true', 'See all explicitly expands benefits')
  assert(opened.listHeight > baseCard.listHeight + 50, 'Click reveals the full feature list')
  assert.equal(await oicCard.locator('.store-benefits-list li').count(), 11)
  assert.equal(await oicCard.getByRole('button', { name: /BUY NOW|EXTEND LICENSE/ }).isVisible(), true,
    'Buy Now remains part of the visible card after feature expansion')
  assert.equal(opened.matrix, 'none', 'Expanding benefits does not trigger card scaling')
  await page.mouse.move(0, 0)
  assert.equal(await collapse.getAttribute('aria-expanded'), 'true',
    'Moving the mouse out does not unexpectedly collapse a user-opened list')
  await collapse.click()
  await page.waitForTimeout(340)
  assert.equal(await reveal.getAttribute('aria-expanded'), 'false', 'Show fewer collapses benefits')
  for (let repeat = 0; repeat < 3; repeat++) {
    await reveal.click()
    await collapse.waitFor()
    await collapse.click()
    await reveal.waitFor()
    assert.equal(await oicCard.locator('..').evaluate(el => el.dataset.storeLift ?? ''), '',
      'Repeated toggles never create hover animation state')
  }

  // Earlier toggle repetitions can leave the collapse transition mid-flight.
  // Wait for the baseline to settle before measuring expansion at each width.
  await page.waitForFunction(() => {
    const card = document.querySelector('.account-product-card')
    const list = card?.querySelector('.store-benefits-list')
    const collapsedLimit = 3.55 * parseFloat(getComputedStyle(document.documentElement).fontSize)
    return Boolean(card && list && !card.classList.contains('perks-expanded') &&
      list.getBoundingClientRect().height <= collapsedLimit + 2)
  })
  for (const [width, height] of [[1366, 768], [1280, 768], [1531, 900]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => window.scrollTo(0, 0))
    const compact = await readCard(oicCard)
    await oicCard.hover()
    const hoverOnly = await readCard(oicCard)
    assert(Math.abs(hoverOnly.width - compact.width) < 1 && hoverOnly.matrix === 'none',
      `Hover does not enlarge or animate at ${width}×${height}`)
    await reveal.click()
    await page.waitForFunction(previousHeight => {
      const list = document.querySelector('.account-product-card .store-benefits-list')
      return Boolean(list && list.getBoundingClientRect().height > previousHeight + 5)
    }, compact.listHeight)
    const expanded = await readCard(oicCard)
    assert(expanded.listHeight > compact.listHeight + 5,
      `Explicit See all opens benefits at ${width}×${height} (before=${compact.listHeight}, after=${expanded.listHeight})`)
    assert.equal(await oicCard.getByRole('button', { name: /BUY NOW|EXTEND LICENSE/ }).isVisible(), true,
      `Buy Now remains accessible at ${width}×${height}`)
    await collapse.click()
    await page.waitForTimeout(340)
    assert.equal(await reveal.getAttribute('aria-expanded'), 'false',
      `Show fewer works at ${width}×${height}`)
  }
  // Mobile uses normal document flow, but the tap must open and close reliably.
  await page.setViewportSize({ width: 390, height: 900 })
  await page.mouse.move(0, 0)
  await page.evaluate(() => window.scrollTo(0, 0))
  await reveal.click()
  await page.waitForTimeout(350)
  assert.equal(await collapse.getAttribute('aria-expanded'), 'true', 'Mobile tap expands the feature list')
  assert.equal(await oicCard.locator('.store-benefits-list li').count(), 11, 'All eleven features remain present on mobile')
  await collapse.click()
  await page.waitForTimeout(350)
  assert.equal(await reveal.getAttribute('aria-expanded'), 'false', 'Mobile tap collapses the feature list')
  await page.setViewportSize({ width: 1531, height: 900 })
  await page.mouse.move(0, 0)
  await oicCard.getByRole('button', { name: 'Deck OIC-NW Weekly ₱29' }).click()
  assert.equal(await oicCard.getByRole('button', { name: 'Deck OIC-NW Weekly ₱29' }).getAttribute('aria-pressed'), 'true', 'Weekly selection remains functional')
  assert((await oicCard.locator('.product-price').innerText()).includes('₱29'), 'Changing duration updates the track price')
  assert.equal(await oicCard.locator('.store-benefits-list li').first().innerText(), '1 week unlimited access',
    'Selecting Weekly updates the first premium feature')
  await oicCard.getByRole('button', { name: 'Deck OIC-NW Lifetime ₱999 one-time payment' }).click()
  assert.equal(await oicCard.locator('.store-benefits-list li').first().innerText(), 'No expiration',
    'Selecting Lifetime changes the premium feature without dropping shared benefits')
  await oicCard.getByRole('button', { name: 'Deck OIC-NW Weekly ₱29' }).click()
  await page.getByRole('button', { name: 'Shopping cart', exact: true }).waitFor()
  await page.getByRole('button', { name: 'My licenses', exact: true }).click()
  await page.getByRole('heading', { name: 'Active licenses', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Shopping cart', exact: true }).click()
  await page.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hyperion-account-basket-v1'))), basket, 'Floating cart navigation preserves saved selections across all account tabs')
  // Navigate away from Checkout while its account tabs are visible on desktop,
  // then exercise the normal account tabs on successively smaller screens.
  for (const width of [1531, 870, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const tab of ['Bond Store', 'My licenses', 'Orders & payment history']) {
      await page.getByRole('button', { name: tab, exact: true }).click()
      await sidebar.getByRole('heading', { name: 'Updated Member', exact: true }).waitFor()
      const topGap = await page.locator('.account-page').evaluate(element =>
        element.querySelector('.account-layout').getBoundingClientRect().top - element.getBoundingClientRect().top)
      assert(topGap >= 0 && topGap <= 16, `${tab} has only a compact top inset at ${width}px, got ${topGap}px`)
    }
  }
  await page.setViewportSize({ width: 870, height: 900 })
  await page.evaluate(() => localStorage.setItem('fixture-hold-payment', 'yes'))
  await page.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=payment`)
  await page.getByRole('dialog', { name: 'Verifying your payment…' }).waitFor()
  assert.equal(await page.locator('.account-cart-fab').count(), 0, 'Checkout has no floating cart during payment verification')
  assert.equal(await page.getByRole('button', { name: 'Shopping cart', exact: true }).count(), 0, 'Modal removes cart from keyboard and accessibility navigation')
  assert.equal(await page.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'verify-checkout:').length), 1, 'Checkout owns exactly one held payment verification')
  await page.evaluate(() => localStorage.removeItem('fixture-hold-payment'))
  await page.goto(process.env.HYPERION_RECOVERY_TEST_URL)
  await page.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Shopping cart', exact: true }).count(), 0)
  await page.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  await page.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Shopping cart', exact: true }).count(), 0, 'Basket alias also hides the floating cart')
  await page.setViewportSize({ width: 390, height: 900 })
  assert.equal(await page.locator('.checkout-pay-button').count(), 0,
    'Non-admin users cannot reach the QR payment action by a direct basket link')
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByText('Your checkout is empty', { exact: true }).waitFor()
  const callsBefore = await page.evaluate(() => window.accountFixtureCalls.length)
  assert.equal(await page.locator('.checkout-pay-button').count(), 0, 'Empty public checkout offers no payment action')
  assert.equal(await page.evaluate(() => window.accountFixtureCalls.length), callsBefore, 'Empty checkout starts no payment request')
  await page.screenshot({ path: 'account-empty-checkout-390.png', fullPage: true })
  await page.goto(process.env.HYPERION_RECOVERY_TEST_URL)
  assert.equal(await page.locator('.checkout-pay-button').count(), 0,
    'Selecting a track does not bypass admin-only QR checkout')
  await page.waitForFunction(() => !document.querySelector('.hyperion-top-loader.is-visible'))
  await page.evaluate(() => {
    window.finishFirstLoading = window.beginFixtureLoading('Loading preview')
    window.finishSecondLoading = window.beginFixtureLoading('Loading more content')
  })
  await page.getByRole('status', { name: 'Loading more content', exact: true }).waitFor()
  const loader = page.locator('.hyperion-top-loader.is-visible')
  const cube = loader.locator('.hyperion-top-loader__cube')
  await cube.waitFor()
  assert.equal(await cube.evaluate(element => getComputedStyle(element).transformStyle), 'preserve-3d', 'Logo has real 3D faces')
  const poses = await cube.evaluate(element => {
    const animation = element.getAnimations()[0]
    animation.pause()
    const duration = Number(animation.effect.getTiming().duration)
    return [0, .25, .5].map(progress => {
      animation.currentTime = duration * progress
      return getComputedStyle(element).transform
    })
  })
  assert.equal(new Set(poses).size, 3, 'Logo turns through distinct 3D poses')
  assert.equal(await loader.evaluate(element => getComputedStyle(element).pointerEvents), 'none', 'Loader leaves the page interactive')
  await page.waitForFunction(() => [...document.querySelectorAll('.hyperion-top-loader img')].every(image => image.complete && image.naturalWidth > 0))
  assert.equal(await loader.locator('img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0 && new URL(image.src).pathname === '/logo.png')), true, 'All logo faces load the existing local asset')
  await page.screenshot({ path: 'account-3d-loader-390.png', fullPage: true })
  await page.evaluate(() => window.finishSecondLoading())
  await page.getByRole('status', { name: 'Loading preview', exact: true }).waitFor()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await cube.evaluate(element => getComputedStyle(element).animationName), 'none', 'Reduced motion stops cube rotation')
  assert.equal(await loader.locator('.hyperion-top-loader__shadow').evaluate(element => getComputedStyle(element).animationName), 'none', 'Reduced motion stops the shadow')
  await page.evaluate(() => window.finishFirstLoading())
  await page.waitForFunction(() => !document.querySelector('.hyperion-top-loader'))
  const activeOnly = page.getByRole('button', { name: /Active licenses only/ })
  const toolbarGeometry = () => page.evaluate(() => {
    const origin = document.querySelector('.admin-users-toolbar').getBoundingClientRect()
    const controls = [...document.querySelectorAll('.admin-license-filters select, .admin-license-filters > button')].map(control => {
      const box = control.getBoundingClientRect()
      return { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height }
    })
    return { controls, listTop: document.querySelector('.admin-user-grid').getBoundingClientRect().y - origin.y }
  })
  for (const width of [1536, 1140, 1024, 900, 760, 390]) {
    await page.setViewportSize({ width, height: 900 })
    // Load each viewport independently so this checks filtering, not a resize transition.
    await page.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=admin`)
    await page.getByRole('heading', { name: 'Registered users (2)', exact: true }).waitFor()
    const before = await toolbarGeometry()
    assert.equal(before.controls.length, 4, 'All four admin filter controls are measured')
    await activeOnly.click()
    assert.equal(await activeOnly.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('.admin-user-card').count(), 1, 'Filter shows only the licensed synthetic user')
    const after = await toolbarGeometry()
    for (let i = 0; i < before.controls.length; i++) {
      for (const axis of ['x', 'y', 'width', 'height']) {
        assert(Math.abs(after.controls[i][axis] - before.controls[i][axis]) < .5, `Filter control ${i} keeps its ${axis} at ${width}px: ${JSON.stringify({ before, after })}`)
      }
    }
    assert(Math.abs(after.listTop - before.listTop) < .5, `Filter keeps list aligned at ${width}px`)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Admin filters fit at ${width}px`)
    if ([1536,390].includes(width)) await page.screenshot({ path: `account-admin-active-${width}.png`, fullPage: true })
    await activeOnly.click()
    assert.equal(await page.locator('.admin-user-card').count(), 2, 'Clearing the filter restores both synthetic users')
  }
  // Legacy purchases remain verifiable by request without automatic provider polling.
  const legacyPage = await browser.newPage()
  await legacyPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await legacyPage.addInitScript(() => localStorage.setItem('fixture-pending-orders', 'yes'))
  await legacyPage.clock.install()
  const verifications = () => legacyPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'verify-checkout:').map(call => call.data.orderId))
  for (const section of ['orders', 'basket', 'account']) {
    await legacyPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=${section}`)
    await legacyPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'select:orders'))
    const reads = await legacyPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'select:orders').length)
    await legacyPage.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')) })
    await legacyPage.clock.runFor(60_000)
    assert.deepEqual(await verifications(), [], `${section} makes no automatic PayMongo verification calls`)
    if (section === 'basket') {
      assert.equal(await legacyPage.evaluate(() => window.accountFixtureCalls.some(call =>
        call.action === 'select:orders' && call.data.filters.some(filter => filter.key === 'status' && filter.value === 'pending'))),
      true, 'The normal basket requests pending orders only')
      assert.equal(await legacyPage.evaluate(() => window.accountFixtureCalls.filter(call => call.action === 'select:orders').length),
        reads, 'The retired checkout timer does not reload the basket')
    }
  }
  await legacyPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=orders`)
  await legacyPage.getByRole('button', { name: 'Refresh status', exact: true }).click()
  await legacyPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'verify-checkout:' && call.data.orderId === 'old-checkout'))
  assert.deepEqual((await verifications()).sort(), ['old-checkout', 'recent-checkout'], 'Manual refresh verifies both older and recent payments')
  await legacyPage.close()
  const overflowPage = await browser.newPage()
  await overflowPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await overflowPage.addInitScript(() => localStorage.setItem('fixture-basket-pending-overflow', 'yes'))
  await overflowPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  await overflowPage.getByRole('heading', { name: 'Pending checkouts', exact: true }).waitFor()
  assert.equal(await overflowPage.locator('.basket-pending-row').count(), 100, 'Checkout initially shows its bounded pending-order list')
  await overflowPage.getByRole('button', { name: 'Refresh payment status' }).click()
  await overflowPage.waitForFunction(() => window.accountFixtureCalls.some(call =>
    call.action === 'verify-checkout:' && call.data.orderId === '00000000-0000-4000-8000-000000001100'), null, { timeout: 5000 })
  await overflowPage.close()
  const returnOverflowPage = await browser.newPage()
  await returnOverflowPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await returnOverflowPage.addInitScript(() => localStorage.setItem('fixture-basket-return-overflow', 'yes'))
  await returnOverflowPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=payment`)
  await returnOverflowPage.getByRole('button', { name: 'Close purchase confirmation' }).click()
  assert.equal(await returnOverflowPage.locator('.basket-pending-row').count(), 0, 'Older pending checkout falls outside the 100 completed orders loaded on return')
  await returnOverflowPage.getByRole('button', { name: 'Refresh payment status' }).click()
  await returnOverflowPage.waitForFunction(() => window.accountFixtureCalls.some(call =>
    call.action === 'verify-checkout:' && call.data.orderId === '00000000-0000-4000-8000-000000001100'), null, { timeout: 5000 })
  await returnOverflowPage.getByRole('button', { name: 'CANCEL', exact: true }).waitFor()
  assert.equal(await returnOverflowPage.locator('.basket-pending-row').count(), 1, 'On-demand refresh restores safe cancellation for the hidden checkout')
  await returnOverflowPage.close()
  const switchedCheckoutPage = await browser.newPage()
  await switchedCheckoutPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await switchedCheckoutPage.addInitScript(() => {
    localStorage.setItem('fixture-pending-orders', 'yes')
    localStorage.setItem('fixture-hold-checkout-orders', 'yes')
  })
  await switchedCheckoutPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  await switchedCheckoutPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'select:orders'))
  await switchedCheckoutPage.evaluate(() => window.switchFixtureAccount())
  await switchedCheckoutPage.waitForFunction(() => window.accountFixtureCalls.filter(call => call.action === 'select:orders').length >= 2)
  await switchedCheckoutPage.evaluate(() => window.releaseFixtureCheckoutOrders())
  await switchedCheckoutPage.waitForTimeout(100)
  assert.equal(await switchedCheckoutPage.locator('.basket-pending-row').count(), 0, 'Late checkout reads never expose the previous account’s pending orders')
  await switchedCheckoutPage.close()
  const cancelledAfterSwitchPage = await browser.newPage()
  await cancelledAfterSwitchPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await cancelledAfterSwitchPage.addInitScript(() => {
    localStorage.setItem('fixture-pending-orders', 'yes')
    localStorage.setItem('fixture-hold-checkout-cancel', 'yes')
  })
  await cancelledAfterSwitchPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=basket`)
  await cancelledAfterSwitchPage.getByRole('button', { name: 'CANCEL', exact: true }).first().click()
  await cancelledAfterSwitchPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'cancel-checkout:'))
  await cancelledAfterSwitchPage.evaluate(() => window.switchFixtureAccount())
  await cancelledAfterSwitchPage.evaluate(() => window.releaseFixtureCheckoutCancellation())
  await cancelledAfterSwitchPage.waitForTimeout(100)
  assert.equal(await cancelledAfterSwitchPage.evaluate(() => localStorage.getItem('hyperion-account-basket-v1')), null,
    'A delayed cancellation never inserts the previous account’s items into the new account’s basket')
  await cancelledAfterSwitchPage.close()
  const historyPage = await browser.newPage()
  await historyPage.route('**/*', route => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await historyPage.addInitScript(() => {
    localStorage.setItem('fixture-large-history', 'yes')
    localStorage.setItem('fixture-history-epoch', String(Date.now()))
  })
  await historyPage.clock.install()
  await historyPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=orders`)
  await historyPage.waitForFunction(() => document.querySelectorAll('.orders-entry').length === 25)
  const pageQuery = await historyPage.evaluate(() => window.accountFixtureCalls.find(call => call.action === 'select:orders' && !call.data.filters.some(filter => filter.key === 'status')).data)
  assert.equal(pageQuery.limit, 26, 'Initial history requests one small page plus lookahead')
  assert.equal(await historyPage.evaluate(() => window.accountFixtureCalls.some(call => call.action === 'select:orders' && call.data.filters.some(filter => filter.key === 'status'))), false, 'Browsing history does not fetch off-page legacy checkouts')
  await historyPage.evaluate(() => localStorage.setItem('fixture-fail-older-orders', 'yes'))
  await historyPage.getByRole('button', { name: 'Load older orders', exact: true }).click()
  await historyPage.getByText('Unable to load your orders and payment history. Please try again.', { exact: true }).waitFor()
  assert.equal(await historyPage.locator('.orders-entry').count(), 25, 'Page failure keeps existing history visible')
  await historyPage.evaluate(() => localStorage.removeItem('fixture-fail-older-orders'))
  await historyPage.getByRole('button', { name: 'Load older orders', exact: true }).click()
  await historyPage.waitForFunction(() => document.querySelectorAll('.orders-entry').length === 50)
  await historyPage.getByRole('button', { name: 'Load older orders', exact: true }).click()
  await historyPage.waitForFunction(() => document.querySelectorAll('.orders-entry').length === 65)
  assert.equal(await historyPage.getByRole('button', { name: 'Load older orders', exact: true }).count(), 0, 'End of history has no extra-page control')
  const references = await historyPage.locator('.orders-entry').evaluateAll(entries => entries.map(entry => entry.textContent.match(/history-reference-\d+/)[0]))
  assert.equal(new Set(references).size, 65, 'Every historical order remains accessible exactly once')
  await historyPage.evaluate(() => localStorage.setItem('fixture-history-paid', 'yes'))
  await historyPage.getByRole('button', { name: 'Refresh status', exact: true }).click()
  await historyPage.getByText('Payment confirmed. Activated: Deck OIC-NW.', { exact: true }).waitFor()
  const pendingQuery = await historyPage.evaluate(() => window.accountFixtureCalls.find(call => call.action === 'select:orders' && call.data.filters.some(filter => filter.key === 'status')).data)
  assert.equal(pendingQuery.columns, 'id,checkout_batch_id,status,payment_method,created_at', 'Requested reconciliation fetches only the necessary fields')
  await historyPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'verify-checkout:' && call.data.orderId === '00000000-0000-4000-8000-000000000959'))
  assert.equal(await historyPage.locator('.orders-entry').count(), 65, 'Verifying payments retains loaded purchase history')
  await historyPage.evaluate(() => localStorage.setItem('fixture-hold-entitlements', 'yes'))
  await historyPage.getByRole('button', { name: 'Refresh status', exact: true }).click()
  await historyPage.waitForFunction(() => window.accountFixtureCalls.some(call => call.action === 'fixture-entitlements-held')).catch(async error => {
    const diagnostic = await historyPage.evaluate(() => ({
      recentCalls: window.accountFixtureCalls.slice(-35),
      pageText: document.body.innerText.slice(-1800)
    }))
    console.error('Account sync regression diagnostic:', JSON.stringify(diagnostic))
    throw error
  })
  await historyPage.evaluate(() => window.switchFixtureAccount())
  await historyPage.getByText('No orders yet', { exact: true }).waitFor()
  await historyPage.evaluate(() => window.releaseFixtureEntitlements())
  await historyPage.waitForTimeout(100)
  assert.equal(await historyPage.getByText('The former payment provider has not confirmed all pending checkouts as paid yet. No additional license was granted.', { exact: true }).count(), 0, 'Previous account payment results cannot appear after an account switch')
  assert.equal(await historyPage.locator('.orders-entry').count(), 0, 'Previous account history stays hidden after a delayed refresh completes')
  assert.equal(await historyPage.locator('.orders-history-page > [role="status"]').count(), 0, 'No delayed payment banner is published to the next account')
  await historyPage.close()
  await page.addInitScript(() => localStorage.setItem('fixture-admin', 'yes'))
  await page.route('**/api/question-bank/admin', route => {
    assert.equal(route.request().postDataJSON().action, 'inventory', 'Navigation only reads the synthetic inventory')
    return route.fulfill({ json: { configured: true, assets: [] } })
  })
  for (const width of [320, 390, 570, 760, 1024, 1536]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=admin`)
    const navigation = page.getByRole('navigation', { name: 'Administration', exact: true })
    let previousHeight = null
    for (const [label, heading] of [['USER LICENSES', 'User License Management'], ['PAYMENT SUBMISSIONS', 'Payment Submissions'], ['QUESTION BANK', 'Question Bank Update'], ['USER LICENSES', 'User License Management']]) {
      await navigation.getByRole('link', { name: label, exact: true }).click()
      await page.getByRole('heading', { name: heading, exact: true }).waitFor()
      assert.equal(await navigation.getByRole('link', { name: label, exact: true }).getAttribute('aria-current'), 'page')
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
      const boxes = await navigation.getByRole('link').evaluateAll(links => links.map(link => {
        const box = link.getBoundingClientRect()
        return { y: box.y, width: box.width, height: box.height, fits: link.scrollWidth <= link.clientWidth + 1 && link.scrollHeight <= link.clientHeight + 1 }
      }))
      assert.equal(boxes.length, 5, 'All five admin sections appear in navigation')
      const columns = width <= 760 ? 2 : 5
      for (const [index, box] of boxes.entries()) {
        const firstInRow = boxes[Math.floor(index / columns) * columns]
        assert(Math.abs(box.y - firstInRow.y) < .5, `Admin sections align within each row at ${width}px`)
        if (index >= columns) assert(box.y >= boxes[0].y + boxes[0].height, `Wrapped admin sections move to a later row at ${width}px`)
        if (width <= 760 && index === boxes.length - 1) {
          assert(box.width > boxes[0].width, 'The last mobile admin section fills its own row')
        } else {
          assert(Math.abs(box.width - boxes[0].width) < .5, 'Admin section buttons share equal column widths')
        }
        assert(Math.abs(box.height - boxes[0].height) < .5, 'Admin section buttons share equal heights')
        assert(box.height >= 44 && box.fits, 'Admin section labels fit inside accessible touch targets')
      }
      if (previousHeight !== null) assert(Math.abs(previousHeight - boxes[0].height) < .5, `Changing admin sections preserves navigation height at ${width}px ${label}: ${previousHeight} vs ${boxes[0].height}`)
      previousHeight = boxes[0].height
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Admin navigation fits at ${width}px`)
      await assertSquareCorners(navigation)
      if (width === 390) await navigation.screenshot({ path: `admin-nav-${label.split(' ')[0].toLowerCase()}-390.png` })
    }
  }
  // Mobile PWA regression: auth hydration may finish after a newer sign-in
  // event; an older null getSession() must never make a signed-in account a guest.
  const mobileAccountPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await mobileAccountPage.route('**/*', route =>
    ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await mobileAccountPage.addInitScript(() => localStorage.setItem('fixture-hold-account-session', 'yes'))
  await mobileAccountPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account-root`)
  await mobileAccountPage.getByText('Checking your saved session').waitFor()
  assert.equal(await mobileAccountPage.getByText('Guest visitor').count(), 0, 'Slow session hydration must not show a false guest')
  await mobileAccountPage.evaluate(() => window.emitFixtureAuth('SIGNED_IN'))
  await mobileAccountPage.getByRole('heading', { name: 'Synthetic Member', exact: true }).waitFor()
  await mobileAccountPage.evaluate(() => window.releaseFixtureHeldNullSession())
  await mobileAccountPage.waitForTimeout(80)
  assert.equal(await mobileAccountPage.getByText('Guest visitor').count(), 0, 'Stale null auth results cannot overwrite newer SIGNED_IN')
  assert.equal(await mobileAccountPage.getByRole('heading', { name: 'Synthetic Member', exact: true }).count(), 1)
  const hydratedProfileToggle = mobileAccountPage.getByRole('button', { name: 'Show profile' })
  assert.equal(await hydratedProfileToggle.getAttribute('aria-expanded'), 'false', 'Restored mobile sessions also start with profile details hidden')
  await hydratedProfileToggle.click()
  for (const button of await mobileAccountPage.locator('.account-profile-categories button').all()) {
    const box = await button.boundingBox()
    assert(box && box.height >= 44 && box.width >= 70, 'Mobile category segments remain readable and easy to tap')
  }
  assert.equal(await mobileAccountPage.getByRole('group', { name: 'Account actions' }).getByRole('button').count(), 2, 'Both secondary account actions remain available on mobile')
  assert(await mobileAccountPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Profile actions do not cause horizontal scrolling on a 390px phone')

  // A verified local track lease remains visible without implying that an
  // unavailable Google session is authenticated. Checkout stays auth-gated.
  await mobileAccountPage.evaluate(() => {
    localStorage.removeItem('fixture-hold-account-session')
    localStorage.setItem('fixture-guest', 'yes')
    window.setFixtureOfflineLicense(true)
    window.emitFixtureAuth('SIGNED_OUT')
  })
  await mobileAccountPage.getByText('Valid offline license on this device').waitFor()
  assert.equal(await mobileAccountPage.getByText('Guest visitor').count(), 0, 'Valid offline license is not presented as a guest account')
  const offlineBondStore = mobileAccountPage.getByRole('button', { name: 'Bond Store', exact: true })
  assert.equal(await offlineBondStore.getAttribute('aria-current'), 'page', 'Opening Account without a tab defaults to Bond Store even with a saved offline license')
  await mobileAccountPage.getByRole('heading', { name: 'Available reviewer tracks' }).waitFor()
  for (const width of [390, 1280]) {
    await mobileAccountPage.setViewportSize({ width, height: 844 })
    assert.equal(await mobileAccountPage.getByRole('heading', { name: 'Saved Hyperion account' }).count(), 1,
      'Verified account retains offline identity on mobile and desktop widths')
  }
  await mobileAccountPage.getByRole('button', { name: 'My licenses', exact: true }).click()
  await mobileAccountPage.getByRole('heading', { name: 'My licenses · offline access' }).waitFor()
  assert.equal(await mobileAccountPage.getByText('Guest visitor').count(), 0,
    'Offline licenses page is not replaced by the Bond Store guest view')
  assert.equal(await mobileAccountPage.getByText(/license and study progress have not been cleared/).count(), 1)
  assert.equal(await mobileAccountPage.getByRole('heading', { name: 'Synthetic Member', exact: true }).count(), 0, 'Account details remain protected without Auth')
  await mobileAccountPage.context().setOffline(true)
  await mobileAccountPage.getByRole('button', { name: 'Reconnect when online' }).waitFor()
  assert.equal(await mobileAccountPage.getByRole('button', { name: 'Reconnect when online' }).isDisabled(), true)
  await mobileAccountPage.context().setOffline(false)
  await mobileAccountPage.getByRole('button', { name: 'Reconnect Google account' }).waitFor()
  await mobileAccountPage.evaluate(() => {
    localStorage.removeItem('fixture-guest')
    window.emitFixtureAuth('SIGNED_IN')
  })
  await mobileAccountPage.getByRole('heading', { name: 'Synthetic Member', exact: true }).waitFor()
  assert.equal(await mobileAccountPage.getByText('Valid offline license on this device').count(), 0, 'Restored Auth replaces the fallback immediately')
  await mobileAccountPage.evaluate(() => {
    window.setFixtureOfflineLicense(false)
    window.emitFixtureAuth('SIGNED_OUT')
  })
  await mobileAccountPage.getByText('Guest visitor').waitFor()
  assert.equal(await mobileAccountPage.getByText('Valid offline license on this device').count(), 0, 'Cleared local license cannot masquerade as saved access')
  await mobileAccountPage.close()
  console.log('PASS: account offline license across mobile/desktop widths, auth hydration, reconnect, and no false paid authentication')

  const desktopOfflinePage = await browser.newPage({ viewport: { width: 1366, height: 850 } })
  await desktopOfflinePage.route('**/*', route =>
    ['localhost', '127.0.0.1', '[::1]'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  await desktopOfflinePage.addInitScript(() => {
    localStorage.setItem('fixture-guest', 'yes')
    localStorage.setItem('fixture-account-auth-failure', 'yes')
  })
  await desktopOfflinePage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account-menu`)
  await desktopOfflinePage.evaluate(() => window.setFixtureOfflineLicense(true))
  const desktopMenu = desktopOfflinePage.locator('.desktop-account-popover')
  await desktopOfflinePage.getByRole('button', { name: 'Account', exact: true }).hover()
  await desktopMenu.getByText('Licensed account · Offline access').waitFor()
  await desktopMenu.getByRole('link', { name: 'My Licenses' }).waitFor()
  assert.equal(await desktopMenu.getByRole('link', { name: 'Orders' }).count(), 0,
    'Offline lease never grants cloud order access')
  assert.equal(await desktopMenu.getByRole('button', { name: 'Sign Out' }).count(), 0,
    'Offline-only account is not falsely treated as a live Google session')
  await desktopOfflinePage.evaluate(() => window.dispatchEvent(new Event('offline')))
  const offlineReconnect = desktopMenu.getByRole('button', { name: 'Offline · Reconnect later' })
  await offlineReconnect.waitFor()
  assert.equal(await offlineReconnect.isDisabled(), true)
  await desktopOfflinePage.evaluate(() => {
    localStorage.removeItem('fixture-guest')
    localStorage.removeItem('fixture-account-auth-failure')
    window.emitFixtureAuth('SIGNED_IN')
    window.dispatchEvent(new Event('online'))
  })
  await desktopMenu.getByRole('button', { name: 'Sign Out' }).waitFor()
  await desktopMenu.getByRole('link', { name: 'Orders' }).waitFor()
  await desktopOfflinePage.evaluate(() => {
    localStorage.setItem('fixture-account-auth-failure', 'yes')
    window.dispatchEvent(new Event('online'))
  })
  await desktopOfflinePage.waitForTimeout(80)
  assert.equal(await desktopMenu.getByRole('button', { name: 'Sign Out' }).count(), 1,
    'A failing token refresh cannot falsely sign out the desktop menu')
  await desktopMenu.getByRole('button', { name: 'Sign Out' }).click()
  const signOutCalls = await desktopOfflinePage.evaluate(() =>
    window.accountFixtureCalls.filter(call => call.action === 'sign-out'))
  assert.equal(signOutCalls.length, 1)
  assert.deepEqual(signOutCalls[0].data, { scope: 'local' },
    'User sign-out must not revoke Google sessions on other devices')
  await desktopOfflinePage.getByText('Guest visitor').waitFor()
  await desktopOfflinePage.close()
  console.log('PASS: desktop menu offline licensed identity, token-refresh failure, owner isolation, and local-only sign-out')

  // A website renewal keeps the old term, but the temporary pause must
  // prevent a new payment. Google Play-only access stays protected.
  const renewalPage = await browser.newPage({ viewport: { width: 1531, height: 900 } })
  await renewalPage.addInitScript(() => localStorage.setItem('fixture-renewal-website', 'yes'))
  await renewalPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account`)
  await renewalPage.getByRole('heading', { name: 'Available reviewer tracks' }).waitFor()
  const renewingCard = renewalPage.locator('.account-product-card').first()
  const extendButton = renewingCard.getByRole('button', { name: 'EXTEND LICENSE' })
  await extendButton.waitFor()
  assert.equal(await extendButton.isEnabled(), !PWA_PURCHASES_PAUSED,
    'Website extensions only open checkout when purchases are available')
  assert.equal(await renewingCard.getByText('LICENSE ACTIVE').count(), 1)
  const monthlyExtension = renewingCard.locator('.store-duration-option').nth(1)
  await monthlyExtension.click()
  assert.equal(await monthlyExtension.getAttribute('aria-pressed'), 'true', 'An active license can choose a new duration')
  assert.match(await renewingCard.locator('.product-price').innerText(), /₱79/)
  if (PWA_PURCHASES_PAUSED) {
    assert.equal(await renewalPage.getByText(PWA_PURCHASE_PAUSE_NOTICE).count(), 1)
    await extendButton.evaluate(button => button.click())
    assert.equal(await renewalPage.getByRole('heading', { name: 'Checkout', exact: true }).count(), 0,
      'Even programmatic clicks cannot start a website extension during the pause')
  } else {
    await extendButton.click()
    await renewalPage.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
    await renewalPage.getByText('Extend existing license · remaining days are kept').waitFor()
    await renewalPage.waitForFunction(() => {
      const button = document.querySelector('.checkout-pay-button')
      return button && !button.disabled
    })
    assert.equal(await renewalPage.getByRole('button', { name: 'Checkout', exact: true }).isEnabled(), true,
      'Active website renewal proceeds to secure checkout without charging in the fixture')
    assert.equal((await renewalPage.locator('.basket-summary').innerText()).includes('₱79'), true)
  }
  await renewalPage.close()

  const playRenewalPage = await browser.newPage({ viewport: { width: 1531, height: 900 } })
  await playRenewalPage.addInitScript(() => localStorage.setItem('fixture-renewal-play', 'yes'))
  await playRenewalPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=account`)
  await playRenewalPage.getByRole('heading', { name: 'Available reviewer tracks' }).waitFor()
  const playAction = playRenewalPage.locator('.account-product-card').first().getByRole('button', { name: 'GOOGLE PLAY ACTIVE' })
  await playAction.waitFor()
  assert.equal(await playAction.isDisabled(), true, 'Google Play subscription cannot be renewed from this PWA-only flow')
  await playRenewalPage.close()
  console.log('PASS: website extension availability, term selection, and Google Play-only protection')

  // The fourth option is a one-time product in the SAME card. The initial
  // button opens Hyperion Checkout; only confirming there can create a
  // provider session. Subscription checkout remains a separate path.
  const lifetimeDisabledPage = await browser.newPage({ viewport: { width: 1531, height: 900 } })
  await lifetimeDisabledPage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=account')
  await lifetimeDisabledPage.getByRole('heading', { name: 'Available reviewer tracks' }).waitFor()
  const disabledCards = lifetimeDisabledPage.locator('.account-product-card')
  assert.equal(await disabledCards.count(), 5)
  assert.equal(await disabledCards.locator('.store-duration-option').count(), 20,
    'Weekly, Monthly, Yearly and Lifetime are selectable within each card')
  assert.equal(await lifetimeDisabledPage.locator('section[aria-label="One-time Lifetime Access"]').count(), 0)
  const disabledCard = disabledCards.first()
  const lifetimeOption = disabledCard.getByRole('button', { name: /Deck OIC-NW Lifetime ₱999 one-time payment/ })
  await lifetimeOption.click()
  assert.equal(await lifetimeOption.getAttribute('aria-pressed'), 'true')
  assert.match(await disabledCard.locator('.product-price').innerText(), /₱999.*one-time/)
  assert.equal(await disabledCard.getByText('NO EXPIRATION', { exact: true }).count(), 1)
  const unavailableAction = disabledCard.getByRole('button', { name: 'BUY NOW' })
  assert.equal(await unavailableAction.isDisabled(), true,
    'Checkout readiness still prevents an unverified Lifetime payment')
  if (PWA_PURCHASES_PAUSED) {
    assert.equal(await disabledCard.locator('.store-lifetime-note').count(), 0,
      'General purchase pause replaces the old Lifetime-only restriction notice')
  } else {
    assert.match(await disabledCard.locator('.store-lifetime-note').innerText(), /PayMongo payment and refund verification/)
  }
  await disabledCard.getByRole('button', { name: 'Deck OIC-NW Monthly ₱79' }).click()
  assert.equal(await lifetimeOption.getAttribute('aria-pressed'), 'false')
  assert.match(await disabledCard.locator('.product-price').innerText(), /₱79.*month/)
  assert.equal(await disabledCard.getByRole('button', { name: 'BUY NOW' }).isEnabled(), !PWA_PURCHASES_PAUSED,
    'Subscriptions also respect the temporary website-wide purchase pause')
  await lifetimeDisabledPage.close()

  const lifetimePage = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await lifetimePage.addInitScript(() => localStorage.setItem('fixture-lifetime-enabled', 'yes'))
  await lifetimePage.goto(process.env.HYPERION_RECOVERY_TEST_URL + '?section=account')
  const lifetimeCards = lifetimePage.locator('.account-product-card')
  await lifetimeCards.first().waitFor()
  assert.equal(await lifetimeCards.count(), 5)
  const lifetimeTracks = [
    { index: 0, label: 'Deck OIC-NW', amount: 999 },
    { index: 1, label: 'GMDSS GOC', amount: 599 },
    { index: 2, label: 'Engine OIC-EW', amount: 999 },
    { index: 3, label: 'Deck Management', amount: 1999 },
    { index: 4, label: 'Engine Management', amount: 1999 }
  ]
  for (const { index, label, amount } of lifetimeTracks) {
    const card = lifetimePage.locator('.account-product-card').nth(index)
    await card.getByRole('button', { name: new RegExp(label + ' Lifetime') }).click()
    await card.getByText('NO EXPIRATION', { exact: true }).waitFor()
    assert.equal(await card.locator('.store-lifetime-note').count(), 0,
      'The outdated one-time PayMongo note is removed')
    const before = await lifetimePage.evaluate(() =>
      window.accountFixtureCalls.filter(call => call.action === 'create-lifetime-checkout:create').length)
    const storeButton = card.getByRole('button', { name: 'BUY NOW', exact: true })
    assert.equal(await storeButton.isEnabled(), !PWA_PURCHASES_PAUSED,
      'Lifetime BUY NOW respects the website payment pause for ' + label)
    if (PWA_PURCHASES_PAUSED) {
      await storeButton.evaluate(button => button.click())
      assert.equal(await lifetimePage.getByRole('heading', { name: 'Checkout', exact: true }).count(), 0)
      assert.equal(await lifetimePage.evaluate(() =>
        window.accountFixtureCalls.filter(call => call.action === 'create-lifetime-checkout:create').length), before,
      'A paused Lifetime card cannot create a PayMongo checkout')
      continue
    }
    await storeButton.click()
    await lifetimePage.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
    const selected = lifetimePage.locator('.lifetime-checkout-item')
    assert.match(await selected.innerText(), new RegExp(label))
    assert.match(await selected.innerText(), new RegExp('₱' + amount.toLocaleString()))
    assert.match(await selected.innerText(), /No expiration/)
    const total = lifetimePage.locator('.lifetime-checkout-total')
    assert.match(await total.innerText(), new RegExp('₱' + amount.toLocaleString()))
    assert.equal(await lifetimePage.evaluate(() =>
      window.accountFixtureCalls.filter(call => call.action === 'create-lifetime-checkout:create').length), before,
      'Navigating to Checkout never creates a PayMongo payment session')
    await lifetimePage.getByRole('button', { name: '← Back to Bond Store' }).click()
    await lifetimePage.getByRole('heading', { name: 'Available reviewer tracks' }).waitFor()
  }

  if (PWA_PURCHASES_PAUSED) {
    // A direct checkout link must not bypass the disabled Bond Store button.
    const directCheckoutPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await directCheckoutPage.addInitScript(() => localStorage.setItem('fixture-lifetime-enabled', 'yes'))
    await directCheckoutPage.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=lifetime`)
    await directCheckoutPage.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
    assert.equal(await directCheckoutPage.locator('.checkout-pay-button').count(), 0,
      'Direct Lifetime Checkout cannot expose a payment action to non-admins')
    assert.equal(await directCheckoutPage.getByText(PWA_PURCHASE_PAUSE_NOTICE).count() > 0, true)
    assert(await directCheckoutPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Paused Lifetime Checkout still fits mobile')
    const lifetimeCreateCalls = await directCheckoutPage.evaluate(() =>
      window.accountFixtureCalls.filter(call => call.action === 'create-lifetime-checkout:create'))
    assert.equal(lifetimeCreateCalls.length, 0, 'A direct checkout link cannot start a paused payment')
    await directCheckoutPage.close()
  } else {
    const engineCard = lifetimePage.locator('.account-product-card').nth(2)
    await engineCard.getByRole('button', { name: /Engine OIC-EW Lifetime/ }).click()
    await engineCard.getByRole('button', { name: 'BUY NOW' }).click()
    await lifetimePage.getByRole('heading', { name: 'Checkout', exact: true }).waitFor()
    const checkoutButton = lifetimePage.getByRole('button', { name: 'Checkout', exact: true })
    await checkoutButton.waitFor()
    assert.equal(await checkoutButton.isEnabled(), true)
    assert(await lifetimePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Lifetime Checkout fits mobile without horizontal overflow')
    await checkoutButton.click()
    await lifetimePage.getByText('This synthetic fixture never initiates a real payment.').waitFor()
    const lifetimeCreateCalls = await lifetimePage.evaluate(() =>
      window.accountFixtureCalls.filter(call => call.action === 'create-lifetime-checkout:create').map(call => call.data))
    assert.equal(lifetimeCreateCalls.length, 1, 'Only Checkout confirmation starts the selected one-time purchase')
    assert.equal(lifetimeCreateCalls[0].productCode, 'engine_ew')
    assert.equal(lifetimeCreateCalls[0].expectedTotalPhp, 999,
      'The checkout sends the matching track and amount; the server remains authoritative')
    await lifetimePage.getByRole('button', { name: '← Back to Bond Store' }).click()
  }

  await lifetimePage.evaluate(() => localStorage.setItem('fixture-lifetime-pending', 'yes'))
  await lifetimePage.reload()
  const lifetimeGmdssCard = lifetimePage.locator('.account-product-card').nth(1)
  await lifetimeGmdssCard.getByRole('button', { name: /GMDSS GOC Lifetime ₱599/ }).click()
  await lifetimeGmdssCard.getByRole('button', { name: 'BUY NOW' }).waitFor()
  await lifetimeGmdssCard.getByRole('button', { name: 'Cancel pending Lifetime checkout' }).click()
  await lifetimePage.getByText('The earlier Lifetime checkout was cancelled.', { exact: false }).waitFor()
  await lifetimeGmdssCard.getByText('NO EXPIRATION', { exact: true }).waitFor()
  const lifetimeCancelCalls = await lifetimePage.evaluate(() =>
    window.accountFixtureCalls.filter(call => call.action === 'create-lifetime-checkout:cancel'))
  assert.equal(lifetimeCancelCalls.length, 1, 'Cancellation still goes through the existing server verifier')
  await lifetimePage.close()
  console.log('PASS: all five Lifetime cards, pause policy, protected checkout, and pending cancellation')

  await page.goto(`${process.env.HYPERION_RECOVERY_TEST_URL}?section=study-time`)
  await page.getByRole('img', { name: /Study time breakdown by track/ }).waitFor()
  for (const width of [320, 390, 1531]) {
    await page.setViewportSize({ width, height: 900 })
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      await assertSquareCorners(page)
      const proportions = await page.locator('.st-track-bar').evaluate(el => [...el.children].map(child => child.getBoundingClientRect().width / el.getBoundingClientRect().width))
      assert.equal(proportions.length, 2)
      assert(Math.abs(proportions[0] - .9) < .01 && Math.abs(proportions[1] - .1) < .01, 'Square study chart accurately represents 90% and 10% shares')
      assert.deepEqual(await page.locator('.st-legend-row strong').allTextContents(), ['90%', '10%'])
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Square study chart fits the viewport')
    }
  }
  await page.screenshot({ path: '/tmp/hyperion-square-study-time.png', fullPage: true })
  assert.deepEqual(errors, [])
  console.log('PASS: checkout/orders shared profile, profile edit/cancel, responsive placement, cart preservation, and isolated commerce effects')
} finally {
  await browser.close()
}
