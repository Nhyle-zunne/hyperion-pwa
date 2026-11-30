# Monthly Group Poster Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a single, Facebook-friendly monthly passer collage in the existing private Poster Generator.

**Architecture:** Pure layout math chooses balanced columns/rows within a fixed 4:5 Canvas. A local-only React editor maintains individual passer photos; a focused renderer paints original images and text over a new navy-and-gold template. Existing Individual mode and admin authorization remain in the parent route.

**Tech Stack:** React, TypeScript, Canvas 2D, Node test runner; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-monthly-group-poster-design.md`

## Global constraints

- Single 2400 × 3000 PNG, every passer included, equal-sized cards; centered partial final row.
- No face generation, photo upload or server storage. Original photos keep their pixel values and proportions.
- Reuse the existing admin gate at `/admin/posters`. Individual mode must remain fully functional and retain its local state on tab switches.
- Keep stable fixed export dimensions; use the existing `logo.png` and local browser download.

## Review focus

- 1, 3, 11, 20, 40, and 80 passers: balanced layout and no card outside the export canvas.
- Very long names and all track labels: contain text within each card without clipping neighboring faces.
- Deleted/replaced photos during asynchronous loads: avoid resurrected images and revoke object URLs.
- Month selection vs date fields: reject invalid dates and mismatched months before export.
- Narrow mobile screens, light/dark mode, keyboard tab navigation, and lost state after switching modes.

---

### Task 1: Fixed-ratio layout and month validation

**Files:**
- Create `src/lib/groupPosterLayout.mjs`, `src/lib/groupPosterLayout.d.mts`
- Create `scripts/tests/group-poster-layout-test.mjs`

**Interfaces:**
- `GROUP_POSTER_WIDTH`, `GROUP_POSTER_HEIGHT`
- `layoutGroupPoster(count)` returns `{ columns, rows, cardWidth, cardHeight, cards: [{ x, y, width, height }] }`.
- `formatGroupPosterMonth(month)`, `formatGroupPasserDate(date)`, and `dateMatchesGroupPosterMonth(date, month)`.

- [ ] Write tests for 1, 3, 11, 20, 40 and 80 cards: fixed bounds, equal sizes, last row centering, sensible columns, and month/date validation.
- [ ] Run `node --test scripts/tests/group-poster-layout-test.mjs`; observe red from missing module.
- [ ] Implement layout and date helpers, with typings.
- [ ] Re-run test; expect all green.
- [ ] Commit this task's code and tests.

### Task 2: Original-photo canvas collage

**Files:**
- Create `src/lib/renderGroupPoster.ts`
- Create `scripts/tests/render-group-poster-test.mjs`

**Interfaces:**
- `loadGroupPosterArtwork(): Promise<HTMLImageElement>` (uses `/logo.png`)
- `renderGroupPoster(canvas, logo, month, passers)` paints all cards with image containment and native text.
- Consumes `layoutGroupPoster` and existing `downloadPoster` from `renderPoster.ts`.

- [ ] Add a Node canvas-stub regression test for dimensions, every original image drawn without distortion, headings, and every passer label.
- [ ] Run focused test; observe red from missing implementation.
- [ ] Implement background, typography, card grid, footer and source photo containment.
- [ ] Re-run test; expect green.
- [ ] Commit this task's code and tests.

### Task 3: Private group editor and in-page tabs

**Files:**
- Create `src/screens/AdminGroupPosterGenerator.tsx`
- Modify `src/screens/AdminPosterGeneratorScreen.tsx`, `src/screens/AdminPosterGeneratorScreen.css`
- Create `scripts/tests/admin-group-poster-route-test.mjs`

**Interfaces:**
- Parent keeps existing admin permission check and mounts both editors; tabs toggle visibility without losing entries.
- Group editor supplies local photo files, validated month and date, repeatable passer controls, preview, download.

- [ ] Add regression test for tabs, parent gate, local-only files, portrait export, and form labels; confirm red.
- [ ] Implement the group editor and wire the tabs; style responsive controls and 4:5 preview.
- [ ] Run focused route/layout/render tests; expect green.
- [ ] Run `npm run test:security`, `npm run build`, and `npm run test:offline-build`; expect zero failures.
- [ ] Inspect diff, commit and open focused PR. Do not merge/deploy without authorization for this new task.
