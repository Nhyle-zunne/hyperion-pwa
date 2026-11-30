import { GROUP_POSTER_HEIGHT, GROUP_POSTER_WIDTH, formatGroupPosterMonth, formatGroupPasserDate, layoutGroupPoster } from './groupPosterLayout.mjs'
import { POSTER_TRACKS } from './posterTracks.mjs'

export type GroupPosterPasser = {
  name: string
  trackId: string
  date: string
  photo: HTMLImageElement | null
}

export function loadGroupPosterArtwork(): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const logo = new Image()
    logo.onload = () => resolve(logo)
    logo.onerror = () => reject(new Error('Could not load the Hyperion logo. Reopen this page and try again.'))
    logo.src = '/logo.png'
  })
}

function goldGradient(ctx: CanvasRenderingContext2D, top: number, bottom: number) {
  const gradient = ctx.createLinearGradient(0, top, 0, bottom)
  gradient.addColorStop(0, '#f8e39a')
  gradient.addColorStop(0.35, '#e8ad36')
  gradient.addColorStop(0.7, '#ac6715')
  gradient.addColorStop(1, '#f6cd68')
  return gradient
}

function centeredText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, maxWidth: number, color: string, family = 'Arial, sans-serif', weight = '700') {
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  let fontSize = size
  do {
    ctx.font = `${weight} ${fontSize}px ${family}`
    if (ctx.measureText(text).width <= maxWidth || fontSize <= 12) break
    fontSize -= 1
  } while (fontSize > 12)
  ctx.fillText(text, x, y, maxWidth)
}

function drawMaritimeBackground(ctx: CanvasRenderingContext2D) {
  const base = ctx.createLinearGradient(0, 0, GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT)
  base.addColorStop(0, '#082e59')
  base.addColorStop(0.45, '#03152f')
  base.addColorStop(1, '#0a3969')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT)

  // Thin nautical contours add texture without competing with the candidates.
  ctx.lineWidth = 2
  for (let row = 0; row < 15; row++) {
    const y = 110 + row * 205
    ctx.beginPath()
    ctx.moveTo(-100, y)
    ctx.quadraticCurveTo(550, y - 130, 1100, y + 34)
    ctx.quadraticCurveTo(1700, y + 180, 2500, y - 100)
    ctx.strokeStyle = 'rgba(76, 158, 211, 0.12)'
    ctx.stroke()
  }

  const corners = [
    [[0, 0], [450, 0], [0, 450]],
    [[GROUP_POSTER_WIDTH, 0], [GROUP_POSTER_WIDTH - 450, 0], [GROUP_POSTER_WIDTH, 450]],
    [[0, GROUP_POSTER_HEIGHT], [450, GROUP_POSTER_HEIGHT], [0, GROUP_POSTER_HEIGHT - 450]],
    [[GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT], [GROUP_POSTER_WIDTH - 450, GROUP_POSTER_HEIGHT], [GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT - 450]],
  ]
  ctx.fillStyle = goldGradient(ctx, 0, GROUP_POSTER_HEIGHT)
  for (const points of corners) {
    ctx.beginPath()
    ctx.moveTo(points[0][0], points[0][1])
    ctx.lineTo(points[1][0], points[1][1])
    ctx.lineTo(points[2][0], points[2][1])
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#061d3c'
  for (const points of corners) {
    const center = points[0]
    ctx.beginPath()
    ctx.moveTo(center[0], center[1])
    ctx.lineTo(center[0] + (points[1][0] - center[0]) * 0.83, center[1] + (points[1][1] - center[1]) * 0.83)
    ctx.lineTo(center[0] + (points[2][0] - center[0]) * 0.83, center[1] + (points[2][1] - center[1]) * 0.83)
    ctx.closePath()
    ctx.fill()
  }
}

function drawCompass(ctx: CanvasRenderingContext2D) {
  const centerX = 2190
  const centerY = 186
  ctx.strokeStyle = '#e7bc62'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(centerX, centerY, 88, 0, Math.PI * 2)
  ctx.stroke()
  for (let point = 0; point < 8; point++) {
    const angle = point * Math.PI / 4
    const x = Math.sin(angle)
    const y = -Math.cos(angle)
    ctx.beginPath()
    ctx.moveTo(centerX - x * 15, centerY - y * 15)
    ctx.lineTo(centerX + x * 78, centerY + y * 78)
    ctx.stroke()
  }
  centeredText(ctx, 'N', centerX, centerY - 105, 31, 42, '#fff4cd', 'Georgia, serif')
  centeredText(ctx, 'S', centerX, centerY + 127, 31, 42, '#fff4cd', 'Georgia, serif')
  centeredText(ctx, 'E', centerX + 118, centerY + 10, 31, 42, '#fff4cd', 'Georgia, serif')
  centeredText(ctx, 'W', centerX - 118, centerY + 10, 31, 42, '#fff4cd', 'Georgia, serif')
}

function drawHeader(ctx: CanvasRenderingContext2D, logo: HTMLImageElement, month: string) {
  drawCompass(ctx)
  ctx.drawImage(logo, 1110, 28, 180, 180)
  centeredText(ctx, 'HYPERION', 1200, 282, 106, 1500, '#f7c14d', 'Georgia, serif')
  centeredText(ctx, 'Learning shouldn’t be a luxury.', 1200, 334, 40, 1100, '#eef2fa', 'Georgia, serif', 'italic')
  ctx.fillStyle = goldGradient(ctx, 354, 360)
  ctx.fillRect(490, 355, 1420, 6)
  centeredText(ctx, 'PROUD PASSERS', 1200, 474, 145, 1980, '#ffd675', 'Georgia, serif')
  centeredText(ctx, '★', 345, 463, 96, 120, '#f8c967', 'Georgia, serif')
  centeredText(ctx, '★', 2055, 463, 96, 120, '#f8c967', 'Georgia, serif')
  centeredText(ctx, `${formatGroupPosterMonth(month)} LICENSURE EXAMINATIONS`, 1200, 548, 54, 2040, '#fff', 'Arial, sans-serif')
  ctx.fillStyle = goldGradient(ctx, 578, 656)
  ctx.fillRect(490, 580, 1420, 76)
  centeredText(ctx, 'MARITIME OFFICERS', 1200, 638, 62, 1350, '#061a37', 'Arial, sans-serif')
}

function drawContainedPhoto(ctx: CanvasRenderingContext2D, photo: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const naturalWidth = photo.naturalWidth
  const naturalHeight = photo.naturalHeight
  if (naturalWidth <= 0 || naturalHeight <= 0) return
  const scale = Math.min(width / naturalWidth, height / naturalHeight)
  const drawWidth = naturalWidth * scale
  const drawHeight = naturalHeight * scale
  ctx.drawImage(photo, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight)
}

function drawCandidateCard(ctx: CanvasRenderingContext2D, passer: GroupPosterPasser, bounds: { x: number; y: number; width: number; height: number }) {
  const { x, y, width, height } = bounds
  const headerHeight = Math.max(28, Math.min(65, height * 0.1))
  const infoHeight = Math.max(72, Math.min(156, height * 0.28))
  const photoTop = y + headerHeight
  const photoHeight = height - headerHeight - infoHeight

  ctx.fillStyle = '#f9f9f7'
  ctx.fillRect(x, y, width, height)
  ctx.fillStyle = goldGradient(ctx, y, y + headerHeight)
  ctx.fillRect(x, y, width, headerHeight)
  centeredText(ctx, 'CONGRATULATIONS!', x + width / 2, y + headerHeight * 0.71,
    Math.min(39, width * 0.092), width - 14, '#0b2041', 'Georgia, serif')

  ctx.fillStyle = '#f6f6f3'
  ctx.fillRect(x + 5, photoTop, width - 10, photoHeight)
  if (passer.photo) {
    drawContainedPhoto(ctx, passer.photo, x + 5, photoTop + 4, width - 10, photoHeight - 8)
  } else {
    centeredText(ctx, 'UPLOAD PHOTO', x + width / 2, photoTop + photoHeight / 2,
      Math.min(28, width * 0.09), width - 16, '#6e7990')
  }

  const infoY = y + height - infoHeight
  ctx.fillStyle = '#071f42'
  ctx.fillRect(x + 3, infoY, width - 6, infoHeight - 3)
  ctx.fillStyle = '#d6a342'
  ctx.fillRect(x + 3, infoY, width - 6, 4)
  const name = passer.name.trim().toUpperCase() || 'PASSER NAME'
  const track = POSTER_TRACKS.find(option => option.id === passer.trackId)
  const trackLabel = passer.trackId === 'gmdss' ? 'GMDSS GOC' : (track?.label || 'LICENSURE EXAMINATION')
  const date = formatGroupPasserDate(passer.date) || 'EXAMINATION DATE'
  centeredText(ctx, name, x + width / 2, infoY + infoHeight * 0.35,
    Math.min(40, width * 0.11), width - 15, '#fff', 'Arial, sans-serif')
  centeredText(ctx, date, x + width / 2, infoY + infoHeight * 0.64,
    Math.min(32, width * 0.088), width - 15, '#e6eaf1', 'Arial, sans-serif', '400')
  centeredText(ctx, trackLabel, x + width / 2, infoY + infoHeight * 0.9,
    Math.min(34, width * 0.09), width - 15, '#f9d376', 'Arial, sans-serif')

  ctx.strokeStyle = '#f9ce69'
  ctx.lineWidth = Math.max(2, Math.min(7, width * 0.016))
  ctx.strokeRect(x + 2, y + 2, width - 4, height - 4)
}

function drawFooter(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = goldGradient(ctx, 2640, 2650)
  ctx.fillRect(300, 2652, 1800, 5)
  centeredText(ctx, 'We are so proud of you!', 1200, 2748, 80, 1600, '#fff7dc', 'Georgia, serif', 'italic')
  centeredText(ctx, 'TO GOD BE ALL THE GLORY!', 1200, 2845, 81, 1900, '#f6c45a', 'Georgia, serif')
  ctx.fillStyle = '#07172f'
  ctx.fillRect(280, 2880, 1840, 83)
  centeredText(ctx, '@HyperionMaritime', 770, 2940, 40, 840, '#fff', 'Arial, sans-serif')
  centeredText(ctx, 'HyperionMaritime.org', 1650, 2940, 40, 840, '#fff', 'Arial, sans-serif')
}

export function renderGroupPoster(canvas: HTMLCanvasElement, logo: HTMLImageElement, month: string, passers: GroupPosterPasser[]) {
  if (!formatGroupPosterMonth(month)) throw new Error('Choose a valid examination month.')
  const layout = layoutGroupPoster(passers.length)
  canvas.width = GROUP_POSTER_WIDTH
  canvas.height = GROUP_POSTER_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable in this browser.')

  drawMaritimeBackground(ctx)
  drawHeader(ctx, logo, month)
  passers.forEach((passer, index) => drawCandidateCard(ctx, passer, layout.cards[index]))
  drawFooter(ctx)
}
