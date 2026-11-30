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
  // The upright dress collar meets the jaw at its front rim, with the
  // shirt fully covering the neck below it.
  const necklineTipY = 145
  const left = Math.max(0, Math.min(chin.x - shirtWidth / 2, canvasWidth - shirtWidth))
  return { left, top: chin.y - necklineTipY * shirtScale, frontTop: chin.y, neckEnd }
}

// Measured in pixels on maritime-officer-dress-uniform.webp. The local x axis runs
// from the sleeve toward the collar and the y axis crosses the fabric.
const shoulderBoards = [
  { x: 174, y: 219, alongX: 227, alongY: -89, acrossX: 9, acrossY: 51 },
  { x: 1098, y: 220, alongX: -226, alongY: -88, acrossX: -10, acrossY: 50 },
]
export const UNIFORM_BOARD_BOUNDS = Object.freeze({ left: 171, right: 1101 })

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
