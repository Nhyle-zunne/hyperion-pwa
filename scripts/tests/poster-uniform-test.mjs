import test from 'node:test'
import assert from 'node:assert/strict'
import { getUniformBoardPhoto, uniformHeadPlacement, drawUniformInsignia, uniformCollarPlacement } from '../../src/lib/posterUniformRanks.mjs'

test('every licensure track selects the correct uploaded shoulder board photo', () => {
  for (const [track, photo] of Object.entries({
    oic_nw: 'oicnw', gmdss: 'oicnw', oic_ew: 'oicew', chief_mate: 'cm',
    first_engineer: '2e', second_engineer: '2e', master_mariner: 'capt', chief_engineer: 'ce',
  })) {
    assert.equal(getUniformBoardPhoto(track), `/posters/shoulder-boards/${photo}.webp`)
  }
  assert.throws(() => getUniformBoardPhoto('invalid'), /Unknown licensure track/)
})

test('head alignment follows its detected center and resists invalid input', () => {
  const frame = { top: 80, bottom: 850, headCenter: 200, headWidth: 160 }
  const placement = uniformHeadPlacement(frame)
  assert.equal(placement.headTop, 25)
  assert.ok(Math.abs(placement.headCenter - 700) < 0.01)
  assert.ok(Math.abs(placement.scale * frame.headWidth - 420) < 0.01)
  assert.ok(Math.abs(placement.top + frame.top * placement.scale - 25) < 0.01)
  assert.throws(() => uniformHeadPlacement({ ...frame, headWidth: 0 }), /Invalid head size/)
})

test('both photographed boards are drawn inside their respective shoulder outlines', () => {
  const placements = []
  const photo = { naturalWidth: 480, naturalHeight: 208 }
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, quadraticCurveTo() {},
    save() {}, restore() {},
    transform(a, b, c, d, x, y) { placements.push({ a, b, c, d, x, y, clipped: false }) },
    clip() { placements.at(-1).clipped = true },
    drawImage(...args) { placements.at(-1).args = args },
  }
  drawUniformInsignia(ctx, photo)
  assert.equal(placements.length, 2)
  assert.ok(placements[0].a > 0 && placements[1].a < 0, 'boards follow opposite shoulder angles')
  assert.ok(placements.every(p => p.b < 0 && p.clipped))
  assert.deepEqual(placements[0].args, [photo, 0, 0, 480, 104, 0, 0, 240, 52])
  assert.deepEqual(placements[1].args, [photo, 0, 104, 480, 104, 0, 0, 240, 52])
})

test('collar follows the detected chin and closes over the front of the neck', () => {
  for (const chin of [{ x: 682, y: 540 }, { x: 731, y: 672 }]) {
    const collar = uniformCollarPlacement(chin, 1.1, 1400, 1120)
    assert.equal(collar.left + 560, chin.x)
    assert.equal(collar.top + 308 * 1.1, chin.y + 53)
    assert.equal(collar.frontTop, chin.y + 6)
    assert.ok(collar.frontTop < collar.neckEnd)
  }
})
