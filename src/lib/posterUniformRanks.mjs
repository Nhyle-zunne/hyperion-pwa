const ranks = Object.freeze({
  oic_nw: { bars: 2, emblem: 'anchor' },
  gmdss: { bars: 2, emblem: 'anchor' },
  oic_ew: { bars: 2, emblem: 'propeller' },
  master_mariner: { bars: 4, emblem: 'anchor' },
  chief_mate: { bars: 3, emblem: 'anchor' },
  chief_engineer: { bars: 4, emblem: 'propeller' },
  first_engineer: { bars: 3, emblem: 'propeller' },
  second_engineer: { bars: 3, emblem: 'propeller' },
})

export function getUniformRank(trackId) {
  const rank = ranks[trackId]
  if (!rank) throw new Error('Unknown licensure track.')
  return rank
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
  const necklineTipY = 308
  const left = Math.max(0, Math.min(chin.x - shirtWidth / 2, canvasWidth - shirtWidth))
  return { left, top: neckEnd - necklineTipY * shirtScale, frontTop: chin.y + 6, neckEnd }
}

// Measured in pixels on maritime-officer-uniform.webp. The local x axis runs
// from the sleeve toward the collar and the y axis crosses the fabric.
const shoulderBoards = [
  { x: 174, y: 219, alongX: 227, alongY: -89, acrossX: 9, acrossY: 51 },
  { x: 1098, y: 220, alongX: -226, alongY: -88, acrossX: -10, acrossY: 50 },
]
export const UNIFORM_BOARD_BOUNDS = Object.freeze({ left: 171, right: 1101 })

function metalGold(ctx, top, bottom) {
  const gold = ctx.createLinearGradient(0, top, 0, bottom)
  gold.addColorStop(0, '#fff0a2')
  gold.addColorStop(0.28, '#dbac4e')
  gold.addColorStop(0.52, '#ffde80')
  gold.addColorStop(1, '#9b661c')
  return gold
}

function drawStripe(ctx, x) {
  const width = 21
  ctx.fillStyle = metalGold(ctx, 0, 52)
  ctx.fillRect(x, 0, width, 52)
  ctx.fillStyle = 'rgba(255, 244, 171, 0.28)'
  for (let thread = x + 2; thread < x + width; thread += 3) {
    ctx.fillRect(thread, 0, 1, 52)
  }
  ctx.fillStyle = 'rgba(106, 68, 17, 0.19)'
  for (let row = 2; row < 52; row += 4) ctx.fillRect(x, row, width, 1)
  ctx.fillStyle = 'rgba(255, 237, 161, 0.45)'
  ctx.fillRect(x, 0, 1.3, 52)
}

function drawButton(ctx) {
  ctx.beginPath()
  ctx.ellipse(217, 27, 11, 10, 0, 0, Math.PI * 2)
  ctx.fillStyle = '#10121a'
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(216, 25, 10, 9, 0, 0, Math.PI * 2)
  ctx.fillStyle = metalGold(ctx, 16, 34)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(216, 25, 7, 6, 0, 0, Math.PI * 2)
  ctx.strokeStyle = '#9b661c'
  ctx.lineWidth = 1
  ctx.stroke()
}

function drawCrossedAnchors(ctx) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const angle of [-0.65, 0.65]) {
    ctx.save()
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.arc(0, -13, 2.3, 0, Math.PI * 2)
    ctx.moveTo(0, -10.5)
    ctx.lineTo(0, 12)
    ctx.moveTo(-5, -5)
    ctx.lineTo(5, -5)
    ctx.moveTo(-9, 4)
    ctx.quadraticCurveTo(-8, 12, 0, 13)
    ctx.quadraticCurveTo(8, 12, 9, 4)
    ctx.strokeStyle = '#78501e'
    ctx.lineWidth = 5
    ctx.stroke()
    ctx.strokeStyle = metalGold(ctx, -15, 15)
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.restore()
  }
}

function drawPropeller(ctx) {
  for (let blade = 0; blade < 3; blade++) {
    ctx.save()
    ctx.rotate(blade * Math.PI * 2 / 3)
    ctx.beginPath()
    ctx.moveTo(-2, -2)
    ctx.bezierCurveTo(-15, -10, -8, -19, 1, -18)
    ctx.bezierCurveTo(11, -17, 10, -8, 3, -2)
    ctx.closePath()
    ctx.fillStyle = metalGold(ctx, -18, -2)
    ctx.fill()
    ctx.strokeStyle = '#946627'
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.restore()
  }
  ctx.beginPath()
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2)
  ctx.fillStyle = '#ffe08b'
  ctx.fill()
  ctx.strokeStyle = '#946627'
  ctx.lineWidth = 1
  ctx.stroke()
}

export function drawUniformInsignia(ctx, trackId) {
  const { bars, emblem } = getUniformRank(trackId)
  for (const board of shoulderBoards) {
    ctx.save()
    ctx.transform(board.alongX / 240, board.alongY / 240, board.acrossX / 52, board.acrossY / 52, board.x, board.y)
    // Follow the fabric edges and keep paint off the stitched perimeter.
    ctx.beginPath()
    ctx.moveTo(3, 2)
    ctx.lineTo(225, 2)
    ctx.quadraticCurveTo(237, 2, 238, 14)
    ctx.lineTo(234, 40)
    ctx.quadraticCurveTo(231, 49, 218, 49)
    ctx.lineTo(3, 49)
    ctx.closePath()
    ctx.clip()

    for (let index = 0; index < bars; index++) drawStripe(ctx, 10 + index * 27)
    drawButton(ctx)
    ctx.translate(165, 25)
    if (emblem === 'anchor') drawCrossedAnchors(ctx)
    else drawPropeller(ctx)
    ctx.restore()
  }
}
