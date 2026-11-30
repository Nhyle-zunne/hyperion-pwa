import type { PortraitFrame } from './posterAlpha.mjs'
import { locatePortraitJaw } from './posterPortrait'
import { clearUniformNeckInset, drawUniformInsignia, drawUniformNeck, drawUniformNeckFront, getUniformBoardPhoto, UNIFORM_BOARD_BOUNDS, uniformCollarPlacement, uniformHeadPlacement } from './posterUniformRanks.mjs'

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

/** Crop the source to the head and neck before the collar is layered over it. */
function drawHead(
  ctx: CanvasRenderingContext2D, cutout: HTMLImageElement,
  placement: ReturnType<typeof uniformHeadPlacement>, jaw: { x: number; y: number }[],
) {
  const chin = jaw[10]
  const center = placement.headCenter
  const hairMargin = 350
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(center - hairMargin, 0)
  ctx.lineTo(center - hairMargin, jaw[0].y - 30)
  // Leave a small margin outside the landmarks. The cutout alpha still
  // determines the hair and ear edges.
  for (const point of jaw) {
    ctx.lineTo(chin.x + (point.x - chin.x) * 1.08, point.y)
  }
  ctx.lineTo(center + hairMargin, jaw[jaw.length - 1].y - 30)
  ctx.lineTo(center + hairMargin, 0)
  ctx.closePath()
  ctx.clip()
  ctx.drawImage(cutout, placement.left, placement.top,
    cutout.naturalWidth * placement.scale, cutout.naturalHeight * placement.scale)
  ctx.restore()
}

export async function composeUniformPortrait(cutout: HTMLImageElement, frame: PortraitFrame, trackId: string) {
  const [uniform, boardPhoto, sourceJaw] = await Promise.all([
    loadUniformImage(UNIFORM_URL),
    loadUniformImage(getUniformBoardPhoto(trackId)), locatePortraitJaw(cutout),
  ])
  const placement = uniformHeadPlacement(frame)
  const jaw = sourceJaw.map(point => ({
    x: placement.left + point.x * placement.scale,
    y: placement.top + point.y * placement.scale,
  }))
  const chin = jaw[10]
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_WIDTH
  canvas.height = CANVAS_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable for portrait processing.')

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
  shirtCtx.restore()

  const neckLayer = document.createElement('canvas')
  neckLayer.width = CANVAS_WIDTH
  neckLayer.height = CANVAS_HEIGHT
  const neckCtx = neckLayer.getContext('2d')
  if (!neckCtx) throw new Error('Canvas is unavailable for neck processing.')
  drawUniformNeck(neckCtx, cutout, placement, jaw)
  // Front skin belongs to the stationary collar, not the movable face image.
  // Head slider adjustments must never drag this overlap across gold anchors.
  drawUniformNeckFront(shirtCtx, neckLayer, jaw)

  const headLayer = document.createElement('canvas')
  headLayer.width = CANVAS_WIDTH
  headLayer.height = CANVAS_HEIGHT
  const headCtx = headLayer.getContext('2d')
  if (!headCtx) throw new Error('Canvas is unavailable for portrait processing.')
  drawHead(headCtx, cutout, placement, jaw)

  ctx.drawImage(neckLayer, 0, 0)
  ctx.drawImage(shirt, 0, 0)
  // The face remains independent; the collar skin cannot move over insignia.
  ctx.drawImage(headLayer, 0, 0)

  return {
    blob: await canvasBlob(canvas),
    bodyBlob: await canvasBlob(shirt),
    neckBlob: await canvasBlob(neckLayer),
    headBlob: await canvasBlob(headLayer),
    frame: {
      top: 25, bottom: CANVAS_HEIGHT - 5, headCenter: 700, headWidth: 420, uniformChinY: chin.y,
      bodyBounds: { left: collar.left - CANVAS_WIDTH / 2, right: collar.left + UNIFORM_WIDTH - CANVAS_WIDTH / 2 },
      shoulderBounds: {
        left: collar.left + UNIFORM_BOARD_BOUNDS.left * widthRatio - CANVAS_WIDTH / 2,
        right: collar.left + UNIFORM_BOARD_BOUNDS.right * widthRatio - CANVAS_WIDTH / 2,
      },
    } satisfies PortraitFrame,
  }
}
