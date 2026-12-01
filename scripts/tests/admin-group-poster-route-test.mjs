import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const parent = readFileSync(new URL('../../src/screens/AdminPosterGeneratorScreen.tsx', import.meta.url), 'utf8')
const styles = readFileSync(new URL('../../src/screens/AdminPosterGeneratorScreen.css', import.meta.url), 'utf8')
const group = readFileSync(new URL('../../src/screens/AdminGroupPosterGenerator.tsx', import.meta.url), 'utf8')

test('Individual and Group live in the same protected admin route and preserve state on tab switches', () => {
  assert.match(parent, /useAdminCheckoutAccess\(online \? userId : undefined\)/)
  assert.match(parent, /if \(!checking && !access\.allowed\)/)
  assert.match(parent, /role="tablist"/)
  assert.match(parent, /ArrowRight/)
  assert.match(parent, /ArrowLeft/)
  assert.match(parent, /Individual/)
  assert.match(parent, /Group/)
  assert.match(parent, /<AdminGroupPosterGenerator key=\{groupPosterOwner\} ownerId=\{groupPosterOwner\} \/>/)
  assert.match(parent, /role="tabpanel"[^>]*hidden=/)
})

test('group editor allows month, name, track, date and source photos for each passer', () => {
  assert.match(group, /type="month"/)
  assert.match(group, /POSTER_TRACKS\.map/)
  assert.match(group, /type="date"/)
  assert.match(group, /type="file"/)
  assert.match(group, /accept="image\/png,image\/jpeg,image\/webp"/)
  assert.match(group, /Add passer/)
  assert.match(group, /Move up/)
  assert.match(group, /Move down/)
  assert.match(group, /Remove passer/)
  assert.match(group, /downloadPoster\(/)
  assert.match(group, /dateMatchesGroupPosterMonth/)
  assert.match(group, /URL\.revokeObjectURL/)
  assert.match(group, /removePortraitBackground\(file\)/)
  assert.match(group, /composeUniformPortrait/)
  assert.match(group, /Use original photo/)
  assert.doesNotMatch(group, /supabase|\.storage\.|fetch\(/)
})

test('Group preview uses 2:3 scaling and keeps touch-friendly controls', () => {
  assert.match(styles, /\.admin-poster__group-canvas\s*\{[^}]*aspect-ratio:\s*2\s*\/\s*3/)
  assert.match(styles, /\.admin-poster__mode-tab[^{}]*\{[^}]*min-height:\s*44px/)
  assert.match(styles, /@media\s*\(max-width:\s*520px\)/)
  assert.match(styles, /\.admin-poster__group-canvas\s*\{[^}]*touch-action:\s*none/)
  for (const event of ['onPointerDown', 'onPointerMove', 'onPointerUp', 'onPointerCancel', 'onLostPointerCapture']) {
    assert.match(group, new RegExp(`${event}=\\{`))
  }
  assert.match(group, /groupPosterPhotoAtPoint\(/)
  assert.match(group, /groupPosterDragHead\(/)
  assert.match(group, /setPointerCapture\(/)
  assert.match(group, /onPointerMove=\{onPortraitPointerMove\}/)
})
