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

function drawAnchor(ctx) {
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(0, -17, 5, 0, Math.PI * 2)
  ctx.moveTo(0, -12)
  ctx.lineTo(0, 22)
  ctx.moveTo(-10, -3)
  ctx.lineTo(10, -3)
  ctx.moveTo(-16, 9)
  ctx.lineTo(-16, 17)
  ctx.quadraticCurveTo(0, 32, 16, 17)
  ctx.lineTo(16, 9)
  ctx.stroke()
}

function drawPropeller(ctx) {
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, 0, 5, 0, Math.PI * 2)
  ctx.stroke()
  for (let i = 0; i < 3; i++) {
    ctx.save()
    ctx.rotate(i * Math.PI * 2 / 3)
    ctx.beginPath()
    ctx.moveTo(-5, -5)
    ctx.quadraticCurveTo(-15, -25, 0, -28)
    ctx.quadraticCurveTo(18, -22, 5, -5)
    ctx.fill()
    ctx.restore()
  }
}

// Coordinates match the two blank shoulder boards of the local uniform artwork.
export function drawUniformInsignia(ctx, trackId) {
  const { bars, emblem } = getUniformRank(trackId)
  ctx.save()
  ctx.strokeStyle = '#e9b94f'
  ctx.fillStyle = '#e9b94f'
  ctx.lineCap = 'round'
  for (const side of [-1, 1]) {
    for (let index = 0; index < bars; index++) {
      const x = 196 + index * 49
      const y = 159 - (x - 196) * 0.17
      const mirror = point => side < 0 ? point : 1268 - point
      ctx.beginPath()
      ctx.moveTo(mirror(x), y)
      ctx.lineTo(mirror(x + 12), y + 58)
      ctx.lineWidth = 8
      ctx.stroke()
    }
    ctx.save()
    ctx.translate(side < 0 ? 409 : 1268 - 409, 166)
    ctx.rotate(side < 0 ? -0.17 : 0.17)
    if (emblem === 'anchor') drawAnchor(ctx)
    else drawPropeller(ctx)
    ctx.restore()
  }
  ctx.restore()
}
