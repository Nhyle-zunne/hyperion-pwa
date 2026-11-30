import test from 'node:test'
import assert from 'node:assert/strict'
import { renderGroupPoster } from '../../src/lib/renderGroupPoster.ts'
import { GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT } from '../../src/lib/groupPosterLayout.mjs'

function stubCanvas() {
  const calls = { text: [], images: [] }
  const context = {
    font: '24px Arial',
    setTransform() {},
    fillRect() {}, strokeRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {},
    quadraticCurveTo() {}, save() {}, restore() {}, clip() {},
    createLinearGradient() { return { addColorStop() {} } },
    measureText(text) { return { width: text.length * Number(this.font.match(/(\d+(?:\.\d+)?)px/)?.[1] || 24) * 0.5 } },
    fillText(text, x, y, maxWidth) { calls.text.push({ text, x, y, maxWidth }) },
    drawImage(image, x, y, width, height) { calls.images.push({ image, x, y, width, height }) },
  }
  const canvas = { width: 0, height: 0, getContext: () => context }
  return { calls, canvas }
}

test('one poster renders all passers and every original photo without changing aspect ratio', () => {
  const { canvas, calls } = stubCanvas()
  const logo = { naturalWidth: 512, naturalHeight: 512 }
  const originalPhotos = Array.from({ length: 11 }, (_, index) => ({ naturalWidth: 320 + index * 5, naturalHeight: 480 }))
  const passers = originalPhotos.map((photo, index) => ({
    name: `Passer ${index + 1}`,
    trackId: index % 2 === 0 ? 'oic_nw' : 'gmdss',
    date: '2026-11-25',
    photo,
  }))

  renderGroupPoster(canvas, logo, '2026-11', passers)

  assert.equal(canvas.width, GROUP_POSTER_WIDTH)
  assert.equal(canvas.height, GROUP_POSTER_HEIGHT)
  assert.ok(calls.text.some(call => call.text === 'PROUD PASSERS'))
  assert.ok(calls.text.some(call => call.text.includes('NOVEMBER 2026')))
  assert.equal(calls.text.filter(call => call.text === '★').length, 2)
  for (const direction of ['N', 'E', 'S', 'W']) assert.ok(calls.text.some(call => call.text === direction))
  assert.equal(calls.images.filter(call => call.image === logo).length, 1)
  assert.equal(calls.images.filter(call => originalPhotos.includes(call.image)).length, passers.length)
  for (const photo of originalPhotos) {
    const drawn = calls.images.find(call => call.image === photo)
    assert.ok(drawn)
    assert.ok(Math.abs(drawn.width / drawn.height - photo.naturalWidth / photo.naturalHeight) < 0.00001)
  }
  for (const passer of passers) assert.ok(calls.text.some(call => call.text === passer.name.toUpperCase()))
})

test('large monthly cohorts use the same export dimensions and render the last candidate', () => {
  const { canvas, calls } = stubCanvas()
  const passers = Array.from({ length: 40 }, (_, index) => ({
    name: `Candidate ${index + 1}`,
    trackId: 'oic_ew',
    date: '2026-11-30',
    photo: { naturalWidth: 400, naturalHeight: 500 },
  }))
  renderGroupPoster(canvas, { naturalWidth: 512, naturalHeight: 512 }, '2026-11', passers)
  assert.equal(canvas.width, GROUP_POSTER_WIDTH)
  assert.equal(canvas.height, GROUP_POSTER_HEIGHT)
  assert.ok(calls.text.some(call => call.text === 'CANDIDATE 40'))
  assert.equal(calls.images.length, 41)
})
