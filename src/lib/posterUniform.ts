import type { PortraitFrame } from './posterAlpha.mjs'
import { locatePortraitJaw } from './posterPortrait'
import { drawUniformInsignia, getUniformBoardPhoto, UNIFORM_BOARD_BOUNDS, uniformCollarPlacement, uniformHeadPlacement } from './posterUniformRanks.mjs'

const UNIFORM_URL = '/posters/maritime-officer-uniform.webp'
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
    ctx.lineTo(chin.x + (point.x - chin.x) * 1.08, point.y + 9)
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
    loadUniformImage(UNIFORM_URL), loadUniformImage(getUniformBoardPhoto(trackId)), locatePortraitJaw(cutout),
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
  shirtCtx.translate(collar.left, collar.top)
  shirtCtx.scale(widthRatio, ratio)
  shirtCtx.drawImage(uniform, 0, 0)
  drawUniformInsignia(shirtCtx, boardPhoto)
  ctx.drawImage(shirt, 0, 0)

  // Fill the narrow neckline from the portrait's jaw texture. Capturing
  // pixels above the chin avoids bringing the previous collar or tie along.
  const inverse = 1 / placement.scale
  ctx.drawImage(cutout,
    (chin.x - 62 - placement.left) * inverse, (chin.y - 58 - placement.top) * inverse,
    124 * inverse, 44 * inverse,
    chin.x - 104, collar.frontTop, 208, collar.neckEnd - collar.frontTop,
  )
  drawHead(ctx, cutout, placement, jaw)

  // The jaw stays in front of the back collar. Below it, the shirt's own
  // transparent neckline determines precisely how much neck remains visible.
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, collar.frontTop, CANVAS_WIDTH, CANVAS_HEIGHT - collar.frontTop)
  ctx.clip()
  ctx.drawImage(shirt, 0, 0)
  ctx.restore()

  return {
    blob: await canvasBlob(canvas),
    frame: {
      top: 25, bottom: CANVAS_HEIGHT - 5, headCenter: 700, headWidth: 420,
      shoulderBounds: {
        left: collar.left + UNIFORM_BOARD_BOUNDS.left * widthRatio - CANVAS_WIDTH / 2,
        right: collar.left + UNIFORM_BOARD_BOUNDS.right * widthRatio - CANVAS_WIDTH / 2,
      },
    } satisfies PortraitFrame,
  }
}
