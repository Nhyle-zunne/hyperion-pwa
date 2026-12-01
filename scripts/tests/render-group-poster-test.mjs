import test from 'node:test'
import assert from 'node:assert/strict'
import { minimumGroupHeadYPercent, renderGroupPoster } from '../../src/lib/renderGroupPoster.ts'
import { GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT, layoutGroupPoster } from '../../src/lib/groupPosterLayout.mjs'

function stubCanvas() {
  const calls = { text: [], images: [] }
  const context = {
    font: '24px Arial',
    setTransform() {},
    fillRect() {}, strokeRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, rect() {}, stroke() {}, fill() {}, arc() {}, ellipse() {}, strokeText() {},
    quadraticCurveTo() {}, save() {}, restore() {}, clip() {},
    createLinearGradient() { return { addColorStop() {} } },
    measureText(text) { return { width: text.length * Number(this.font.match(/(\d+(?:\.\d+)?)px/)?.[1] || 24) * 0.5 } },
    fillText(text, x, y, maxWidth) { calls.text.push({ text, x, y, maxWidth }) },
    drawImage(image, ...args) { calls.images.push({ image, args }) },
  }
  const canvas = { width: 0, height: 0, getContext: () => context }
  return { calls, canvas }
}

test('one poster draws its artwork and all passers without stretching portraits', () => {
  const { canvas, calls } = stubCanvas()
  const logo = { naturalWidth: 512, naturalHeight: 512 }
  const background = { naturalWidth: 1024, naturalHeight: 1536 }
  const originalPhotos = Array.from({ length: 11 }, (_, index) => ({
    naturalWidth: index === 0 ? 480 : index === 1 ? 640 : 320 + index * 5,
    naturalHeight: 480,
  }))
  const passers = originalPhotos.map((photo, index) => ({
    name: `Passer ${index + 1}`,
    trackId: index % 2 === 0 ? 'oic_nw' : 'gmdss',
    date: '2026-11-25',
    photo,
  }))

  renderGroupPoster(canvas, { background, emblem: logo }, '2026-11', passers)

  assert.equal(canvas.width, GROUP_POSTER_WIDTH)
  assert.equal(canvas.height, GROUP_POSTER_HEIGHT)
  assert.ok(calls.text.some(call => call.text === 'PROUD PASSERS'))
  assert.ok(!calls.text.some(call => call.text === 'CONGRATULATIONS!'), 'Individual passer cards should not repeat the congratulatory heading')
  assert.ok(calls.text.some(call => call.text.includes('NOVEMBER 2026')))
  assert.equal(calls.text.filter(call => call.text === '★').length, 2)
  for (const direction of ['N', 'E', 'S', 'W']) assert.ok(calls.text.some(call => call.text === direction))
  assert.deepEqual(calls.images[0], { image: background, args: [0, 0, GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT] })
  assert.equal(calls.images.filter(call => call.image === logo).length, 1)
  assert.equal(calls.images.filter(call => originalPhotos.includes(call.image)).length, passers.length)
  for (const photo of originalPhotos) {
    const drawn = calls.images.find(call => call.image === photo)
    assert.ok(drawn)
    const [sourceX, sourceY, sourceWidth, sourceHeight, , , width, height] = drawn.args
    assert.equal(sourceWidth, Math.min(photo.naturalWidth, photo.naturalHeight))
    assert.equal(sourceX, (photo.naturalWidth - sourceWidth) / 2)
    assert.equal(sourceY, 0)
    assert.equal(sourceHeight, sourceWidth)
    assert.equal(width, height)
    assert.equal(width, calls.images.find(call => call.image === originalPhotos[0]).args[6])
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
  const artwork = { background: { naturalWidth: 1024, naturalHeight: 1536 }, emblem: { naturalWidth: 512, naturalHeight: 512 } }
  renderGroupPoster(canvas, artwork, '2026-11', passers)
  assert.equal(canvas.width, GROUP_POSTER_WIDTH)
  assert.equal(canvas.height, GROUP_POSTER_HEIGHT)
  assert.ok(calls.text.some(call => call.text === 'CANDIDATE 40'))
  assert.equal(calls.images.length, 42)
})

test('generated uniforms use a head-and-shoulders 2x2 crop without changing original photos', () => {
  const { canvas, calls } = stubCanvas()
  const uniform = { naturalWidth: 1400, naturalHeight: 1500 }
  const paddedUniform = { naturalWidth: 1400, naturalHeight: 1680 }
  const original = { naturalWidth: 1400, naturalHeight: 1500 }
  const photos = [
    { photo: uniform, uniform },
    { photo: paddedUniform, uniform: paddedUniform },
    { photo: original, uniform },
  ]
  const passers = photos.map((images, index) => ({
    ...images, name: `Passer ${index + 1}`, trackId: 'oic_nw', date: '2026-11-25',
  }))
  renderGroupPoster(canvas, { background: {}, emblem: {} }, '2026-11', passers)

  for (const photo of [uniform, paddedUniform]) {
    const [x, y, width, height, , , drawnWidth, drawnHeight] = calls.images.find(call => call.image === photo).args
    assert.equal(width, 952)
    assert.equal(height, 952)
    assert.equal(x, 224)
    assert.equal(y, 0, 'Keep enlarged heads and their hair inside the crop')
    assert.equal(drawnWidth, drawnHeight)
  }
  assert.deepEqual(calls.images.find(call => call.image === original).args.slice(0, 4), [0, 0, 1400, 1400])
})

test('group portraits move only the head within the square while keeping hair visible', () => {
  const body = { naturalWidth: 1400, naturalHeight: 1500 }
  const head = { naturalWidth: 1400, naturalHeight: 1500 }
  const poster = { background: {}, emblem: {} }
  function draw(xOffsetPercent, yOffsetPercent) {
    const { canvas, calls } = stubCanvas()
    renderGroupPoster(canvas, poster, '2026-11', [{
      name: 'Test passer', trackId: 'oic_nw', date: '2026-11-25', photo: body, uniform: body,
      uniformBody: body, uniformHead: head, uniformChinY: 500,
      headSizePercent: 87, xOffsetPercent, yOffsetPercent,
    }])
    return { body: calls.images.find(call => call.image === body), head: calls.images.find(call => call.image === head) }
  }
  const centered = draw(0, 0)
  const moved = draw(2, -2)
  const atUpperEdge = draw(0, -6)
  assert.ok(centered.head && moved.head, 'The face must be a separate drawn layer')
  assert.deepEqual(centered.body.args, moved.body.args, 'The shoulder boards and collar do not follow head dragging')
  assert.deepEqual(centered.body.args, atUpperEdge.body.args, 'The tunic must remain fixed even when dragging beyond the safe top limit')
  const photoRatio = centered.body.args[3] / 1500
  assert.ok(photoRatio > 0)
  assert.ok(Math.abs(moved.head.args[0] - centered.head.args[0] - 28 * photoRatio) < 0.01)
  assert.ok(Math.abs(moved.head.args[1] - centered.head.args[1] + 28 * photoRatio) < 0.01)
})

test('group face positioning honors the detected chin anchor rather than assuming a centered jaw', () => {
  const body = { naturalWidth: 1400, naturalHeight: 1500 }
  const head = { naturalWidth: 1400, naturalHeight: 1500 }
  const draw = chinX => {
    const { canvas, calls } = stubCanvas()
    renderGroupPoster(canvas, { background: {}, emblem: {} }, '2026-11', [{
      name: 'Test passer', trackId: 'oic_nw', date: '2026-11-25', photo: body, uniform: body,
      uniformBody: body, uniformHead: head, uniformChinX: chinX, uniformChinY: 500, headSizePercent: 87,
    }])
    return calls.images.find(call => call.image === head).args[0]
  }
  const ratio = layoutGroupPoster(1).cards[0].photo.width / 952
  assert.ok(Math.abs(draw(740) - draw(700) - 40 * 0.13 * ratio) < 0.01)
})

test('large raised heads retain their hair instead of clipping at the top edge', () => {
  const { canvas, calls } = stubCanvas()
  const body = { naturalWidth: 1400, naturalHeight: 1500 }
  const head = { naturalWidth: 1400, naturalHeight: 1500 }
  renderGroupPoster(canvas, { background: {}, emblem: {} }, '2026-11', [{
    name: 'Test passer', trackId: 'oic_nw', date: '2026-11-25', photo: body, uniform: body,
    uniformBody: body, uniformHead: head, uniformChinY: 500,
    headSizePercent: 140, xOffsetPercent: 0, yOffsetPercent: -6,
  }])
  const headDraw = calls.images.find(call => call.image === head)
  assert.ok(headDraw, 'The face must be drawn on top of the tunic')
  const imageScale = headDraw.args[2] / (head.naturalWidth * 1.4)
  const hairY = headDraw.args[1] + 25 * 1.4 * imageScale
  const firstPhotoTop = layoutGroupPoster(1).cards[0].photo.y
  assert.ok(hairY >= firstPhotoTop + 7.9 * imageScale, 'The top of the head must retain a hair-safe inset')
  assert.equal(minimumGroupHeadYPercent(500, 140), -6, 'Adequate headroom keeps the full upward slider range available')
})

test('group 2x2 crops prioritize headroom and trim the lower uniform at any head size', () => {
  const photo = layoutGroupPoster(1).cards[0].photo
  const scale = photo.width / 952
  for (const headSizePercent of [85, 100, 140]) {
    const { canvas, calls } = stubCanvas()
    const body = { naturalWidth: 1400, naturalHeight: 1500 }
    const head = { naturalWidth: 1400, naturalHeight: 1500 }
    renderGroupPoster(canvas, { background: {}, emblem: {} }, '2026-11', [{
      name: 'Test passer', trackId: 'oic_nw', date: '2026-11-25', photo: body, uniform: body,
      uniformBody: body, uniformHead: head, uniformChinY: 500, headSizePercent,
    }])
    const bodyDraw = calls.images.find(call => call.image === body).args
    const headDraw = calls.images.find(call => call.image === head).args
    const hairTop = headDraw[1] + 25 * (headSizePercent / 100) * scale
    assert.ok(hairTop - photo.y >= 99 * scale, `Size ${headSizePercent}% must have room above its hair`)
    if (headSizePercent === 100) {
      assert.ok(bodyDraw[1] > photo.y + 60 * scale, 'Move the whole portrait down, cropping the unused lower tunic')
    }
    assert.equal(minimumGroupHeadYPercent(500, headSizePercent), -6, 'Headroom should permit the full upward range')
  }
})

test('large tall faces keep their chin and collar inside the photo instead of spending the entire frame on headroom', () => {
  const photo = layoutGroupPoster(1).cards[0].photo
  const { canvas, calls } = stubCanvas()
  const body = { naturalWidth: 1400, naturalHeight: 1500 }
  const head = { naturalWidth: 1400, naturalHeight: 1500 }
  renderGroupPoster(canvas, { background: {}, emblem: {} }, '2026-11', [{
    name: 'Tall passer', trackId: 'oic_nw', date: '2026-11-25', photo: body, uniform: body,
    uniformBody: body, uniformHead: head, uniformChinY: 672, headSizePercent: 140,
  }])
  const headDraw = calls.images.find(call => call.image === head).args
  const scale = headDraw[2] / (1400 * 1.4)
  const projectedChin = headDraw[1] + 672 * 1.4 * scale
  assert.ok(projectedChin <= photo.y + photo.height - 15 * scale,
    'At least a short collar opening must remain below an enlarged face')
  assert.ok(minimumGroupHeadYPercent(672, 140) > -6, 'Tall portraits limit upward movement before the hair clips')
})

test('the square fits the full height of very tall heads at maximum size and either vertical limit', () => {
  const photo = layoutGroupPoster(1).cards[0].photo
  const body = { naturalWidth: 1400, naturalHeight: 1500 }
  const head = { naturalWidth: 1400, naturalHeight: 1500 }
  for (const yOffsetPercent of [-6, 0, 6]) {
    const { canvas, calls } = stubCanvas()
    renderGroupPoster(canvas, { background: {}, emblem: {} }, '2026-11', [{
      name: 'High crown', trackId: 'oic_nw', date: '2026-11-25', photo: body, uniform: body,
      uniformBody: body, uniformHead: head, uniformChinY: 820, headSizePercent: 140, yOffsetPercent,
    }])
    const [, y, width] = calls.images.find(call => call.image === head).args
    const scale = width / head.naturalWidth
    assert.ok(y + 25 * scale >= photo.y, 'Hair stays inside the top')
    assert.ok(y + 820 * scale < photo.y + photo.height, 'The chin stays inside the bottom')
  }
})
