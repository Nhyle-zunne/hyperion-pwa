import { formatPosterDate } from './posterTracks.mjs'

export const GROUP_POSTER_WIDTH = 2400
export const GROUP_POSTER_HEIGHT = 3000

const GRID = { left: 80, top: 680, width: 2240, height: 1950 }

export function layoutGroupPoster(count) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Add at least one passer.')

  let best = null
  for (let columns = 1; columns <= Math.min(count, 12); columns++) {
    const rows = Math.ceil(count / columns)
    const gapX = Math.min(18, GRID.width / (columns * 12))
    const gapY = Math.min(20, GRID.height / (rows * 12))
    const cardWidth = (GRID.width - gapX * (columns - 1)) / columns
    const cardHeight = (GRID.height - gapY * (rows - 1)) / rows
    const vacantLastRow = (columns * rows - count) / columns
    const score = Math.abs(Math.log((cardWidth / cardHeight) / 0.8)) + vacantLastRow * 0.5
    if (!best || score < best.score) best = { columns, rows, gapX, gapY, cardWidth, cardHeight, score }
  }

  const { columns, rows, gapX, gapY, cardWidth, cardHeight } = best
  const cards = Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns)
    const column = index % columns
    const rowCount = Math.min(columns, count - row * columns)
    const rowWidth = rowCount * cardWidth + (rowCount - 1) * gapX
    return {
      x: GRID.left + (GRID.width - rowWidth) / 2 + column * (cardWidth + gapX),
      y: GRID.top + row * (cardHeight + gapY),
      width: cardWidth,
      height: cardHeight,
    }
  })

  return { columns, rows, cardWidth, cardHeight, cards }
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
