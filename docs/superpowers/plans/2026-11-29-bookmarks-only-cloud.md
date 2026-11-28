# Bookmarks-Only Cloud Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cloud-sync only bookmarks and bookmark deletion markers without removing local study data.

**Architecture:** Add a version-gated bookmark projection at the Edge service and PostgreSQL write boundary. Project PWA/Android requests and overlay remote bookmarks onto local state. Remove old cloud archives and revisions only after compatible code is deployed and verified.

**Tech Stack:** React/TypeScript, Deno, PostgreSQL/PGlite, Kotlin/Room, GitHub, Cloudflare.

**Spec:** `docs/superpowers/specs/2026-11-29-bookmarks-only-cloud-design.md`

## Global Constraints

- Never clear IndexedDB, browser site data, Android Room or private app data.
- Preserve Auth, payments, licenses, RLS, question authorization and identity isolation.
- Never create signed release APK/AAB, change Android versions or publish to Play.
- All production deletions target only learning-progress data with verified scope.

## Review Focus

- Old clients do not receive null sections that clear local data.
- A bookmark removed on one device stays removed after an older device syncs.
- Different account's bookmarks never transfer across owner switches.
- Local mistakes/history/session resume survive remote bookmark hydration.
- No old write/read-sections/recovery path repopulates deleted cloud content.

## Tasks

### Task 1: Authoritative cloud projection and compatibility gate

**Files:** `supabase/functions/learning-progress/index.ts`, Edge tests, `supabase/migrations/*_enforce_bookmarks_only.sql`, PGlite tests.

- [ ] Test rejection of legacy reads/writes, full/incremental payloads, and projection of bookmarks/ledger.
- [ ] Run tests red.
- [ ] Implement Edge policy and DB trigger that preserve bookmark merges and restrict stored JSON.
- [ ] Run Edge and SQL tests green.

### Task 2: PWA local-preserving sync

**Files:** `src/lib/progressSync.ts`, bookmark cloud policy module and tests, privacy/recovery documentation.

- [ ] Test round-trip projection and local overlay, including a deleted bookmark and unrelated local history.
- [ ] Run tests red.
- [ ] Implement the policy in read/write calls, use bookmark-only signatures, preserve local snapshots on apply.
- [ ] Run tests green; run offline/saved-data browser suite.

### Task 3: Android bookmark-only sync source

**Files:** `data/sync/LearningProgressSyncAdapter.kt`, `data/auth/SupabaseAccountManager.kt`, policy/test and privacy copy.

- [ ] Test Android outgoing payload and legacy remote projection, including deletion markers.
- [ ] Run tests red.
- [ ] Update outgoing payload, read requests and apply path. Never update version or release artifacts.
- [ ] Run Android debug tests/lint/build if SDK available.

### Task 4: Delivery and carefully scoped production cleanup

- [ ] Run PWA security/build/test and Android checks; inspect full diffs and review.
- [ ] Open and merge focused PR(s); verify GitHub Actions and PWA deployment.
- [ ] Deploy Edge and the DB guard with a read-only smoke test.
- [ ] Read-only count and bookmark safety preflight; delete only historical progress archives/revisions and compact current learning-progress rows.
- [ ] Recheck bookmark counts, protected tables, row sizes and actual database metrics.
