import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getUniformBoardPhoto, uniformHeadPlacement, drawUniformInsignia, drawUniformNeck, drawUniformNeckFront, clearUniformNeckInset, uniformCollarPlacement } from '../../src/lib/posterUniformRanks.mjs'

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

test('neck backing uses the original portrait under the jaw and reaches the collar opening', () => {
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
  assert.ok(move[1] <= chin.x - 75, 'neck backing reaches the corners of the jaw without blue gaps')
  assert.ok(curves.some(action => action.some(value => typeof value === 'number' && value > chin.y + 20)), 'neck extends into the inner collar')
  assert.equal(samples.length, 2, 'uses jaw skin as a fallback if the source was cropped before the neck')
  assert.equal(samples[0].length, 10, 'jaw skin is sampled with source and destination rectangles')
  assert.ok(samples[0][9] >= 45, 'fallback skin reaches down inside the dress collar')
  assert.deepEqual(samples[1], ['drawImage', portrait, 150, 15, 650, 910])
  assert.ok(actions.indexOf('clip') < actions.findIndex(action => Array.isArray(action) && action[0] === 'drawImage'))
  assert.equal(actions.at(-1), 'restore')
})

test('the front neck is clipped to a narrow central opening, away from collar insignia', () => {
  const points = []
  const context = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, clip() { points.push(['clip']) },
    moveTo(x, y) { points.push(['move', x, y]) },
    bezierCurveTo(...args) { points.push(['curve', ...args]) },
    drawImage(image, ...args) { points.push(['image', image, ...args]) },
  }
  const jaw = Array.from({ length: 21 }, (_, i) => ({ x: 700 + 12 * (i - 10), y: 430 + 65 * Math.sin(Math.PI * i / 20) }))
  const chin = jaw[10]
  const neck = { naturalWidth: 1400, naturalHeight: 1500 }
  drawUniformNeckFront(context, neck, jaw)
  const move = points.find(point => point[0] === 'move')
  const curves = points.filter(point => point[0] === 'curve')
  const image = points.findIndex(point => point[0] === 'image')
  assert.ok(move[2] < chin.y && move[1] <= chin.x - 95, 'the neck overlaps the full lower jaw')
  assert.ok(curves.some(point => point[6] > chin.y + 20), 'the skin covers the shallow neckline gap')
  assert.ok(curves.every(point => point[6] <= chin.y + 36), 'foreground skin never reaches the gold button')
  assert.ok(curves.filter(point => point[6] >= chin.y + 20).every(point => Math.abs(point[5] - chin.x) < 28), 'skin tapers before the gold collar anchors')
  assert.ok(points.findIndex(point => point[0] === 'clip') < image, 'the front skin is masked before compositing')
  assert.deepEqual(points[image], ['image', neck, 0, 0])
})

test('uniform placeholder is removed only in the interior of the standing collar', () => {
  const actions = []
  const context = {
    globalCompositeOperation: 'source-over',
    save() { actions.push(['save']) }, restore() { actions.push(['restore']) },
    beginPath() {}, closePath() {},
    moveTo(x, y) { actions.push(['move', x, y]) },
    bezierCurveTo(...args) { actions.push(['curve', ...args]) },
    fill() { actions.push(['fill', this.globalCompositeOperation]) },
  }
  clearUniformNeckInset(context)
  const start = actions.find(action => action[0] === 'move')
  const strokes = actions.filter(action => action[0] === 'curve')
  assert.ok(start[1] >= 500 && start[1] <= 570 && start[2] <= 0, 'clearing starts inside the collar neck placeholder')
  assert.ok(strokes.every(action => action[6] < 115), 'no white collar insignia or fastening is erased')
  assert.ok(actions.some(action => action[0] === 'fill' && action[1] === 'destination-out'))
  assert.equal(actions.at(-1)[0], 'restore')
})

test('front neck is baked into the fixed uniform, not the movable face image', () => {
  const source = readFileSync(new URL('../../src/lib/posterUniform.ts', import.meta.url), 'utf8')
  assert.match(source, /drawUniformNeckFront\(shirtCtx, neckLayer, jaw\)/)
  assert.doesNotMatch(source, /drawUniformNeckFront\(headCtx, neckLayer, jaw\)/)
})
