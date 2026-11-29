import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8')
const drawer = readFileSync(new URL('../../src/components/AppDrawer.tsx', import.meta.url), 'utf8')
const chooserPath = new URL('../../src/screens/InstallGuideScreen.tsx', import.meta.url)
const chooser = existsSync(chooserPath) ? readFileSync(chooserPath, 'utf8') : ''
const styles = readFileSync(new URL('../../src/screens/InstallGuideScreen.css', import.meta.url), 'utf8')
const ios = readFileSync(new URL('../../src/screens/IOSInstallGuideScreen.tsx', import.meta.url), 'utf8')

test('device chooser and all three instruction pages are public direct routes', () => {
  assert.match(app, /const isInstallGuide = location\.pathname === '\/install' \|\| location\.pathname\.startsWith\('\/install\/'\)/)
  assert.match(app, /showOwnerContent = localOwnerReady \|\| isInstallGuide \|\|/)
  assert.match(app, /<Route path="\/install" element=\{<InstallGuideScreen \/>\}/)
  assert.match(app, /<Route path="\/install\/android" element=\{<AndroidInstallGuideScreen \/>\}/)
  assert.match(app, /<Route path="\/install\/ios" element=\{<IOSInstallGuideScreen \/>\}/)
  assert.match(app, /<Route path="\/install\/computer" element=\{<ComputerInstallGuideScreen \/>\}/)
})

test('installation guides bypass account and consent popups without changing their normal behavior', () => {
  assert.match(app, /!isInstallGuide && <CookieConsent \/>/)
  assert.match(app, /!isInstallGuide && <AccountTrackCategoryPrompt \/>/)
  assert.match(app, /!isInstallGuide && showPaywall && <PaywallDialog \/>/)
  assert.match(app, /!isInstallGuide && <TrackPurchaseDialog \/>/)
})

test('drawer entry navigates directly to the device chooser every time', () => {
  assert.match(drawer, /<Item label="How to install" path="\/install"/)
  assert.doesNotMatch(drawer, /setInstallExpanded|install-guide-submenu|setInstallPlatform/)
})

test('chooser links to dedicated device routes with permanent manual directions', () => {
  for (const route of ['/install/android', '/install/ios', '/install/computer']) {
    assert.ok(chooser.includes(`to="${route}"`), `Missing ${route} choice`)
  }
  assert.match(chooser, /GooglePlayBadge/)
  assert.match(chooser, /DesktopInstallBadge/)
  assert.match(chooser, /Install app|Add to Home screen/i)
  assert.match(ios, /\/install\/ios\/step-6\.jpeg/)
  assert.match(ios, /to="\/install"/)
})

test('mobile installation steps leave room for the fixed app navigation', () => {
  assert.match(styles, /@media \(max-width: 899px\)\s*\{\s*\.install-guide\s*\{\s*padding-bottom: calc\(6rem \+ env\(safe-area-inset-bottom\)\)/)
})

test('Apple screenshot headings do not repeat their numbered badges', () => {
  assert.ok(ios.includes("step.title.replace(/^Step \\d+ · /, '')"))
})
