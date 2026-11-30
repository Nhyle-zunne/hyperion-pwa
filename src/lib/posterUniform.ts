import type { PortraitFrame } from './posterAlpha.mjs'
import { drawUniformInsignia, UNIFORM_BOARD_BOUNDS, uniformHeadPlacement } from './posterUniformRanks.mjs'

const UNIFORM_URL = '/posters/maritime-officer-uniform.webp'
const CANVAS_WIDTH = 1400
const CANVAS_HEIGHT = 1500
const UNIFORM_TOP = 320
const UNIFORM_WIDTH = 1120

let uniformPromise: Promise<HTMLImageElement> | null = null

function loadUniform() {
  if (!uniformPromise) uniformPromise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The uniform image is unavailable. Reopen the poster editor to reload it.'))
    image.src = UNIFORM_URL
  }).catch(error => { uniformPromise = null; throw error })
  return uniformPromise
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not prepare the uniform portrait.')), 'image/png')
  })
}

/** Keep the uploaded head and neck; fade its original clothing into the new shirt. */
function drawOriginalHead(ctx: CanvasRenderingContext2D, cutout: HTMLImageElement, frame: PortraitFrame) {
  const placement = uniformHeadPlacement(frame)
  const layer = document.createElement('canvas')
  layer.width = CANVAS_WIDTH
  layer.height = CANVAS_HEIGHT
  const head = layer.getContext('2d')
  if (!head) throw new Error('Canvas is unavailable for portrait processing.')
  head.drawImage(cutout, placement.left, placement.top,
    cutout.naturalWidth * placement.scale, cutout.naturalHeight * placement.scale)

  const center = placement.headCenter
  const width = 420
  const top = placement.headTop
  const mask = head.createLinearGradient(0, top + width * 1.41, 0, top + width * 1.79)
  mask.addColorStop(0, '#000')
  mask.addColorStop(1, 'transparent')
  head.globalCompositeOperation = 'destination-in'
  head.fillStyle = mask
  head.beginPath()
  head.moveTo(center - width * 0.83, -30)
  head.lineTo(center + width * 0.83, -30)
  head.lineTo(center + width * 0.74, top + width * 0.9)
  head.quadraticCurveTo(center + width * 0.61, top + width * 1.32, center + width * 0.29, top + width * 1.51)
  head.lineTo(center + width * 0.2, top + width * 1.79)
  head.lineTo(center - width * 0.2, top + width * 1.79)
  head.lineTo(center - width * 0.29, top + width * 1.51)
  head.quadraticCurveTo(center - width * 0.61, top + width * 1.32, center - width * 0.74, top + width * 0.9)
  head.closePath()
  head.fill()
  ctx.drawImage(layer, 0, 0)
}

export async function composeUniformPortrait(cutout: HTMLImageElement, frame: PortraitFrame, trackId: string) {
  const uniform = await loadUniform()
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_WIDTH
  canvas.height = CANVAS_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable for portrait processing.')

  const ratio = CANVAS_WIDTH / uniform.naturalWidth
  const widthRatio = UNIFORM_WIDTH / uniform.naturalWidth
  const uniformLeft = (CANVAS_WIDTH - UNIFORM_WIDTH) / 2
  ctx.save()
  ctx.translate(uniformLeft, UNIFORM_TOP)
  ctx.scale(widthRatio, ratio)
  ctx.drawImage(uniform, 0, 0)
  drawUniformInsignia(ctx, trackId)
  ctx.restore()
  drawOriginalHead(ctx, cutout, frame)

  return {
    blob: await canvasBlob(canvas),
    frame: {
      top: 25, bottom: CANVAS_HEIGHT - 5, headCenter: 700, headWidth: 420,
      shoulderBounds: {
        left: uniformLeft + UNIFORM_BOARD_BOUNDS.left * widthRatio - CANVAS_WIDTH / 2,
        right: uniformLeft + UNIFORM_BOARD_BOUNDS.right * widthRatio - CANVAS_WIDTH / 2,
      },
    } satisfies PortraitFrame,
  }
}
