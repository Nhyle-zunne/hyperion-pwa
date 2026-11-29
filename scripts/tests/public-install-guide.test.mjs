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

test('device chooser drops the unnecessary sign-in note and uses most of the screen width', () => {
  assert.doesNotMatch(chooser, /Free to install\. No sign-in is required to view these instructions\./)
  assert.match(styles, /\.install-guide\s*\{[^}]*width:\s*96%/)
  assert.doesNotMatch(styles, /width:\s*min\(100%,\s*1080px\)/)
})

test('Android shows centered install buttons above both sets of instructions', () => {
  const android = chooser.slice(chooser.indexOf('export function AndroidInstallGuideScreen'), chooser.indexOf('export function ComputerInstallGuideScreen'))
  assert.match(android, /GooglePlayBadge/)
  assert.match(android, /ADD TO HOME SCREEN/)
  assert.match(android, /Search.*Hyperion Maritime Reviewer/s)
  assert.ok(android.indexOf('<GooglePlayBadge />') < android.indexOf('Search'))
  const homeScreen = android.slice(android.indexOf('OPTION 2'))
  assert.ok(homeScreen.indexOf('ADD TO HOME SCREEN') < homeScreen.indexOf('<ol'))
  assert.match(styles, /\.install-guide__badge\s*\{[^}]*margin:\s*[^;]*auto/)
  assert.match(styles, /\.install-guide__action\s*\{[^}]*display:\s*block;[^}]*margin:\s*[^;]*auto/)
})

test('computer install badge sits centered inside Chrome or Edge instructions', () => {
  const computer = chooser.slice(chooser.indexOf('export function ComputerInstallGuideScreen'))
  assert.match(computer, /<h3>Chrome or Edge<\/h3>[\s\S]*?<DesktopInstallBadge[\s\S]*?<ol className="install-guide__steps"/)
  assert.match(styles, /\.install-guide__badge\s*\{[^}]*margin:\s*[^;]*auto/)
})

test('iPhone screenshots offer visible next and previous controls', () => {
  assert.match(ios, /aria-label="Previous installation screenshot"/)
  assert.match(ios, /aria-label="Next installation screenshot"/)
  assert.match(ios, /scrollBy\(/)
})

test('Apple carousel arrows sit halfway down its sides without a separate instruction bar', () => {
  assert.doesNotMatch(ios, /install-guide__carousel-controls|Swipe or use the arrows/)
  assert.doesNotMatch(ios, /Scroll horizontally to see the remaining steps/)
  assert.match(ios, /className="install-guide__carousel"/)
  assert.match(ios, /ref=\{screenshotsRef\}[\s\S]*?className="install-guide__carousel-buttons"/)
  assert.match(styles, /\.install-guide__carousel\s*\{[^}]*position:\s*relative/)
  assert.match(styles, /\.install-guide__carousel-buttons\s*\{[^}]*position:\s*absolute;[^}]*top:\s*50%;[^}]*justify-content:\s*space-between/)
})

test('Apple carousel hides the previous arrow at the start and next arrow at the end', () => {
  assert.match(ios, /const \[canScrollPrevious, setCanScrollPrevious\] = useState\(false\)/)
  assert.match(ios, /const \[canScrollNext, setCanScrollNext\] = useState\(true\)/)
  assert.match(ios, /scrollLeft > 2/)
  assert.match(ios, /scrollLeft < maxScroll - 2/)
  assert.match(ios, /onScroll=\{updateNavigation\}/)
  assert.match(ios, /addEventListener\('resize', updateNavigation\)/)
  assert.match(ios, /\{canScrollPrevious && <button/)
  assert.match(ios, /\{canScrollNext && <button/)
  assert.match(styles, /\.install-guide__carousel-next\s*\{[^}]*margin-left:\s*auto/)
})
