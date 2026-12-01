const rankPhotos = Object.freeze({
  oic_nw: 'oicnw',
  gmdss: 'oicnw',
  oic_ew: 'oicew',
  master_mariner: 'capt',
  chief_mate: 'cm',
  chief_engineer: 'ce',
  first_engineer: '2e',
  second_engineer: '2e',
})

const photoUrl = photo => `/posters/shoulder-boards/${photo}.webp`
export const uniformBoardPhotoUrls = [...new Set(Object.values(rankPhotos))].map(photoUrl)

export function getUniformBoardPhoto(trackId) {
  if (!Object.prototype.hasOwnProperty.call(rankPhotos, trackId)) throw new Error('Unknown licensure track.')
  return photoUrl(rankPhotos[trackId])
}

export function uniformHeadPlacement(frame) {
  if (!Number.isFinite(frame.headWidth) || frame.headWidth <= 0 || !Number.isFinite(frame.headCenter) || !Number.isFinite(frame.top)) {
    throw new Error('Invalid head size for the uniform.')
  }
  const scale = 420 / frame.headWidth
  return { scale, headTop: 25, headCenter: 700, left: 700 - frame.headCenter * scale, top: 25 - frame.top * scale }
}

export const DEFAULT_HEAD_CUTOUT_INTENSITY = 50

export function uniformHeadCrop(jaw, center, intensity = DEFAULT_HEAD_CUTOUT_INTENSITY) {
  const percent = Number.isFinite(intensity) ? Math.max(0, Math.min(100, intensity)) : DEFAULT_HEAD_CUTOUT_INTENSITY
  const adjustment = (percent - DEFAULT_HEAD_CUTOUT_INTENSITY) / 50
  const earBottomRatio = 0.5 - 0.27 * adjustment
  const taperEndRatio = 0.84 - 0.13 * adjustment
  const chinIndex = 10
  const chin = jaw[chinIndex]
  const margin = 350
  const left = center - margin
  const right = center + margin
  // Face landmarks follow the cheeks, inside the ears. Let the existing
  // background mask define the entire upper silhouette until the lower jaw.
  const outline = jaw.map((point, index) => {
    if (index === chinIndex) return chin
    const onLeft = index < chinIndex
    const cheekTop = jaw[onLeft ? 0 : jaw.length - 1].y
    const earBottom = cheekTop + (chin.y - cheekTop) * earBottomRatio
    const taperEnd = cheekTop + (chin.y - cheekTop) * taperEndRatio
    const keepEar = Math.max(0, Math.min(1, (taperEnd - point.y) / Math.max(1, taperEnd - earBottom)))
    const cheekX = chin.x + (point.x - chin.x) * 1.08
    return { x: cheekX + ((onLeft ? left : right) - cheekX) * keepEar, y: point.y }
  })
  return [{ x: left, y: 0 }, ...outline, { x: right, y: 0 }]
}

export function sizedUniformHead(chin, headTop, sizePercent, xOffsetPercent = 0, yOffsetPercent = 0) {
  const scale = Number.isFinite(sizePercent) ? Math.max(70, Math.min(140, sizePercent)) / 100 : 1
  const baseX = chin.x * (1 - scale)
  const baseY = chin.y * (1 - scale)
  // Keep the chin fixed to the collar and make room at the top for a larger head.
  const topPadding = Math.max(0, Math.ceil(headTop * (1 - scale) - baseY))
  // Same percentage limits as the Individual editor; the dress uniform stays fixed.
  const x = baseX + Math.max(-2, Math.min(2, Number.isFinite(xOffsetPercent) ? xOffsetPercent : 0)) * 14
  const y = baseY + Math.max(-2, Math.min(1, Number.isFinite(yOffsetPercent) ? yOffsetPercent : 0)) * 14
  return { scale, x, y, topPadding }
}

export function uniformCollarPlacement(chin, shirtScale, canvasWidth, shirtWidth) {
  const neckEnd = chin.y + 53
  // Leave a short visible preset neck between the adjustable face and collar.
  const necklineTipY = 100
  const left = Math.max(0, Math.min(chin.x - shirtWidth / 2, canvasWidth - shirtWidth))
  return { left, top: chin.y - necklineTipY * shirtScale, frontTop: chin.y, neckEnd }
}

// Measured in pixels on maritime-officer-dress-uniform.webp. The local x axis runs
// from the sleeve toward the collar and the y axis crosses the fabric.
const shoulderBoards = [
  { x: 167, y: 181, alongX: 248, alongY: -86, acrossX: 13, acrossY: 63 },
  { x: 1101, y: 181, alongX: -248, alongY: -86, acrossX: -13, acrossY: 63 },
]
export const UNIFORM_BOARD_BOUNDS = Object.freeze({ left: 167, right: 1101 })

/** Clear the gray mannequin insert inside the tunic's neckline (source pixels). */
export function clearUniformNeckInset(ctx) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  ctx.moveTo(550, -5)
  ctx.bezierCurveTo(502, -5, 479, 43, 516, 77)
  ctx.bezierCurveTo(546, 99, 584, 106, 634, 108)
  ctx.bezierCurveTo(683, 106, 724, 99, 752, 77)
  ctx.bezierCurveTo(789, 43, 767, -5, 718, -5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

const DEFAULT_NECK_TONE = Object.freeze({ r: 190, g: 130, b: 103 })

/** Match the preset neck's color to the face without stretching any face pixels. */
export function sampleUniformNeckTone(ctx, chin) {
  const pixels = ctx.getImageData(Math.round(chin.x) - 8, Math.round(chin.y) - 52, 16, 16).data
  let r = 0; let g = 0; let b = 0; let count = 0
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] < 200) continue
    r += pixels[index]; g += pixels[index + 1]; b += pixels[index + 2]; count++
  }
  return count ? { r: Math.round(r / count), g: Math.round(g / count), b: Math.round(b / count) } : DEFAULT_NECK_TONE
}

/** A fixed neck inside the tunic, shaded and always behind its standing collar. */
export function drawPresetUniformNeck(ctx, tone) {
  const shade = brightness => `rgb(${[tone.r, tone.g, tone.b].map(value => Math.max(0, Math.min(255, Math.round(value * brightness)))).join(', ')})`
  ctx.save()
  ctx.globalCompositeOperation = 'destination-over'
  ctx.beginPath()
  ctx.moveTo(522, -42)
  ctx.bezierCurveTo(495, -14, 490, 60, 498, 108)
  ctx.bezierCurveTo(504, 157, 513, 191, 525, 210)
  ctx.bezierCurveTo(588, 226, 683, 226, 743, 210)
  ctx.bezierCurveTo(755, 191, 764, 157, 770, 108)
  ctx.bezierCurveTo(778, 60, 773, -14, 746, -42)
  ctx.closePath()
  ctx.clip()
  const gradient = ctx.createLinearGradient(495, 0, 775, 0)
  gradient.addColorStop(0, shade(0.76))
  gradient.addColorStop(0.2, shade(0.93))
  gradient.addColorStop(0.52, shade(1.05))
  gradient.addColorStop(0.82, shade(0.94))
  gradient.addColorStop(1, shade(0.74))
  // Subtle shade immediately under the chin makes the preset meet the face.
  const shadow = ctx.createLinearGradient(0, 5, 0, 120)
  shadow.addColorStop(0, 'rgba(62, 31, 20, 0.22)')
  shadow.addColorStop(0.32, 'rgba(62, 31, 20, 0.05)')
  shadow.addColorStop(1, 'rgba(62, 31, 20, 0)')
  ctx.fillStyle = shadow
  ctx.fillRect(485, -44, 300, 280)
  ctx.fillStyle = gradient
  ctx.fillRect(485, -44, 300, 280)
  ctx.restore()
}

export function drawUniformInsignia(ctx, photo) {
  const photoHeight = photo.naturalHeight / 2
  for (const [index, board] of shoulderBoards.entries()) {
    ctx.save()
    ctx.transform(board.alongX / 240, board.alongY / 240, board.acrossX / 52, board.acrossY / 52, board.x, board.y)
    // Preserve the template’s existing stitched perimeter around the photo.
    ctx.beginPath()
    ctx.moveTo(3, 2)
    ctx.lineTo(225, 2)
    ctx.quadraticCurveTo(237, 2, 238, 14)
    ctx.lineTo(234, 40)
    ctx.quadraticCurveTo(231, 49, 218, 49)
    ctx.lineTo(3, 49)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(photo, 0, photoHeight * index, photo.naturalWidth, photoHeight, 0, 0, 240, 52)
    ctx.restore()
  }
}
