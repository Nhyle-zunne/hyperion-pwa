import { GROUP_POSTER_HEIGHT, GROUP_POSTER_WIDTH, formatGroupPosterMonth, formatGroupPasserDate, GROUP_HEAD_LIMITS, layoutGroupPoster, type GroupPosterCard } from './groupPosterLayout.mjs'
import { sizedUniformHead } from './posterUniformRanks.mjs'
import { POSTER_TRACKS } from './posterTracks.mjs'

export type GroupPosterPasser = {
  name: string
  trackId: string
  date: string
  photo: HTMLImageElement | null
  uniform?: HTMLImageElement | null
  uniformBody?: HTMLImageElement | null
  uniformHead?: HTMLImageElement | null
  uniformChinX?: number
  uniformChinY?: number
  headSizePercent?: number
  xOffsetPercent?: number
  yOffsetPercent?: number
}

export type GroupPosterArtwork = { background: HTMLImageElement; emblem: CanvasImageSource }

const GROUP_UNIFORM_CROP_SIDE = 1400 * 0.68

function loadArtworkImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const fail = () => {
      clearTimeout(timer)
      reject(new Error('Could not load the group poster artwork.'))
    }
    const timer = window.setTimeout(fail, 15000)
    image.onload = () => {
      clearTimeout(timer)
      resolve(image)
    }
    image.onerror = fail
    image.src = url
  })
}

export async function loadGroupPosterArtwork(): Promise<GroupPosterArtwork> {
  const [background, logo] = await Promise.all([
    loadArtworkImage('/posters/group-maritime-background.webp'),
    loadArtworkImage('/logo.png'),
  ])
  const emblem = document.createElement('canvas')
  emblem.width = logo.naturalWidth
  emblem.height = logo.naturalHeight
  const ctx = emblem.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable in this browser.')
  ctx.drawImage(logo, 0, 0)
  const pixels = ctx.getImageData(0, 0, emblem.width, emblem.height)
  // The official mark uses gold on navy. Isolate the gold for the art plate.
  for (let i = 0; i < pixels.data.length; i += 4) {
    const gold = Math.max(0, Math.min(1, (pixels.data[i] - pixels.data[i + 2] - 18) / 70))
    pixels.data[i + 3] *= gold
  }
  ctx.putImageData(pixels, 0, 0)
  return { background, emblem }
}

function goldGradient(ctx: CanvasRenderingContext2D, top: number, bottom: number) {
  const gradient = ctx.createLinearGradient(0, top, 0, bottom)
  gradient.addColorStop(0, '#fff0ad')
  gradient.addColorStop(0.2, '#edb83f')
  gradient.addColorStop(0.48, '#ffe58c')
  gradient.addColorStop(0.73, '#af6510')
  gradient.addColorStop(1, '#ffce60')
  return gradient
}

function centeredText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number,
  maxWidth: number, color: string | CanvasGradient, font = 'Arial, sans-serif', weight = 'bold', outline?: string,
) {
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `${weight} ${size}px ${font}`
  const textWidth = ctx.measureText(text).width
  if (textWidth > maxWidth) ctx.font = `${weight} ${size * maxWidth / textWidth}px ${font}`
  if (outline) {
    ctx.strokeStyle = outline
    ctx.lineWidth = size * 0.065
    ctx.lineJoin = 'round'
    ctx.strokeText(text, x, y, maxWidth)
  }
  ctx.fillText(text, x, y, maxWidth)
}

function polygon(ctx: CanvasRenderingContext2D, points: [number, number][]) {
  ctx.beginPath()
  ctx.moveTo(...points[0])
  for (const point of points.slice(1)) ctx.lineTo(...point)
  ctx.closePath()
  ctx.fill()
}

function drawHeader(ctx: CanvasRenderingContext2D, emblem: CanvasImageSource, month: string) {
  for (const [text, x, y] of [['N', 2234, 36], ['E', 2382, 204], ['S', 2234, 359], ['W', 2084, 204]] as const) {
    centeredText(ctx, text, x, y, 35, 34, '#f9e8c4', 'Georgia, serif', 'normal')
  }
  ctx.drawImage(emblem, 1010, -31, 380, 380)
  centeredText(ctx, 'HYPERION', 1200, 383, 122, 1500, goldGradient(ctx, 285, 389), 'Arial, sans-serif', '900', '#21140a')
  centeredText(ctx, 'Learning shouldn’t be a luxury.', 1200, 451, 54, 1250, '#eef4ff', 'Arial, sans-serif', 'italic')
  ctx.fillStyle = goldGradient(ctx, 481, 500)
  ctx.fillRect(740, 487, 920, 9)
  polygon(ctx, [[1200, 470], [1220, 492], [1200, 514], [1180, 492]])

  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, .86)'
  ctx.shadowBlur = 24
  ctx.shadowOffsetY = 16
  centeredText(ctx, 'PROUD PASSERS', 1200, 700, 208, 1720, goldGradient(ctx, 542, 700), 'Arial, sans-serif', '900', '#683709')
  centeredText(ctx, '★', 259, 678, 154, 155, goldGradient(ctx, 550, 687), 'Georgia, serif', 'bold', '#5c3009')
  centeredText(ctx, '★', 2141, 678, 154, 155, goldGradient(ctx, 550, 687), 'Georgia, serif', 'bold', '#5c3009')
  ctx.restore()

  centeredText(ctx, `${formatGroupPosterMonth(month)} LICENSURE EXAMINATIONS`, 1200, 805, 79, 2180, '#f8fbff', 'Arial, sans-serif', '900', '#0a1b33')
  ctx.fillStyle = goldGradient(ctx, 843, 1008)
  polygon(ctx, [[534, 850], [1866, 850], [1920, 930], [1866, 1010], [534, 1010], [480, 930]])
  ctx.fillStyle = goldGradient(ctx, 848, 985)
  polygon(ctx, [[552, 867], [1848, 867], [1890, 930], [1848, 993], [552, 993], [510, 930]])
  centeredText(ctx, 'MARITIME OFFICERS', 1200, 973, 112, 1310, '#06182e', 'Arial, sans-serif', '900')
}

function drawSquarePhoto(ctx: CanvasRenderingContext2D, photo: HTMLImageElement, bounds: GroupPosterCard['photo'], isUniform: boolean) {
  const { naturalWidth, naturalHeight } = photo
  // The generated uniform includes the whole torso; frame its face and shoulders like a 2x2 ID photo.
  const side = Math.min(naturalWidth, naturalHeight, isUniform ? Math.round(naturalWidth * 0.68) : Infinity)
  if (side <= 0) return
  // Enlarged heads start near the top even when their uniform image grows taller.
  ctx.drawImage(photo, (naturalWidth - side) / 2, 0, side, side, bounds.x, bounds.y, bounds.width, bounds.height)
}

function groupHeadCrop(chinX: number, chinY: number, sizePercent: number) {
  const base = sizedUniformHead({ x: chinX, y: chinY }, 25, sizePercent)
  const baseHairTop = base.y + base.topPadding + 25 * base.scale
  // Favor a 2x2 head-and-shoulders crop, reserving room above the hair by
  // trimming the unused lower tunic. For unusually tall faces at large sizes,
  // leave the chin and collar inside the square instead of forcing 100px above.
  const hairToChin = (chinY - 25) * base.scale
  const headroom = Math.max(8, Math.min(100, Math.floor(GROUP_UNIFORM_CROP_SIDE - 16 - hairToChin)))
  const cropTop = Math.max(0, Math.floor(baseHairTop - headroom))
  const extraPadding = Math.max(0, Math.ceil(headroom - (baseHairTop - cropTop)))
  const minimumY = Math.max(-6, Math.ceil((8 - (baseHairTop + extraPadding - cropTop)) / 14 * 2) / 2)
  // A fixed-size crop can cut the chin when a tall head is enlarged or
  // moved down. Widen the source square only when needed to fit both ends.
  const side = Math.max(GROUP_UNIFORM_CROP_SIDE, Math.ceil(headroom + hairToChin + GROUP_HEAD_LIMITS.y * 14 + 16))
  return { base, cropTop, padding: base.topPadding + extraPadding, minimumY, side }
}

export function groupHeadDragSourceSide(passer: GroupPosterPasser) {
  if (passer.uniformChinY === undefined) return GROUP_UNIFORM_CROP_SIDE
  return groupHeadCrop(passer.uniformChinX ?? 700, passer.uniformChinY, passer.headSizePercent ?? 100).side
}

export function minimumGroupHeadYPercent(chinY: number | undefined, sizePercent = 100, chinX = 700) {
  if (!Number.isFinite(chinY)) return -6
  return groupHeadCrop(chinX, chinY!, sizePercent).minimumY
}

function drawAdjustableUniform(ctx: CanvasRenderingContext2D, passer: GroupPosterPasser, bounds: GroupPosterCard['photo']) {
  const body = passer.uniformBody!
  const head = passer.uniformHead!
  const { base, cropTop, padding, minimumY, side } = groupHeadCrop(passer.uniformChinX ?? 700, passer.uniformChinY!, passer.headSizePercent ?? 100)
  const ratio = bounds.width / side
  const sourceX = (body.naturalWidth - side) / 2
  const moveX = Math.max(-8, Math.min(8, passer.xOffsetPercent ?? 0)) * 14
  // At the top edge, cap the face's motion instead of moving the uniform with it.
  const moveY = Math.max(minimumY, Math.min(GROUP_HEAD_LIMITS.y, passer.yOffsetPercent ?? 0)) * 14

  ctx.save()
  ctx.beginPath()
  ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height)
  ctx.clip()
  ctx.drawImage(body, bounds.x - sourceX * ratio, bounds.y + (padding - cropTop) * ratio,
    body.naturalWidth * ratio, body.naturalHeight * ratio)
  ctx.drawImage(head, bounds.x + (base.x + moveX - sourceX) * ratio,
    bounds.y + (base.y + moveY + padding - cropTop) * ratio,
    head.naturalWidth * base.scale * ratio, head.naturalHeight * base.scale * ratio)
  ctx.restore()
}

function drawCardFrame(ctx: CanvasRenderingContext2D, { x, y, width, height }: GroupPosterCard) {
  const edge = width * 0.02
  const corner = width * 0.13
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, .78)'
  ctx.shadowBlur = edge * 2
  ctx.shadowOffsetY = edge
  ctx.fillStyle = goldGradient(ctx, y, y + height)
  ctx.fillRect(x, y, width, height)
  ctx.restore()

  ctx.fillStyle = '#071c37'
  ctx.fillRect(x + edge, y + edge, width - 2 * edge, height - 2 * edge)
  ctx.strokeStyle = '#ba8332'
  ctx.lineWidth = Math.max(1, edge * 0.25)
  ctx.strokeRect(x + edge, y + edge, width - 2 * edge, height - 2 * edge)
  for (const [cx, cy, sx, sy] of [
    [x, y, 1, 1], [x + width, y, -1, 1],
    [x, y + height, 1, -1], [x + width, y + height, -1, -1],
  ]) {
    ctx.fillStyle = goldGradient(ctx, cy - corner, cy + corner)
    polygon(ctx, [[cx, cy], [cx + sx * corner, cy], [cx + sx * edge, cy + sy * corner], [cx, cy + sy * corner]])
  }
}

function groupTrackLabel(trackId: string) {
  const track = POSTER_TRACKS.find(option => option.id === trackId)
  if (!track) return 'LICENSURE EXAMINATION'
  if (trackId === 'gmdss') return track.label
  if (trackId === 'oic_nw') return 'DECK (OIC-NW)'
  if (trackId === 'oic_ew') return 'ENGINE (OIC-EW)'
  const category = ['master_mariner', 'chief_mate'].includes(trackId) ? 'DECK MANAGEMENT' : 'ENGINE MANAGEMENT'
  return `${category} · ${track.label}`
}

function drawCandidateCard(ctx: CanvasRenderingContext2D, passer: GroupPosterPasser, card: GroupPosterCard) {
  const { x, y, width, height, photo } = card
  const center = x + width / 2
  const infoY = photo.y + photo.height
  const infoHeight = y + height - infoY
  drawCardFrame(ctx, card)

  ctx.fillStyle = '#fff'
  ctx.fillRect(photo.x, photo.y, photo.width, photo.height)
  if (passer.photo && passer.photo === passer.uniform && passer.uniformBody && passer.uniformHead && Number.isFinite(passer.uniformChinY)) {
    drawAdjustableUniform(ctx, passer, photo)
  } else if (passer.photo) drawSquarePhoto(ctx, passer.photo, photo, passer.photo === passer.uniform)
  else centeredText(ctx, 'UPLOAD PHOTO', center, photo.y + photo.height * 0.51, Math.min(36, width * 0.065), photo.width, '#6f7c91')

  ctx.strokeStyle = 'rgba(159, 110, 42, .42)'
  ctx.lineWidth = Math.max(1, width * 0.004)
  ctx.strokeRect(photo.x, photo.y, photo.width, photo.height)
  ctx.fillStyle = goldGradient(ctx, infoY, infoY + 9)
  ctx.fillRect(photo.x, infoY, photo.width, width * 0.009)
  const name = passer.name.trim().toUpperCase() || 'PASSER NAME'
  const date = formatGroupPasserDate(passer.date) || 'EXAMINATION DATE'
  centeredText(ctx, name, center, infoY + infoHeight * 0.32, width * 0.082, photo.width, '#fff', 'Arial Narrow, Arial, sans-serif')
  centeredText(ctx, date, center, infoY + infoHeight * 0.61, width * 0.066, photo.width, '#e9eef9', 'Arial, sans-serif', 'normal')
  centeredText(ctx, groupTrackLabel(passer.trackId), center, infoY + infoHeight * 0.86, width * 0.065, width * 0.75, '#f8e3a9')
}

function drawFooter(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = goldGradient(ctx, 3250, 3280)
  polygon(ctx, [[510, 3262], [643, 3257], [643, 3273]])
  polygon(ctx, [[1890, 3262], [1757, 3257], [1757, 3273]])
  centeredText(ctx, 'We are so proud of you!', 1200, 3310, 135, 1450, '#fff9e9', 'Allura, "Segoe Script", "Brush Script MT", Georgia, serif', 'normal')
  centeredText(ctx, 'TO GOD BE ALL THE GLORY!', 1200, 3416, 88, 1810, goldGradient(ctx, 3345, 3416), 'Arial, sans-serif', '900', '#422507')
  ctx.fillStyle = 'rgba(1, 12, 28, 0.84)'
  ctx.fillRect(465, 3446, 1470, 103)
  ctx.fillStyle = '#f5f8fe'
  ctx.beginPath()
  ctx.arc(614, 3497, 31, 0, Math.PI * 2)
  ctx.fill()
  centeredText(ctx, 'f', 614, 3521, 59, 66, '#07192e')
  ctx.strokeStyle = '#f5f8fe'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(1260, 3497, 29, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(1260, 3497, 12, 29, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(1233, 3497)
  ctx.lineTo(1287, 3497)
  ctx.stroke()
  centeredText(ctx, '@HyperionMaritime', 885, 3513, 48, 470, '#f5f8fe', 'Arial, sans-serif', 'normal')
  centeredText(ctx, 'HyperionMaritime.org', 1547, 3513, 48, 470, '#f5f8fe', 'Arial, sans-serif', 'normal')
  centeredText(ctx, 'Accessible Offline · Comprehensive · Updated', 1200, 3580, 39, 1630, '#c6d4e5', 'Arial, sans-serif', 'normal')
}

export function renderGroupPoster(canvas: HTMLCanvasElement, artwork: GroupPosterArtwork, month: string, passers: GroupPosterPasser[]) {
  if (!formatGroupPosterMonth(month)) throw new Error('Choose a valid examination month.')
  const layout = layoutGroupPoster(passers.length)
  canvas.width = GROUP_POSTER_WIDTH
  canvas.height = GROUP_POSTER_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable in this browser.')

  ctx.drawImage(artwork.background, 0, 0, GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT)
  drawHeader(ctx, artwork.emblem, month)
  passers.forEach((passer, index) => drawCandidateCard(ctx, passer, layout.cards[index]))
  drawFooter(ctx)
}
