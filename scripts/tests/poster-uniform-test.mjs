import test from 'node:test'
import assert from 'node:assert/strict'
import { getUniformBoardPhoto, uniformHeadPlacement, drawUniformInsignia, drawUniformNeck, uniformCollarPlacement } from '../../src/lib/posterUniformRanks.mjs'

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
  // These points follow the two dark epaulets of the current 1268px dress tunic;
  // the previous artwork's transform placed the stripes below the shoulder.
  for (const p of placements) {
    assert.ok(p.y >= 175 && p.y <= 190, `outer edge sits on the shoulder (received ${p.y})`)
    assert.ok(p.y + p.b * 240 >= 90 && p.y + p.b * 240 <= 110, 'inner edge follows the collar-side taper')
    assert.ok(p.d * 52 >= 58 && p.d * 52 <= 68, 'badge spans the full epaulet width')
  }
  assert.ok(placements[0].x >= 160 && placements[0].x <= 175)
  assert.ok(placements[1].x >= 1093 && placements[1].x <= 1108)
  assert.deepEqual(placements[0].args, [photo, 0, 0, 480, 104, 0, 0, 240, 52])
  assert.deepEqual(placements[1].args, [photo, 0, 104, 480, 104, 0, 0, 240, 52])
})

test('standing collar leaves a short natural neck between the chin and its inner opening', () => {
  for (const chin of [{ x: 682, y: 540 }, { x: 731, y: 672 }]) {
    const collar = uniformCollarPlacement(chin, 1.1, 1400, 1120)
    assert.equal(collar.left + 560, chin.x)
    assert.equal(collar.top + 115 * 1.1, chin.y)
    assert.equal(collar.frontTop, chin.y)
    assert.ok(collar.frontTop < collar.neckEnd)
  }
})

test('neck uses the original portrait under the chin and stays within the collar opening', () => {
  const actions = []
  const context = {
    save() { actions.push('save') }, restore() { actions.push('restore') },
    beginPath() { actions.push('path') }, moveTo(x, y) { actions.push(['moveTo', x, y]) },
    bezierCurveTo(...args) { actions.push(['curve', ...args]) },
    closePath() {}, clip() { actions.push('clip') },
    drawImage(...args) { actions.push(['drawImage', ...args]) },
  }
  const jaw = Array.from({ length: 21 }, (_, index) => ({ x: 590 + 11 * index, y: 438 + 102 * Math.sin(Math.PI * index / 20) }))
  const chin = jaw[10]
  const portrait = { naturalWidth: 500, naturalHeight: 700 }
  drawUniformNeck(context, portrait, { left: 150, top: 15, scale: 1.3 }, jaw)
  const move = actions.find(action => Array.isArray(action) && action[0] === 'moveTo')
  const curves = actions.filter(action => Array.isArray(action) && action[0] === 'curve')
  const samples = actions.filter(action => Array.isArray(action) && action[0] === 'drawImage')
  assert.ok(move[2] < chin.y, 'skin begins behind the jaw')
  assert.ok(curves.some(action => action.some(value => typeof value === 'number' && value > chin.y + 20)), 'neck extends into the inner collar')
  assert.equal(samples.length, 2, 'uses jaw skin as a fallback if the source was cropped before the neck')
  assert.equal(samples[0].length, 10, 'jaw skin is sampled with source and destination rectangles')
  assert.ok(samples[0][9] > 45, 'fallback skin reaches down inside the dress collar')
  assert.deepEqual(samples[1], ['drawImage', portrait, 150, 15, 650, 910])
  assert.ok(actions.indexOf('clip') < actions.findIndex(action => Array.isArray(action) && action[0] === 'drawImage'))
  assert.equal(actions.at(-1), 'restore')
})
