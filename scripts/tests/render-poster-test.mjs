import test from 'node:test'
import assert from 'node:assert/strict'
import { renderPoster, POSTER_EXPORT_SIZE } from '../../src/lib/renderPoster.ts'
import { POSTER_TRACKS } from '../../src/lib/posterTracks.mjs'

const fontSize = font => Number(font.match(/(\d+(?:\.\d+)?)px/)[1])

test('renders sample-aligned typography and a large two-line track heading', () => {
  const calls = []
  const context = {
    font: '',
    measureText(text) {
      const widthFactor = this.font.includes('Georgia') ? 0.55 : 0.4
      return { width: text.length * fontSize(this.font) * widthFactor }
    },
    fillText(text, x, y) {
      calls.push({ text, x, y, font: this.font, align: this.textAlign })
    },
    setTransform() {},
    drawImage(image, ...bounds) { calls.push({ image, bounds }) },
    fillRect(x, y, width, height) { calls.push({ x, y, width, height }) },
    createLinearGradient() { return { addColorStop() {} } },
    closePath() {},
    beginPath() {},
    arc() {},
    fill() {},
    moveTo() {},
    lineTo() {},
    ellipse() {},
    stroke() {},
  }
  const canvas = { width: 0, height: 0, getContext: () => context }
  const data = {
    track: POSTER_TRACKS[0],
    name: 'Sheldon R. Abarquez',
    date: '2026-11-26',
    school: 'University of Cebu METC',
    company: '',
    portrait: null,
    scalePercent: 100,
    xOffsetPercent: 0,
    yOffsetPercent: 0,
  }

  const artwork = { background: {}, closingMessage: { naturalWidth: 850, naturalHeight: 145 } }
  renderPoster(canvas, artwork, data)

  assert.equal(canvas.width, POSTER_EXPORT_SIZE)
  assert.equal(canvas.height, POSTER_EXPORT_SIZE)

  const closingMessage = calls.find(call => call.image === artwork.closingMessage)
  assert.ok(closingMessage?.bounds[2] >= 830)
  const facebook = calls.find(call => call.text === '@HyperionMaritime')
  const website = calls.find(call => call.text === 'HyperionMaritime.org')
  assert.ok(facebook.x >= 175 && website.x >= 745)
  assert.equal(facebook.y, website.y)
  assert.ok(fontSize(facebook.font) >= 33 && fontSize(website.font) >= 33)

  const name = calls.find(call => call.text === 'OIC-NW SHELDON R. ABARQUEZ')
  assert.ok(name)
  assert.equal(name.x, 395)
  assert.ok(name.y > 400 && name.y < 470)

  const degree = calls.find(call => call.text === data.track.defaultDegree)
  assert.ok(degree)
  assert.ok(degree.y > name.y && degree.y < 510)

  const date = calls.find(call => call.text === 'for passing the November 26, 2026')
  assert.ok(date)
  assert.equal(date.align, 'center')
  assert.equal(date.x, 421)
  assert.ok(date.y >= 570 && date.y <= 585)

  const exam = calls.filter(call => call.text?.startsWith('MARINA LICENSURE') || call.text === 'FOR MARINE DECK OFFICERS')
  assert.deepEqual(exam.map(call => call.text), [
    'MARINA LICENSURE EXAMINATION',
    'FOR MARINE DECK OFFICERS',
  ])
  assert.equal(exam[0].x, exam[1].x)
  const dividers = calls.filter(call => call.height === 3).map(call => call.y)
  assert.deepEqual(dividers, [609, 812, 955])
  assert.ok(date.y < dividers[0] && exam[0].y > dividers[0] && exam[1].y < dividers[1])
  assert.ok(fontSize(exam[0].font) > 64)
  assert.ok(exam[1].y - exam[0].y >= 78)
  assert.ok(dividers[1] - exam[1].y <= 35)
  const school = calls.find(call => call.text === 'UNIVERSITY OF CEBU METC')
  assert.ok(school.y > dividers[1] && school.y <= 872)

  assert.ok(fontSize(school.font) >= 44)

  calls.length = 0
  renderPoster(canvas, artwork, { ...data, company: 'OSM Thome Ship Management Incorporated', track: POSTER_TRACKS.find(track => track.id === 'gmdss') })
  assert.ok(calls.some(call => call.text === 'OIC-NW SHELDON R. ABARQUEZ'))
  assert.ok(calls.some(call => call.text === 'FOR GMDSS RADIO OPERATORS'))
  assert.ok(calls.some(call => call.text === 'Bachelor of Science in Marine Transportation'))
  const company = calls.find(call => call.text === 'OSM THOME SHIP MANAGEMENT INCORPORATED')
  assert.equal(company.x, school.x)
  assert.ok(fontSize(company.font) > 22)
  assert.ok(company.y > school.y && company.y < dividers[2])

  calls.length = 0
  renderPoster(canvas, artwork, { ...data, school: 'Palompon Institute of Technology', company: 'Scanmar Maritime' })
  assert.ok(fontSize(calls.find(call => call.text === 'PALOMPON INSTITUTE OF TECHNOLOGY').font) >= 39)
  assert.ok(fontSize(calls.find(call => call.text === 'SCANMAR MARITIME').font) >= 37)

  calls.length = 0
  renderPoster(canvas, artwork, { ...data, name: 'Diosdado Macapagal Arroyo' })
  const wrappedName = calls.filter(call => call.text?.startsWith('OIC-NW DIOSDADO') || call.text?.includes('ARROYO'))
  assert.equal(wrappedName.length, 2)
  for (const line of wrappedName) {
    assert.ok(line.x + context.measureText.call({ font: line.font }, line.text).width / 2 <= 720)
  }
  assert.ok(wrappedName[1].y - wrappedName[0].y >= fontSize(wrappedName[0].font) * 0.85)
  assert.ok(degree.y - wrappedName[1].y >= 26)
})

test('a wider uniform portrait uses a nondegenerate right feather', t => {
  const context = new Proxy({
    measureText(text) {
      const width = text.length * fontSize(this.font) * 0.4
      return { width, actualBoundingBoxAscent: 50, actualBoundingBoxDescent: 8, actualBoundingBoxRight: width / 2 }
    },
    createLinearGradient(x1, y1, x2, y2) {
      assert.ok(x1 !== x2 || y1 !== y2, 'a zero-length feather erases the portrait layer')
      return { addColorStop() {} }
    },
  }, { get: (target, key) => target[key] ?? (() => {}) })
  const canvas = { width: 0, height: 0, getContext: () => context }
  const layer = { ...canvas }
  const priorDocument = globalThis.document
  globalThis.document = { createElement: () => layer }
  t.after(() => { globalThis.document = priorDocument })

  const result = renderPoster(canvas, { background: {}, closingMessage: { naturalWidth: 850, naturalHeight: 145 } }, {
    track: POSTER_TRACKS[0], name: 'Sample Officer', date: '2026-11-30', school: 'Sample University', company: '',
    portrait: { naturalWidth: 1400, naturalHeight: 1500 },
    portraitFrame: {
      top: 25, bottom: 1495, headCenter: 700, headWidth: 420,
      shoulderBounds: { left: -410, right: 413 }, bodyBounds: { left: -560, right: 560 },
    },
    scalePercent: 100, xOffsetPercent: 0, yOffsetPercent: 0,
  })
  assert.equal(result, layer)
})

test('uniform sleeves fade out before the closing message at default and lower portrait positions', t => {
  const gradients = []
  const context = new Proxy({
    measureText(text) {
      const width = text.length * fontSize(this.font) * 0.4
      return { width, actualBoundingBoxAscent: 50, actualBoundingBoxDescent: 8, actualBoundingBoxRight: width / 2 }
    },
    createLinearGradient(x1, y1, x2, y2) {
      gradients.push({ x1, y1, x2, y2, composite: this.globalCompositeOperation })
      return { addColorStop() {} }
    },
  }, { get: (target, key) => target[key] ?? (() => {}) })
  const canvas = { width: 0, height: 0, getContext: () => context }
  const priorDocument = globalThis.document
  globalThis.document = { createElement: () => ({ ...canvas }) }
  t.after(() => { globalThis.document = priorDocument })

  for (const yOffsetPercent of [0, 13]) {
    gradients.length = 0
    renderPoster(canvas, { background: {}, closingMessage: { naturalWidth: 850, naturalHeight: 145 } }, {
      track: POSTER_TRACKS[0], name: 'Sample Officer', date: '2026-11-30', school: '', company: '',
      portrait: { naturalWidth: 1400, naturalHeight: 1500 },
      portraitFrame: {
        top: 25, bottom: 1495, headCenter: 700, headWidth: 420,
        shoulderBounds: { left: -410, right: 413 }, bodyBounds: { left: -560, right: 560 },
      },
      scalePercent: 100, xOffsetPercent: 0, yOffsetPercent,
    })
    const lowerMask = gradients.find(({ x1, x2, y1, y2, composite }) =>
      composite === 'destination-in' && x1 === 0 && x2 === 0 && y1 > 500 && y2 > y1)
    assert.ok(lowerMask, 'the portrait has a lower fade mask')
    assert.ok(lowerMask.y1 <= 850, 'the fade begins as the sleeves end, preserving the upper uniform')
    assert.ok(lowerMask.y2 <= 965, 'the uniform is fully transparent before the closing message begins at y=975')
  }
})

test('rank uniform stays fixed while head size and head offsets independently change the face', t => {
  const drawings = []
  const context = new Proxy({
    measureText(text) {
      const width = text.length * fontSize(this.font) * 0.4
      return { width, actualBoundingBoxAscent: 50, actualBoundingBoxDescent: 8, actualBoundingBoxRight: width / 2 }
    },
    drawImage(image, ...bounds) { drawings.push({ image, bounds }) },
    createLinearGradient() { return { addColorStop() {} } },
  }, { get: (target, key) => target[key] ?? (() => {}) })
  const canvas = { width: 0, height: 0, getContext: () => context }
  const priorDocument = globalThis.document
  globalThis.document = { createElement: () => ({ ...canvas }) }
  t.after(() => { globalThis.document = priorDocument })

  const shirt = { naturalWidth: 1400, naturalHeight: 1500 }
  const head = { naturalWidth: 1400, naturalHeight: 1500 }
  const neck = { naturalWidth: 1400, naturalHeight: 1500 }
  const content = {
    track: POSTER_TRACKS[0], name: 'Officer', date: '2026-11-30', school: '', company: '',
    portrait: shirt, uniformHead: head, uniformNeck: neck,
    portraitFrame: { top: 25, bottom: 1495, headCenter: 700, headWidth: 420, uniformChinY: 510,
      shoulderBounds: { left: -410, right: 413 }, bodyBounds: { left: -560, right: 560 } },
    scalePercent: 100, xOffsetPercent: 0, yOffsetPercent: 0,
  }
  const renderAt = overrides => {
    drawings.length = 0
    renderPoster(canvas, { background: {}, closingMessage: { naturalWidth: 850, naturalHeight: 145 } }, { ...content, ...overrides })
    return {
      shirt: drawings.filter(call => call.image === shirt),
      head: drawings.filter(call => call.image === head),
      neck: drawings.filter(call => call.image === neck),
      layerOrder: drawings.map(call => call.image),
    }
  }

  const normal = renderAt({})
  const adjusted = renderAt({ scalePercent: 135, xOffsetPercent: 8, yOffsetPercent: -6 })
  assert.ok(normal.shirt.length > 0, 'uniform garment is rendered')
  assert.deepEqual(adjusted.shirt, normal.shirt, 'uniform placement must not shift when adjusting only the face')
  assert.equal(normal.head.length, 1, 'head is drawn as a separate layer')
  assert.equal(adjusted.head.length, 1)
  assert.equal(normal.neck.length, 1, 'the skin-colored neck moves with the face')
  assert.ok(normal.layerOrder.indexOf(neck) < normal.layerOrder.indexOf(shirt), 'the broad neck backing must remain behind the embroidered collar')
  assert.ok(normal.layerOrder.indexOf(shirt) < normal.layerOrder.indexOf(head), 'only the face follows the head sliders; foreground skin stays with the collar')
  assert.ok(normal.layerOrder.indexOf(shirt) < normal.layerOrder.indexOf(head), 'face stays in front of the collar')
  assert.deepEqual(adjusted.neck[0].bounds, adjusted.head[0].bounds, 'neck and face share the same transform on every slider adjustment')
  assert.ok(adjusted.head[0].bounds[2] > normal.head[0].bounds[2] * 1.3, 'head size slider visibly enlarges face')
  assert.notEqual(adjusted.head[0].bounds[0], normal.head[0].bounds[0], 'horizontal offset moves the head')
  assert.notEqual(adjusted.head[0].bounds[1], normal.head[0].bounds[1], 'vertical offset moves the head')
  const chinY = bounds => bounds[1] + 510 * bounds[3] / 1500
  assert.ok(Math.abs(chinY(adjusted.head[0].bounds) - chinY(normal.head[0].bounds) + 0.06 * 1254) < 1,
    'zoom pivots around the chin, preserving the seal to the collar unless vertical offset is chosen')
})

test('without uniform replacement the full cutout responds to zoom and left/right sliders', t => {
  const drawings = []
  const context = new Proxy({
    measureText(text) {
      const width = text.length * fontSize(this.font) * 0.4
      return { width, actualBoundingBoxAscent: 50, actualBoundingBoxDescent: 8, actualBoundingBoxRight: width / 2 }
    },
    drawImage(image, ...bounds) { drawings.push({ image, bounds }) },
    createLinearGradient() { return { addColorStop() {} } },
  }, { get: (target, key) => target[key] ?? (() => {}) })
  const canvas = { width: 0, height: 0, getContext: () => context }
  const priorDocument = globalThis.document
  globalThis.document = { createElement: () => ({ ...canvas }) }
  t.after(() => { globalThis.document = priorDocument })
  const cutout = { naturalWidth: 900, naturalHeight: 1200 }
  const data = {
    track: POSTER_TRACKS[0], name: 'Officer', date: '2026-11-30', school: '', company: '',
    portrait: cutout, portraitFrame: { top: 80, bottom: 1100, headCenter: 450, headWidth: 420 },
    scalePercent: 100, xOffsetPercent: 0, yOffsetPercent: 0,
  }
  const at = overrides => {
    drawings.length = 0
    renderPoster(canvas, { background: {}, closingMessage: { naturalWidth: 850, naturalHeight: 145 } }, { ...data, ...overrides })
    return drawings.filter(call => call.image === cutout)[0].bounds
  }
  const normal = at({})
  const larger = at({ scalePercent: 140 })
  const left = at({ xOffsetPercent: -16 })
  const right = at({ xOffsetPercent: 16 })
  const renderedWidth = bounds => bounds.length === 8 ? bounds[6] : bounds[2]
  const renderedLeft = bounds => bounds.length === 8 ? bounds[4] : bounds[0]
  assert.ok(renderedWidth(larger) >= renderedWidth(normal) * 1.3, 'the unmodified cutout can grow visibly')
  assert.ok(renderedLeft(left) < renderedLeft(normal) - 75, 'moving left does not silently clamp')
  assert.ok(renderedLeft(right) > renderedLeft(normal) + 75, 'moving right does not silently clamp')
})
