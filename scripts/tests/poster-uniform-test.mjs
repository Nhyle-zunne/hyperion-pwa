import test from 'node:test'
import assert from 'node:assert/strict'
import { getUniformRank, uniformHeadPlacement, drawUniformInsignia } from '../../src/lib/posterUniformRanks.mjs'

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

test('both boards receive exactly the correct number of bars', () => {
  const bars = []
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, closePath() {}, quadraticCurveTo() {}, save() {}, restore() {}, translate() {}, rotate() {},
    set strokeStyle(value) { this.currentStyle = value },
    set lineWidth(value) { this.currentWidth = value },
    set lineCap(value) { this.currentCap = value },
    currentStyle: '',
    stroke() { if (this.currentStyle === '#e9b94f' && this.currentWidth === 8) bars.push(1) },
  }
  drawUniformInsignia(ctx, 'oic_nw')
  assert.equal(bars.length, 4)
  bars.length = 0
  drawUniformInsignia(ctx, 'master_mariner')
  assert.equal(bars.length, 8)
})
