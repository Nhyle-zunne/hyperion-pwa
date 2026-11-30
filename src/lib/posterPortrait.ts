import { uniformBoardPhotoUrls } from './posterUniformRanks.mjs'
import { applyPortraitAlpha, embeddedPortraitCrop, findPortraitFrame, recoverPortraitEdges } from './posterAlpha.mjs'

import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'

// MediaPipe Selfie Segmenter, float16 v1, from the Google AI Edge Image Segmenter model catalog.
const MODEL_URL = '/posters/selfie-segmenter-v1.tflite'
// MediaPipe Face Landmarker, float16 v1, from the Google AI Edge model catalog.
const LANDMARKS_URL = '/posters/face-landmarker-v1.task'
const PORTRAIT_CACHE = 'hyperion-poster-assets-v1'

export async function preparePortraitAssets(online: boolean) {
  if (!('caches' in window) || !('serviceWorker' in navigator)) return false
  const cache = await caches.open(PORTRAIT_CACHE)
  const assets = [MODEL_URL, LANDMARKS_URL, wasmLoaderPath, wasmBinaryPath, ...uniformBoardPhotoUrls]
  const missing = (await Promise.all(assets.map(async url => await cache.match(url) ? null : url)))
    .filter((url): url is string => url !== null)
  if (missing.length && !online) return false
  if (missing.length) await cache.addAll(missing)
  await navigator.serviceWorker.ready
  return true
}

let segmenterPromise: ReturnType<typeof createSegmenter> | null = null

async function createSegmenter() {
  const { ImageSegmenter } = await import('@mediapipe/tasks-vision')
  return ImageSegmenter.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputCategoryMask: false,
    outputConfidenceMasks: true,
  })
}

function getSegmenter() {
  if (!segmenterPromise) segmenterPromise = createSegmenter().catch(error => {
    segmenterPromise = null
    throw error
  })
  return segmenterPromise
}

let faceLandmarkerPromise: ReturnType<typeof createFaceLandmarker> | null = null
const jawByImage = new WeakMap<HTMLImageElement, { x: number; y: number }[]>()
const jawIndices = [234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323, 454]

async function createFaceLandmarker() {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision')
  return FaceLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
    baseOptions: { modelAssetPath: LANDMARKS_URL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    numFaces: 1,
  })
}

function getFaceLandmarker() {
  faceLandmarkerPromise ??= createFaceLandmarker().catch(error => {
    faceLandmarkerPromise = null
    throw error
  })
  return faceLandmarkerPromise
}

export async function locatePortraitJaw(image: HTMLImageElement) {
  const known = jawByImage.get(image)
  if (known) return known
  const landmarker = await getFaceLandmarker()
  const face = landmarker.detect(image).faceLandmarks[0]
  if (!face) throw new Error('Could not fit the collar to this portrait. Use a front-facing photo with the chin visible.')
  const jaw = jawIndices.map(index => ({
    x: face[index].x * image.naturalWidth,
    y: face[index].y * image.naturalHeight,
  }))
  jawByImage.set(image, jaw)
  return jaw
}

/** Find a single small portrait before the selfie mask sees the surrounding artwork. */
async function findEmbeddedPortrait(canvas: HTMLCanvasElement) {
  const landmarker = await getFaceLandmarker()
  const { width, height } = canvas
  if (width < 24 || height < 24) return null

  function detect(input: HTMLCanvasElement, x = 0, y = 0) {
    const face = landmarker.detect(input).faceLandmarks[0]
    if (!face) return null
    const jaw = jawIndices.map(index => ({ x: face[index].x * input.width + x, y: face[index].y * input.height + y }))
    const bounds = {
      left: Math.min(...jaw.map(point => point.x)),
      right: Math.max(...jaw.map(point => point.x)),
      top: face[10].y * input.height + y,
      bottom: jaw[10].y,
    }
    return { jaw, bounds, crop: embeddedPortraitCrop(canvas, bounds) }
  }

  const whole = detect(canvas)
  if (whole) return whole.crop ? { crop: whole.crop, jaw: whole.jaw } : null

  // Overlap the tiles so a face near a tile boundary can be seen complete in another.
  const tile = document.createElement('canvas')
  tile.width = Math.ceil(width * 0.5)
  tile.height = Math.ceil(height * 0.5)
  const context = tile.getContext('2d')
  if (!context) return null
  let match: ReturnType<typeof detect> = null
  for (const row of [0, 0.5, 1]) {
    for (const column of [0, 0.5, 1]) {
      const x = Math.round((width - tile.width) * column)
      const y = Math.round((height - tile.height) * row)
      context.clearRect(0, 0, tile.width, tile.height)
      context.drawImage(canvas, x, y, tile.width, tile.height, 0, 0, tile.width, tile.height)
      const detected = detect(tile, x, y)
      if (!detected?.crop) continue
      const { left, right, top, bottom } = detected.bounds
      const faceWidth = right - left
      const faceHeight = bottom - top
      // Ignore partial edge detections. Adjacent overlapping tiles can cover those faces.
      if (left - x < faceWidth * 0.08 || x + tile.width - right < faceWidth * 0.08 ||
          top - y < faceHeight * 0.08 || y + tile.height - bottom < faceHeight * 0.08) continue
      if (match) {
        const oldChin = match.jaw[10]
        const chin = detected.jaw[10]
        if (Math.hypot(chin.x - oldChin.x, chin.y - oldChin.y) > faceWidth * 0.4) return null
      } else {
        match = detected
      }
    }
  }
  return match?.crop ? { crop: match.crop, jaw: match.jaw } : null
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Cannot encode the portrait.')), 'image/png')
  })
}

export async function removePortraitBackground(file: Blob) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a JPEG, PNG or WebP portrait.')
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const maxSide = 1600
    const ratio = Math.min(1, maxSide / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('This browser cannot process the portrait.')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    // Background-only editing can still work when the face model is unavailable.
    const embedded = await findEmbeddedPortrait(canvas).catch(() => null)
    if (embedded) {
      const { x, y, width, height } = embedded.crop
      const cropped = document.createElement('canvas')
      cropped.width = width
      cropped.height = height
      const cropContext = cropped.getContext('2d', { willReadFrequently: true })
      if (!cropContext) throw new Error('This browser cannot process the portrait.')
      cropContext.drawImage(canvas, x, y, width, height, 0, 0, width, height)
      const cutout = await segmentPortrait(cropped, cropContext)
      if (cutout) return {
        ...cutout,
        frame: { ...cutout.frame, sourceJaw: embedded.jaw.map(point => ({ x: point.x - x, y: point.y - y })) },
      }
    }

    const cutout = await segmentPortrait(canvas, context)
    if (!cutout) throw new Error('No person was detected in the portrait.')
    return cutout
  } finally {
    image.close()
  }
}

async function segmentPortrait(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) {
  let result
  try {
    const segmenter = await getSegmenter()
    result = segmenter.segment(canvas)
    // The selfie model exposes one confidence mask labeled “selfie”.
    const foreground = result.confidenceMasks?.[0]
    if (!foreground) return null
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const mask = foreground.getAsFloat32Array()
    const cutout = applyPortraitAlpha(pixels, mask, foreground.width, foreground.height)
    recoverPortraitEdges(pixels, cutout)
    const frame = findPortraitFrame(cutout)
    if (!frame) return null
    context.putImageData(new ImageData(cutout.data, cutout.width, cutout.height), 0, 0)
    return { blob: await canvasBlob(canvas), frame }
  } finally {
    result?.confidenceMasks?.forEach(mask => mask.close())
    result?.categoryMask?.close()
  }
}
