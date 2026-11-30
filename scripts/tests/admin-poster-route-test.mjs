import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8')
const navigation = readFileSync(new URL('../../src/components/AdminNavigation.tsx', import.meta.url), 'utf8')
const editor = readFileSync(new URL('../../src/screens/AdminPosterGeneratorScreen.tsx', import.meta.url), 'utf8')
const posterStyles = readFileSync(new URL('../../src/screens/AdminPosterGeneratorScreen.css', import.meta.url), 'utf8')
const globalStyles = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8')
const renderer = readFileSync(new URL('../../src/lib/renderPoster.ts', import.meta.url), 'utf8')

test('poster generator has its own lazy admin route and navigation entry', () => {
  assert.match(app, /AdminPosterGeneratorScreen\s*=\s*lazy/)
  assert.match(app, /<Route path="\/admin\/posters" element=\{<AdminPosterGeneratorScreen \/>\}/)
  assert.match(navigation, /to:\s*'\/admin\/posters',\s*label:\s*'POSTER GENERATOR'/)
})

test('poster editor uses server-verified admin permission and local photo processing', () => {
  const editor = readFileSync(new URL('../../src/screens/AdminPosterGeneratorScreen.tsx', import.meta.url), 'utf8')
  assert.match(editor, /useAdminCheckoutAccess\(online \? userId : undefined\)/)
  assert.match(editor, /if \(!access\.allowed\)/)
  assert.match(editor, /removePortraitBackground\(file\)/)
  assert.doesNotMatch(editor, /\.storage\.|upload\(|\.from\('candidate/)
})

test('five admin links form equal columns and a mobile two-column grid', () => {
  const styles = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8')
  const navigationStyles = styles.slice(styles.indexOf('/* Shared administration navigation'), styles.indexOf('.question-diagram-zoom'))
  assert.ok(/\.admin-page-navigation__sections\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/.test(navigationStyles), 'Desktop navigation has five columns')
  assert.ok(/@media\s*\(max-width:\s*760px\)[\s\S]*?\.admin-page-navigation__sections\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(navigationStyles), 'Mobile navigation has two columns')
})

test('the poster renders the track degree without an editor field and positions photos by percentage', () => {
  assert.doesNotMatch(editor, /poster-degree|Degree or qualification/)
  assert.match(renderer, /drawFittedText\(ctx, data.track.defaultDegree,/)
  assert.match(editor, /xOffsetPercent/)
  assert.match(editor, /yOffsetPercent/)
  assert.match(editor, /Move horizontally[\s\S]*?%/)
  assert.match(editor, /Move vertically[\s\S]*?%/)
  assert.match(renderer, /posterOffsetFromPercent\(data\.xOffsetPercent, ART_SIZE\)/)
  assert.match(renderer, /posterOffsetFromPercent\(data\.yOffsetPercent, ART_SIZE\)/)
})

test('rank uniform editor exposes separate head positioning from ordinary whole-photo positioning', () => {
  assert.match(editor, /headPosition/)
  assert.match(editor, /photoPosition/)
  assert.match(editor, /uniformHead,/)
  assert.match(editor, /Head size/)
  assert.match(editor, /Move head horizontally/)
  assert.match(editor, /Move head vertically/)
  assert.match(editor, /RESET HEAD POSITION/)
  assert.match(editor, /HEAD_MOVE_LIMITS = \{ x: 2, y: 2, yMax: 1 \}/, 'the downward head adjustment stays above the collar seam')
  assert.match(editor, /min=\{uniformActive \? -2 : -16\}/)
  assert.match(editor, /max=\{uniformActive \? 2 : 16\}/)
  assert.match(editor, /max=\{uniformActive \? 1 : 13\}/)
  assert.match(editor, /uniformActive \? HEAD_MOVE_LIMITS : PHOTO_MOVE_LIMITS/)
  const gesture = readFileSync(new URL('../../src/hooks/usePosterPortraitGestures.ts', import.meta.url), 'utf8')
  assert.match(gesture, /moveLimits\.yMax \?\? moveLimits\.y/, 'dragging obeys the same asymmetric limit as the slider')
})

test('poster page escapes the narrow desktop screen cap and uses a responsive percentage layout', () => {
  assert.match(globalStyles, /:not\(\.admin-poster\)/)
  assert.match(posterStyles, /grid-template-columns:\s*minmax\(0,\s*40%\)\s+minmax\(0,\s*1fr\)/)
  assert.match(posterStyles, /gap:\s*2%/)
  assert.match(posterStyles, /@media\s*\(max-width:\s*950px\)[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/)
  assert.match(posterStyles, /\.admin-poster__canvas\s*\{[^}]*width:\s*100%[^}]*aspect-ratio:\s*1/)
})


test('the poster editor uses the signed offline admin pass and prepares local portrait assets', () => {
  const offlineAccess = readFileSync(new URL('../../src/hooks/useOfflineAdminAccess.ts', import.meta.url), 'utf8')
  const portrait = readFileSync(new URL('../../src/lib/posterPortrait.ts', import.meta.url), 'utf8')
  const account = readFileSync(new URL('../../src/screens/AccountScreen.tsx', import.meta.url), 'utf8')
  assert.match(offlineAccess, /getCachedOfflineEntitlementSnapshot/)
  assert.match(offlineAccess, /snapshot\?\.isAdmin === true/)
  assert.match(editor, /useOfflineAdminAccess/)
  assert.match(editor, /preparePortraitAssets/)
  assert.match(account, /offlineAdmin\.allowed/)
  assert.doesNotMatch(portrait, /https:\/\//)
  assert.match(portrait, /\/posters\/selfie-segmenter-v1\.tflite/)
  assert.match(globalStyles, /> div:not\(\.admin-page-navigation\)/)
})
