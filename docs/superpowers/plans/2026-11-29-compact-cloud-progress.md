# Compact Cloud Progress Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop new Supabase recovery revisions and full-session archives while retaining one current progress backup and bookmarks.

**Architecture:** Retain the existing current JSONB snapshot and authenticated merge protocol across PWA and Android. Keep completed session archives encrypted on-device; old remote archives remain readable. Disable new remote archive writes and switch the progress-update trigger to merge-preservation without generating new revision rows. Reject uploads from never-licensed users server-side.

**Tech Stack:** React/TypeScript, Deno Supabase Edge Functions, PostgreSQL, PGlite test fixtures.

**Spec:** `docs/superpowers/specs/2026-11-29-compact-cloud-progress-design.md`

## Global Constraints

- No production deletes, data purge, release APK/AAB, version increments, or Play publishing.
- Preserve owner-bound bookmarks, explicit deletion tombstones, and archived session reads.
- Current progress remains recoverable by paid/historically paid users, with local-first fallback.

## Review Focus

- Free account with no paid ownership: no current-progress insertion.
- Expired former subscriber: existing historical backup grant remains valid.
- Old PWA writes a cloud session archive: response must not claim a successful backup.
- Session saved on PWA: local encrypted copy remains reviewable without an archive request.
- Current progress update: bookmarks and mistakes remain merged; revision row count stays unchanged.

## Tasks

### Task 1: Server-side cloud storage boundary

**Files:** `supabase/functions/learning-progress/index.ts`, `supabase/tests/learning_progress_preservation_test.ts`, `supabase/tests/learning_progress_archive_batch_test.ts`

- [ ] Write failing tests for free writes and disabled session-archive uploads while preserving read-session.
- [ ] Verify those tests fail for the expected behavior.
- [ ] Implement a 403 never-licensed guard and a clear 410 local-only archive-write response.
- [ ] Run the relevant Edge tests and verify they pass.

### Task 2: Non-destructive revision shutdown

**Files:** new `supabase/migrations/*_stop_future_progress_revisions.sql`, `scripts/tests/progress-current-only-sql-test.mjs`, `package.json`

- [ ] Write a failing PGlite test for unchanged revision count, owner isolation, and bookmark protection.
- [ ] Run it and observe the expected failure.
- [ ] Implement the trigger migration; leave all old revision rows untouched.
- [ ] Run revision and saved-data SQL regression tests.

### Task 3: PWA local-only session archives

**Files:** `src/lib/sessionArchive.ts`, `src/lib/progressSync.ts`, browser/sync tests.

- [ ] Write/modify an archive-sync regression test requiring zero new network archives.
- [ ] Run it and observe the expected failure.
- [ ] Keep encrypted local saved sessions and legacy remote reads; stop new remote uploads.
- [ ] Run browser, security, build, offline, and saved-data regressions.

### Task 4: Delivery and measurement

- [ ] Check diffs, tests, and source branch; commit and open a focused PR.
- [ ] Merge the approved change and verify PWA production deployment.
- [ ] Deploy and verify the Supabase function and non-destructive migration.
- [ ] Recheck progress table sizes and row counts and report actual before/after deltas.
- [ ] Request separate explicit approval for any later irreversible cleanup of historical records.
