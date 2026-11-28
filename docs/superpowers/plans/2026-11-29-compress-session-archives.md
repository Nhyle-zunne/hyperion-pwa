# Compressed Session Archive Uploads Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Complete the test-first cycle before merging.

**Goal:** Reduce Supabase request egress for large encrypted, licensed session-archive uploads without changing archive content or persistence behavior.

**Architecture:** Reuse the existing browser gzip upload contract currently inside `progressSync.ts` for both progress snapshots and `sessionArchive.ts` batch writes. Retain `functions.invoke` for small bodies or unavailable compression, the same ownership checks and server acknowledgements, and the server's decompressed-body size limit. No database migration, deletion, entitlement change, or Android change.

**Tech Stack:** TypeScript, browser `CompressionStream`, Supabase Edge Functions, Node tests.

**Spec:** This plan's goal and architecture paragraphs; the user authorized another safe Supabase-cost optimization and deployment.

## Global Constraints

- All user data stays encrypted at rest and account-isolated; do not change save timing, archive hashes, or acknowledgements.
- If gzip is unavailable, use the original Supabase invocation.
- Edge Function payload validation, authentication, and decompressed size caps remain unchanged.

## Review Focus

- Uncompressed small uploads must use the original invocation.
- Large JSON payloads must survive gzip round trip without mutation.
- Changed-account cancellation before/after compression must not send uploads.
- HTTP failures must retain their status for existing backoff.
- Missing configuration must safely use the original invocation.

### Task 1: Reuse gzip for archive uploads

**Files:**
- Create: `src/lib/progressUploadTransport.ts` (request transport with an injected network boundary)
- Modify: `src/lib/progressSync.ts` (consume shared transport)
- Modify: `src/lib/sessionArchive.ts` (consume shared transport for `write-sessions`)
- Test: `scripts/tests/progress-upload-transport.test.mjs`

**Interface:** `invokeCompressedProgressWrite(body, accessToken, canSend, invoke, config)` returns `{data,error}`; `invoke` sends the unchanged original request; `config` provides URL, API key and optionally a fetch implementation.

- [ ] Write tests for small fallback, large gzip JSON round trip, error status, missing config, and cancellation before the network send.
- [ ] Run `node --test scripts/tests/progress-upload-transport.test.mjs` and observe the expected failure.
- [ ] Extract existing transport without changing its behavior. Reuse it for `write-sessions` batches, retaining pre/post-call account and entitlement checks.
- [ ] Run the new test until green, then the relevant saved-data/security tests and production build.
- [ ] Review the focused diff, commit, open a PR, merge, and verify Cloudflare production deployment through GitHub Actions.
