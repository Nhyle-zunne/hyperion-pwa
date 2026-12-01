import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getUniformBoardPhoto, uniformHeadCrop, uniformHeadPlacement, sizedUniformHead, drawUniformInsignia, drawPresetUniformNeck, sampleUniformNeckTone, clearUniformNeckInset, uniformCollarPlacement } from '../../src/lib/posterUniformRanks.mjs'

test('group head movement shifts only the face while retaining the uniform and enlarged head padding', () => {
  for (const size of [100, 140]) {
    const fixed = sizedUniformHead({ x: 700, y: 525 }, 25, size)
    const moved = sizedUniformHead({ x: 700, y: 525 }, 25, size, 2, -2)
    assert.equal(moved.x - fixed.x, 28)
    assert.equal(moved.y - fixed.y, -28)
    assert.equal(moved.topPadding, fixed.topPadding, 'Moving the head must not reposition its uniform')
  }
})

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
    assert.equal(collar.top + 100 * 1.1, chin.y)
    assert.equal(collar.frontTop, chin.y)
    assert.ok(collar.frontTop < collar.neckEnd)
  }
})

test('preset neck covers the entire standing-collar opening behind the dress collar', () => {
  const actions = []
  const context = {
    globalCompositeOperation: 'source-over',
    save() { actions.push('save') }, restore() { actions.push('restore') },
    beginPath() { actions.push('path') }, moveTo(x, y) { actions.push(['moveTo', x, y]) },
    bezierCurveTo(...args) { actions.push(['curve', ...args]) },
    closePath() {}, clip() { actions.push('clip') },
    createLinearGradient(...args) { actions.push(['gradient', ...args]); return { addColorStop: (offset, color) => actions.push(['stop', offset, color]) } },
    fillRect(...args) { actions.push(['fill', ...args, this.globalCompositeOperation]) },
  }
  drawPresetUniformNeck(context, { r: 190, g: 130, b: 103 })
  const top = actions.find(action => Array.isArray(action) && action[0] === 'moveTo')[2]
  const curves = actions.filter(action => Array.isArray(action) && action[0] === 'curve')
  const bottom = Math.max(...curves.flatMap(([, , y1, , y2, , y3]) => [y1, y2, y3]))
  const sides = [actions.find(action => Array.isArray(action) && action[0] === 'moveTo')[1],
    ...curves.flatMap(([, x1, , x2, , x3]) => [x1, x2, x3])]
  assert.ok(top < 15, 'neck extends up behind the jaw')
  assert.ok(bottom >= 190, 'neck extends well beneath the standing collar')
  assert.ok(Math.min(...sides) <= 500 && Math.max(...sides) >= 768,
    'skin fills the outer edges of the wide collar opening, with no background wedges beside the neck')
  const maxMove = 1254 * 0.02
  const scaleY = 1400 / 1268 * 0.44
  const scaleX = 1120 / 1268 * 0.44
  assert.ok((100 - top) * scaleY > maxMove, 'neck covers the maximum upward head movement')
  assert.ok((bottom - 100) * scaleY > maxMove, 'neck covers the maximum downward head movement')
  assert.ok(((710 - 558) / 2) * scaleX > maxMove, 'neck stays under the chin at horizontal head limits')
  assert.ok(actions.filter(action => Array.isArray(action) && action[0] === 'fill').every(action => action.at(-1) === 'destination-over'), 'neck cannot cover the collar or insignia')
  assert.ok(actions.filter(action => Array.isArray(action) && action[0] === 'stop').length >= 3, 'neck has natural side shading')
  assert.ok(actions.every(action => !Array.isArray(action) || action[0] !== 'drawImage'), 'never stretches a skin strip')
  assert.equal(actions.at(-1), 'restore')
})

test('preset neck shade matches face complexion without relying on any source neck pixels', () => {
  const data = Uint8ClampedArray.from(Array.from({ length: 16 * 16 }, () => [175, 119, 93, 255]).flat())
  const context = { getImageData(x, y, width, height) { assert.equal(width, 16); assert.equal(height, 16); return { data } } }
  assert.deepEqual(sampleUniformNeckTone(context, { x: 700, y: 420 }), { r: 175, g: 119, b: 93 })
  const transparent = { getImageData() { return { data: new Uint8ClampedArray(16 * 16 * 4) } } }
  assert.deepEqual(sampleUniformNeckTone(transparent, { x: 700, y: 420 }), { r: 190, g: 130, b: 103 })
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

test('the neck is baked into the fixed tunic, and only the head is movable', () => {
  const source = readFileSync(new URL('../../src/lib/posterUniform.ts', import.meta.url), 'utf8')
  assert.match(source, /drawPresetUniformNeck\(shirtCtx, sampleUniformNeckTone\(headCtx, chin\)\)/)
  assert.doesNotMatch(source, /neckBlob|drawUniformNeckFront|drawUniformNeck\(/)
})

test('head crop keeps both earlobes and still trims below the chin', () => {
  const left = [
    [510,318],[510,345],[517,365],[525,388],[537,411],[558,444],
    [581,478],[607,504],[638,525],[670,541],
  ]
  const right = left.slice().reverse().map(([x,y]) => [1400-x,y + 10])
  const jaw = [...left,[700,548],...right].map(([x,y])=>({x,y}))
  const crop = uniformHeadCrop(jaw,700)
  const contains = (x,y) => {
    let inside = false
    for (let i=0,j=crop.length-1;i<crop.length;j=i++) {
      const a = crop[i]
      const b = crop[j]
      if ((a.y>y)!==(b.y>y) && x < (b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x) inside = !inside
    }
    return inside
  }
  assert.ok(contains(440,405), 'left earlobe is inside the clipping path')
  assert.ok(contains(960,417), 'right earlobe is inside the clipping path')
  assert.ok(contains(700,545), 'the chin remains inside')
  assert.equal(contains(700,552), false, 'the uploaded neck is still outside')
  assert.equal(contains(480,508), false, 'the source shirt at the jawline stays outside')
  assert.equal(contains(920,508), false)
})

test('cutout intensity widens earlobe coverage or trims closer while keeping the chin fixed', () => {
  const left = [
    [510,318],[510,345],[517,365],[525,388],[537,411],[558,444],
    [581,478],[607,504],[638,525],[670,541],
  ]
  const jaw = [...left, [700,548], ...left.slice().reverse().map(([x,y]) => [1400-x,y])]
    .map(([x,y]) => ({ x, y }))
  const loose = uniformHeadCrop(jaw, 700, 0)
  const standard = uniformHeadCrop(jaw, 700, 50)
  const tight = uniformHeadCrop(jaw, 700, 100)
  assert.deepEqual(standard, uniformHeadCrop(jaw, 700))
  assert.deepEqual(standard, uniformHeadCrop(jaw, 700, NaN))
  assert.deepEqual(loose, uniformHeadCrop(jaw, 700, -10))
  assert.deepEqual(tight, uniformHeadCrop(jaw, 700, 110))
  assert.ok(loose[6].x < standard[6].x && standard[6].x < tight[6].x)
  assert.ok(loose[16].x > standard[16].x && standard[16].x > tight[16].x)
  for (const outline of [loose, standard, tight]) {
    assert.deepEqual(outline[11], jaw[10])
    assert.ok(outline.every(point => point.y <= jaw[10].y), 'the source neck stays outside the crop')
  }
})

test('group head sizing stays anchored to the chin and adds room above enlarged heads', async () => {
  const { sizedUniformHead } = await import('../../src/lib/posterUniformRanks.mjs')
  const chin = { x: 712, y: 525 }
  assert.deepEqual(sizedUniformHead(chin, 25, 100), { scale: 1, x: 0, y: 0, topPadding: 0 })
  const small = sizedUniformHead(chin, 25, 70)
  const large = sizedUniformHead(chin, 25, 140)
  assert.equal(small.scale, 0.7)
  assert.equal(large.scale, 1.4)
  for (const { scale, x, y, topPadding } of [small, large]) {
    assert.ok(Math.abs(x + chin.x * scale - chin.x) < 0.001)
    assert.ok(Math.abs(y + chin.y * scale - chin.y) < 0.001)
    assert.ok(topPadding + y + 25 * scale >= 25)
  }
  assert.equal(small.topPadding, 0)
  assert.ok(large.topPadding > 0)
})
