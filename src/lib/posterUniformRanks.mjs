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

export function uniformCollarPlacement(chin, shirtScale, canvasWidth, shirtWidth) {
  const neckEnd = chin.y + 53
  // Lower the collar slightly below the jaw so the candidate's own neck can
  // bridge the opening. The previous 145px anchor hid the neck entirely.
  const necklineTipY = 115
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

/** Retain a wide natural neck behind the upright collar to cover any gaps. */
export function drawUniformNeck(ctx, cutout, placement, jaw) {
  const chin = jaw[10]
  const halfWidth = Math.max(95, Math.min(125, Math.abs(jaw[13].x - jaw[7].x) * 1.05))
  const topHalfWidth = halfWidth * 1.06
  const top = chin.y - 30
  const bottom = chin.y + 53
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(chin.x - topHalfWidth, top)
  ctx.bezierCurveTo(chin.x - topHalfWidth, chin.y + 6, chin.x - halfWidth, chin.y + 20, chin.x - halfWidth, bottom)
  ctx.bezierCurveTo(chin.x, bottom + 7, chin.x + halfWidth, bottom + 7, chin.x + halfWidth, bottom)
  ctx.bezierCurveTo(chin.x + halfWidth, chin.y + 20, chin.x + topHalfWidth, chin.y + 6, chin.x + topHalfWidth, top)
  ctx.closePath()
  ctx.clip()
  // A head-only upload may not contain any neck pixels. Extend a narrow strip
  // of the person's own chin skin beneath the jaw instead of exposing the
  // poster background or substituting a generic skin tone.
  const sourceX = (chin.x - placement.left) / placement.scale
  const sourceY = (chin.y - placement.top) / placement.scale
  const sampleWidth = Math.max(1, Math.min(cutout.naturalWidth, halfWidth * 2 / placement.scale))
  const sampleHeight = Math.max(1, Math.min(cutout.naturalHeight, 24 / placement.scale))
  const sampleLeft = Math.max(0, Math.min(cutout.naturalWidth - sampleWidth, sourceX - sampleWidth / 2))
  const sampleTop = Math.max(0, Math.min(cutout.naturalHeight - sampleHeight, sourceY - sampleHeight - 6 / placement.scale))
  ctx.drawImage(cutout, sampleLeft, sampleTop, sampleWidth, sampleHeight,
    chin.x - halfWidth, chin.y - 10, halfWidth * 2, bottom - chin.y + 10)
  // Where the photo already includes a natural neck it replaces the fallback.
  ctx.drawImage(cutout, placement.left, placement.top,
    cutout.naturalWidth * placement.scale, cutout.naturalHeight * placement.scale)
  ctx.restore()
}

/** Bring only the central neckline over the collar; protect the gold anchors. */
export function drawUniformNeckFront(ctx, neckLayer, jaw) {
  const chin = jaw[10]
  const width = Math.max(122, Math.min(155, Math.abs(jaw[13].x - jaw[7].x) * 1.4))
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(chin.x - width, chin.y - 27)
  ctx.bezierCurveTo(chin.x - width + 5, chin.y - 4, chin.x - 90, chin.y + 1, chin.x - 42, chin.y + 12)
  ctx.bezierCurveTo(chin.x - 28, chin.y + 24, chin.x - 10, chin.y + 29, chin.x, chin.y + 34)
  ctx.bezierCurveTo(chin.x + 10, chin.y + 29, chin.x + 28, chin.y + 24, chin.x + 42, chin.y + 12)
  ctx.bezierCurveTo(chin.x + 90, chin.y + 1, chin.x + width - 5, chin.y - 4, chin.x + width, chin.y - 27)
  ctx.closePath()
  ctx.clip()
  ctx.drawImage(neckLayer, 0, 0)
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
