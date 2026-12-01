export function applyPortraitAlpha(image, mask, maskWidth, maskHeight) {
  if (!Number.isInteger(maskWidth) || maskWidth < 1 || !Number.isInteger(maskHeight) || maskHeight < 1 ||
      mask.length !== maskWidth * maskHeight || image.data.length !== image.width * image.height * 4) {
    throw new Error('Invalid portrait mask')
  }

  const data = new Uint8ClampedArray(image.data)
  for (let y = 0; y < image.height; y++) {
    const maskY = Math.max(0, Math.min(maskHeight - 1, (y + 0.5) * maskHeight / image.height - 0.5))
    const y0 = Math.floor(maskY)
    const y1 = Math.min(maskHeight - 1, y0 + 1)
    const dy = maskY - y0
    for (let x = 0; x < image.width; x++) {
      const offset = (y * image.width + x) * 4 + 3
      const maskX = Math.max(0, Math.min(maskWidth - 1, (x + 0.5) * maskWidth / image.width - 0.5))
      const x0 = Math.floor(maskX)
      const x1 = Math.min(maskWidth - 1, x0 + 1)
      const dx = maskX - x0
      const top = (mask[y0 * maskWidth + x0] || 0) * (1 - dx) + (mask[y0 * maskWidth + x1] || 0) * dx
      const bottom = (mask[y1 * maskWidth + x0] || 0) * (1 - dx) + (mask[y1 * maskWidth + x1] || 0) * dx
      const confidence = Math.max(0, Math.min(1, top * (1 - dy) + bottom * dy))
      data[offset] = Math.round(data[offset] * confidence)
    }
  }
  return { width: image.width, height: image.height, data }
}

/**
 * On an even backdrop, retain contrasting details that touch the detected
 * subject. Grow only a short distance from the model's confident foreground.
 */
export function recoverPortraitEdges(source, cutout) {
  const { width, height, data } = source
  const left = Math.floor(width * 0.03)
  const right = width - 1 - left
  const upper = Math.floor(height * 0.04)
  const lower = Math.floor(height * 0.28)
  const corners = [upper * width + left, upper * width + right, lower * width + left, lower * width + right]
  const reference = corners[0] * 4
  const contrast = offset => Math.max(
    Math.abs(data[offset] - data[reference]),
    Math.abs(data[offset + 1] - data[reference + 1]),
    Math.abs(data[offset + 2] - data[reference + 2])
  )

  if (corners.some(pixel => {
    const offset = pixel * 4
    return data[offset + 3] < 245 || cutout.data[offset + 3] > 32 || contrast(offset) > 18
  })) return

  const pixels = width * height
  const depth = new Uint8Array(pixels)
  const queue = new Uint32Array(pixels)
  let tail = 0
  for (let i = 0; i < pixels; i++) {
    if (cutout.data[i * 4 + 3] < 184) continue
    depth[i] = 1
    queue[tail++] = i
  }

  const maxDepth = Math.min(200, Math.ceil(Math.min(width, height) * 0.12))
  const restore = (pixel, nextDepth) => {
    if (depth[pixel]) return
    const offset = pixel * 4
    if (contrast(offset) < 34 || data[offset + 3] === 0) return
    depth[pixel] = nextDepth
    queue[tail++] = pixel
    cutout.data[offset + 3] = data[offset + 3]
  }
  for (let head = 0; head < tail; head++) {
    const pixel = queue[head]
    if (depth[pixel] > maxDepth) continue
    const nextDepth = depth[pixel] + 1
    const x = pixel % width
    if (x > 0) restore(pixel - 1, nextDepth)
    if (x < width - 1) restore(pixel + 1, nextDepth)
    if (pixel >= width) restore(pixel - width, nextDepth)
    if (pixel < pixels - width) restore(pixel + width, nextDepth)
  }
}

export function findPortraitFrame({ width, height, data }) {
  const step = Math.max(1, Math.floor(Math.max(width, height) / 220))
  const minRowPixels = Math.max(2, Math.ceil(width * 0.035 / step))
  const rows = []
  for (let y = 0; y < height; y += step) {
    let count = 0
    let left = width
    let right = 0
    for (let x = 0; x < width; x += step) {
      const opacity = data[(y * width + x) * 4 + 3]
      if (opacity < 153) continue
      count++
      left = Math.min(left, x)
      right = Math.min(width, x + step)
    }
    if (count >= minRowPixels) rows.push({ y, left, right })
  }

  if (!rows.length) return null
  const top = rows[0].y
  const bottom = Math.min(height, rows[rows.length - 1].y + step)
  const personHeight = bottom - top
  if (personHeight < height * 0.12) return null

  // Read the upper part of the silhouette so broad or uneven shoulders do not set the crop.
  const headBottom = top + Math.min(personHeight * 0.28, width * 0.22)
  const headRows = rows.filter(row => row.y <= headBottom)
  const left = Math.min(...headRows.map(row => row.left))
  const right = Math.max(...headRows.map(row => row.right))
  const headWidth = right - left
  // Width estimation skips narrow rows. Keep visible hair above those rows
  // when positioning the uniform cutout, including fine strands near the crown.
  const hairLeft = Math.max(0, Math.floor(left - headWidth * 0.25))
  const hairRight = Math.min(width, Math.ceil(right + headWidth * 0.25))
  let hairTop = top
  for (let y = 0; y < top && hairTop === top; y++) {
    for (let x = hairLeft; x < hairRight; x++) {
      if (data[(y * width + x) * 4 + 3] >= 96) {
        hairTop = y
        break
      }
    }
  }
  return {
    top,
    bottom,
    headCenter: (left + right) / 2,
    headWidth,
    ...(hairTop < top ? { hairTop } : {}),
  }
}

export function embeddedPortraitCrop({ width, height }, { left, top, right, bottom }) {
  const faceWidth = right - left
  const faceHeight = bottom - top
  if (faceWidth < 24 || faceHeight < 24 || (faceWidth > width * 0.23 && faceHeight > height * 0.20)) return null

  const x = Math.max(0, Math.floor(left - faceWidth * 0.56))
  const y = Math.max(0, Math.floor(top - faceHeight * 0.50))
  return {
    x, y,
    width: Math.min(width, Math.ceil(right + faceWidth * 0.56)) - x,
    height: Math.min(height, Math.ceil(bottom + faceHeight * 0.70)) - y,
  }
}
