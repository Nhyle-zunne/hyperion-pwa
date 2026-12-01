import type { PortraitFrame } from './posterAlpha.mjs'
import { locatePortraitJaw } from './posterPortrait'
import { clearUniformNeckInset, DEFAULT_HEAD_CUTOUT_INTENSITY, drawPresetUniformNeck, drawUniformInsignia, getUniformBoardPhoto, sampleUniformNeckTone, sizedUniformHead, UNIFORM_BOARD_BOUNDS, uniformCollarPlacement, uniformHeadCrop, uniformHeadPlacement } from './posterUniformRanks.mjs'

const UNIFORM_URL = '/posters/maritime-officer-dress-uniform.webp'
const CANVAS_WIDTH = 1400
const CANVAS_HEIGHT = 1500
const UNIFORM_WIDTH = 1120

const uniformImages = new Map<string, Promise<HTMLImageElement>>()

function loadUniformImage(url: string) {
  const existing = uniformImages.get(url)
  if (existing) return existing
  const loading = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The uniform artwork is unavailable. Reopen the poster editor to reload it.'))
    image.src = url
  }).catch(error => {
    uniformImages.delete(url)
    throw error
  })
  uniformImages.set(url, loading)
  return loading
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not prepare the uniform portrait.')), 'image/png')
  })
}

/** Crop the source to the head; the neck is already part of the tunic. */
function drawHead(
  ctx: CanvasRenderingContext2D, cutout: HTMLImageElement,
  placement: ReturnType<typeof uniformHeadPlacement>, jaw: { x: number; y: number }[], intensity: number,
) {
  const [first, ...outline] = uniformHeadCrop(jaw, placement.headCenter, intensity)
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(first.x, first.y)
  for (const point of outline) ctx.lineTo(point.x, point.y)
  ctx.closePath()
  ctx.clip()
  ctx.drawImage(cutout, placement.left, placement.top,
    cutout.naturalWidth * placement.scale, cutout.naturalHeight * placement.scale)
  ctx.restore()
}

export async function composeUniformPortrait(
  cutout: HTMLImageElement, frame: PortraitFrame, trackId: string, intensity = DEFAULT_HEAD_CUTOUT_INTENSITY, headSizePercent = 100,
  xOffsetPercent = 0, yOffsetPercent = 0,
) {
  const [uniform, boardPhoto, sourceJaw] = await Promise.all([
    loadUniformImage(UNIFORM_URL),
    loadUniformImage(getUniformBoardPhoto(trackId)), frame.sourceJaw ?? locatePortraitJaw(cutout),
  ])
  const placement = uniformHeadPlacement(frame)
  const jaw = sourceJaw.map(point => ({
    x: placement.left + point.x * placement.scale,
    y: placement.top + point.y * placement.scale,
  }))
  const chin = jaw[10]
  const { scale, x, y, topPadding } = sizedUniformHead(chin, placement.headTop, headSizePercent, xOffsetPercent, yOffsetPercent)
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_WIDTH
  canvas.height = CANVAS_HEIGHT + topPadding
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable for portrait processing.')

  const headLayer = document.createElement('canvas')
  headLayer.width = CANVAS_WIDTH
  headLayer.height = CANVAS_HEIGHT
  const headCtx = headLayer.getContext('2d')
  if (!headCtx) throw new Error('Canvas is unavailable for portrait processing.')
  drawHead(headCtx, cutout, placement, jaw, intensity)

  const ratio = CANVAS_WIDTH / uniform.naturalWidth
  const widthRatio = UNIFORM_WIDTH / uniform.naturalWidth
  const collar = uniformCollarPlacement(chin, ratio, CANVAS_WIDTH, UNIFORM_WIDTH)
  const shirt = document.createElement('canvas')
  shirt.width = CANVAS_WIDTH
  shirt.height = CANVAS_HEIGHT
  const shirtCtx = shirt.getContext('2d')
  if (!shirtCtx) throw new Error('Canvas is unavailable for uniform processing.')
  shirtCtx.save()
  shirtCtx.translate(collar.left, collar.top)
  shirtCtx.scale(widthRatio, ratio)
  shirtCtx.drawImage(uniform, 0, 0)
  clearUniformNeckInset(shirtCtx)
  drawUniformInsignia(shirtCtx, boardPhoto)
  drawPresetUniformNeck(shirtCtx, sampleUniformNeckTone(headCtx, chin))
  shirtCtx.restore()

  ctx.drawImage(shirt, 0, topPadding)
  // The face remains independent; the preset neck cannot move over insignia.
  ctx.drawImage(headLayer, x, y + topPadding, CANVAS_WIDTH * scale, CANVAS_HEIGHT * scale)

  return {
    blob: await canvasBlob(canvas),
    bodyBlob: await canvasBlob(shirt),
    headBlob: await canvasBlob(headLayer),
    frame: {
      top: 25, bottom: CANVAS_HEIGHT - 5, headCenter: 700, headWidth: 420, uniformChinX: chin.x, uniformChinY: chin.y,
      bodyBounds: { left: collar.left - CANVAS_WIDTH / 2, right: collar.left + UNIFORM_WIDTH - CANVAS_WIDTH / 2 },
      shoulderBounds: {
        left: collar.left + UNIFORM_BOARD_BOUNDS.left * widthRatio - CANVAS_WIDTH / 2,
        right: collar.left + UNIFORM_BOARD_BOUNDS.right * widthRatio - CANVAS_WIDTH / 2,
      },
    } satisfies PortraitFrame,
  }
}
