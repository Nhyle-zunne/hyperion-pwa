import test from 'node:test'
import assert from 'node:assert/strict'
import * as layout from '../../src/lib/groupPosterLayout.mjs'
const { GROUP_POSTER_WIDTH, GROUP_POSTER_HEIGHT, layoutGroupPoster, formatGroupPosterMonth, formatGroupPasserDate, dateMatchesGroupPosterMonth } = layout

test('monthly poster uses the same reference proportions for every group size', () => {
  assert.equal(GROUP_POSTER_WIDTH, 2400)
  assert.equal(GROUP_POSTER_HEIGHT, 3600)
  for (const count of [1, 2, 3, 4, 8, 11, 20, 40, 80]) {
    const layout = layoutGroupPoster(count)
    assert.equal(layout.cards.length, count)
    assert.equal(layout.rows, Math.ceil(count / layout.columns))
    assert.ok(layout.cardWidth > 0 && layout.cardHeight > 0)
    for (const card of layout.cards) {
      assert.equal(card.width, layout.cardWidth)
      assert.equal(card.height, layout.cardHeight)
      assert.equal(card.photo.width, card.photo.height)
      assert.equal(card.photo.width, layout.cards[0].photo.width)
      assert.ok(card.photo.x > card.x && card.photo.y > card.y)
      assert.ok(card.photo.x + card.photo.width < card.x + card.width)
      assert.ok(card.photo.y + card.photo.height < card.y + card.height)
      assert.ok(card.x >= 0 && card.y >= 0)
      assert.ok(card.x + card.width <= GROUP_POSTER_WIDTH)
      assert.ok(card.y + card.height <= GROUP_POSTER_HEIGHT)
    }
  }
})

test('eleven passers arrange in four, four and three equal cards, centered on the last row', () => {
  const layout = layoutGroupPoster(11)
  assert.equal(layout.columns, 4)
  assert.equal(layout.rows, 3)
  assert.equal(layout.cards[0].y, layout.cards[3].y)
  assert.equal(layout.cards[4].y, layout.cards[7].y)
  assert.equal(layout.cards[8].y, layout.cards[10].y)
  const finalRow = layout.cards.slice(8)
  const leftMargin = finalRow[0].x
  const rightMargin = GROUP_POSTER_WIDTH - finalRow[2].x - finalRow[2].width
  assert.ok(Math.abs(leftMargin - rightMargin) < 1)
})

test('eight passers keep four equal cards per row', () => {
  assert.deepEqual([layoutGroupPoster(8).columns, layoutGroupPoster(8).rows], [4, 2])
})

test('group card photographs use the former congratulation strip, while leaving room for details', () => {
  for (const count of [1, 8, 10, 40]) {
    for (const card of layoutGroupPoster(count).cards) {
      const inset = card.photo.x - card.x
      assert.ok(Math.abs(card.photo.y - card.y - inset) < 0.00001)
      assert.ok(card.photo.y + card.photo.height < card.y + card.height)
    }
  }
})

test('clicking a portrait selects the matching group passer, not its neighboring frame', () => {
  assert.equal(typeof layout.groupPosterPhotoAtPoint, 'function')
  const { cards } = layoutGroupPoster(10)
  const photo = cards[5].photo
  assert.equal(layout.groupPosterPhotoAtPoint(photo.x + photo.width / 2, photo.y + photo.height / 2, 10), 5)
  assert.equal(layout.groupPosterPhotoAtPoint(cards[5].x - 1, cards[5].y, 10), -1)
})

test('cursor dragging moves the selected head in percent and safely limits its range', () => {
  assert.equal(typeof layout.groupPosterDragHead, 'function')
  const start = { xOffsetPercent: 0, yOffsetPercent: 0 }
  assert.deepEqual(layout.groupPosterDragHead(start, 7.5, -4, 150), { xOffsetPercent: 3.5, yOffsetPercent: -2 })
  assert.deepEqual(layout.groupPosterDragHead(start, 7.5, -4, 150, 1148), { xOffsetPercent: 4, yOffsetPercent: -2 })
  assert.deepEqual(layout.groupPosterDragHead(start, 200, -200, 150), { xOffsetPercent: 8, yOffsetPercent: -6 })
  assert.deepEqual(layout.groupPosterDragHead(start, -200, 200, 150), { xOffsetPercent: -8, yOffsetPercent: 6 })
})

test('larger groups add columns instead of extending the poster', () => {
  assert.ok(layoutGroupPoster(40).columns > layoutGroupPoster(11).columns)
  assert.ok(layoutGroupPoster(80).columns >= layoutGroupPoster(40).columns)
  assert.throws(() => layoutGroupPoster(0), /passer/i)
})

test('month heading and passer dates are strictly validated without timezone shifts', () => {
  assert.equal(formatGroupPosterMonth('2026-11'), 'NOVEMBER 2026')
  assert.equal(formatGroupPasserDate('2026-11-25'), '25 November 2026')
  assert.equal(formatGroupPasserDate('2026-11-31'), '')
  assert.equal(formatGroupPosterMonth('2026-13'), '')
  assert.equal(formatGroupPosterMonth('2026-1'), '')
  assert.equal(dateMatchesGroupPosterMonth('2026-11-30', '2026-11'), true)
  assert.equal(dateMatchesGroupPosterMonth('2026-12-01', '2026-11'), false)
  assert.equal(dateMatchesGroupPosterMonth('2026-11-31', '2026-11'), false)
  assert.equal(dateMatchesGroupPosterMonth('2026-02-29', '2026-02'), false)
})
