import test from 'node:test'
import assert from 'node:assert/strict'
import { getUniformRank, uniformHeadPlacement, drawUniformInsignia, uniformCollarPlacement } from '../../src/lib/posterUniformRanks.mjs'

test('deck and engineering tracks map to the requested ranks and badges', () => {
  for (const id of ['oic_nw', 'gmdss']) assert.deepEqual(getUniformRank(id), { bars: 2, emblem: 'anchor' })
  assert.deepEqual(getUniformRank('oic_ew'), { bars: 2, emblem: 'propeller' })
  assert.deepEqual(getUniformRank('chief_mate'), { bars: 3, emblem: 'anchor' })
  assert.deepEqual(getUniformRank('second_engineer'), { bars: 3, emblem: 'propeller' })
  assert.deepEqual(getUniformRank('first_engineer'), { bars: 3, emblem: 'propeller' })
  assert.deepEqual(getUniformRank('master_mariner'), { bars: 4, emblem: 'anchor' })
  assert.deepEqual(getUniformRank('chief_engineer'), { bars: 4, emblem: 'propeller' })
  assert.throws(() => getUniformRank('invalid'), /Unknown licensure track/)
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

test('woven gold bands follow each shoulder board with matching rank counts', () => {
  const boards = []
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {},
    closePath() {}, quadraticCurveTo() {}, bezierCurveTo() {}, save() {}, restore() {}, translate() {}, rotate() {},
    createLinearGradient() { return { addColorStop() {} } },
    transform(a, b, c, d, x, y) { boards.push({ a, b, c, d, x, y, stripes: [], clipped: false }) },
    clip() { boards.at(-1).clipped = true },
    fillRect(x, y, width, height) {
      if (width > 15 && height > 45) boards.at(-1).stripes.push({ x, y, width, height })
    },
  }
  for (const [track, count] of [['oic_nw', 2], ['chief_mate', 3], ['chief_engineer', 4]]) {
    boards.length = 0
    drawUniformInsignia(ctx, track)
    assert.deepEqual(boards.map(board => board.stripes.length), [count, count])
    for (const board of boards) {
      assert.ok(board.clipped, 'Bands and emblems are clipped against the fabric edge')
      const points = board.stripes.map(({ x, width }) => {
        const center = x + width / 2
        return { x: board.x + center * board.a + 26 * board.c, y: board.y + center * board.b + 26 * board.d }
      })
      assert.ok(points[0].y > 230 && points[0].y < 245, 'Outer stripe starts on the low sleeve end')
      assert.ok(points.every((point, i) => !i || point.y < points[i - 1].y), 'Stripes rise toward the collar')
      assert.ok(points.every(point => board.x < 600 ? point.x < 300 : point.x > 975))
    }
  }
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
