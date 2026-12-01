import { formatPosterDate } from './posterTracks.mjs'

export const GROUP_POSTER_WIDTH = 2400
export const GROUP_POSTER_HEIGHT = 3600

const GRID = { left: 36, top: 1040, width: 2328, height: 2154 }
const CARD_HEIGHT_RATIO = 1.29
const GROUP_HEAD_SOURCE_STEP = 1400 * 0.01
export const GROUP_HEAD_LIMITS = Object.freeze({ x: 8, y: 6 })

export function layoutGroupPoster(count) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Add at least one passer.')

  let best = null
  for (let columns = 1; columns <= Math.min(count, 12); columns++) {
    const rows = Math.ceil(count / columns)
    const gapX = Math.min(30, GRID.width / (columns * 12))
    const gapY = Math.min(30, GRID.height / (rows * 12))
    const cardWidth = Math.min(1440,
      (GRID.width - gapX * (columns - 1)) / columns,
      (GRID.height - gapY * (rows - 1)) / rows / CARD_HEIGHT_RATIO)
    if (!best || cardWidth > best.cardWidth) best = { columns, rows, gapX, gapY, cardWidth }
  }

  const { columns, rows, gapX, gapY, cardWidth } = best
  const cardHeight = cardWidth * CARD_HEIGHT_RATIO
  const gridHeight = rows * cardHeight + (rows - 1) * gapY
  const top = GRID.top + (GRID.height - gridHeight) / 2
  const inset = cardWidth * 0.04
  const photoSide = cardWidth - inset * 2
  const cards = Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns)
    const column = index % columns
    const rowCount = Math.min(columns, count - row * columns)
    const rowWidth = rowCount * cardWidth + (rowCount - 1) * gapX
    const x = GRID.left + (GRID.width - rowWidth) / 2 + column * (cardWidth + gapX)
    const y = top + row * (cardHeight + gapY)
    return {
      x, y, width: cardWidth, height: cardHeight,
      photo: { x: x + inset, y: y + inset, width: photoSide, height: photoSide },
    }
  })

  return { columns, rows, cardWidth, cardHeight, cards }
}

export function groupPosterPhotoAtPoint(x, y, count) {
  return layoutGroupPoster(count).cards.findIndex(({ photo }) =>
    x >= photo.x && x <= photo.x + photo.width && y >= photo.y && y <= photo.y + photo.height)
}

export function groupPosterDragHead(position, deltaX, deltaY, displayedPhotoWidth, sourceSide = 1400 * 0.68) {
  if (!Number.isFinite(displayedPhotoWidth) || displayedPhotoWidth <= 0) return position
  // Each slider percent moves 14 source pixels within the current square crop.
  const toPercent = distance => distance / displayedPhotoWidth * sourceSide / GROUP_HEAD_SOURCE_STEP
  const limit = (value, max) => Math.max(-max, Math.min(max, Math.round(value * 2) / 2))
  return {
    xOffsetPercent: limit((position.xOffsetPercent ?? 0) + toPercent(deltaX), GROUP_HEAD_LIMITS.x),
    yOffsetPercent: limit((position.yOffsetPercent ?? 0) + toPercent(deltaY), GROUP_HEAD_LIMITS.y),
  }
}

export function formatGroupPosterMonth(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return ''
  const [year, number] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, number - 1, 1))).toUpperCase()
}

export function formatGroupPasserDate(date) {
  if (!formatPosterDate(date)) return ''
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)))
}

export function dateMatchesGroupPosterMonth(date, month) {
  return Boolean(formatGroupPosterMonth(month) && formatPosterDate(date) && date.slice(0, 7) === month)
}
