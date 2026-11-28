# Compact cloud learning progress

## Intent

Reduce Supabase storage and egress without losing locally saved study data. Keep one current account-owned cloud progress snapshot, including bookmarks and progress summaries. Save full per-session question/answer archives only in the encrypted PWA IndexedDB store (and Android's local database).

## Constraints

- Keep accounts, payments, entitlements, audits, question-bank authorization, and account isolation unchanged.
- Free accounts without historical paid ownership cannot add cloud progress. Licensed and historically licensed users keep the existing single-snapshot sync and its bookmarked/mistake recovery semantics.
- Never delete production progress, recovery revisions, or session archives in this release. A later cleanup requires a separately confirmed backup/restore audit and deletion approval.
- Preserve legacy cloud archive reads for previously uploaded sessions. Old app builds must fail clearly rather than receive false acknowledgements for new archive writes.
- Do not alter Android version numbers, build release artifacts, or publish to Google Play.

## Alternatives

1. Bookmarks only: smallest cloud footprint, but loses cross-device mistake and progress recovery.
2. **Selected:** bookmarks plus one current snapshot, while ending new historic revision and per-session archive writes. Existing snapshot format remains compatible across PWA and Android and supports safe merge/restoration.
3. Keep every history/recovery archive: maximal recovery, but continued high storage usage.

## Deployment

First deploy a PWA that keeps local encrypted archives without uploading them. Update the authenticated learning-progress service to enforce the new archive-write policy and prevent never-licensed accounts from creating progress. Apply a non-destructive migration to preserve bookmark/mistake merge logic while stopping future full revision writes. Verify database row counts and physical sizes before/after, making clear that historical storage is retained until separate authorization.
