# Bookmarks-only cloud progress

## Goal

Cut Supabase learning-progress storage and egress. Synchronize only bookmarks
and the bookmark deletion ledger. Keep study history, mistakes, study time,
active/saved sessions and question attempts on each device, including when
users sign out, reconnect or update the app.

## Safety boundary

- Never touch Supabase Auth, identities, profiles, licenses, payments, orders,
  audit logs or entitlement enforcement.
- Keep the existing question-authorization checks for bookmark content.
- Keep the account-specific encrypted IndexedDB cache and Android Room data.
- New clients explicitly opt into `bookmarks-only-v1`. Old clients must get
  a clear error for cloud progress reads/writes instead of a partial snapshot
  that could erase their local stores.
- Stop old full-snapshot and incremental endpoints from reinserting discarded
  progress; retain owner isolation and optimistic conflict handling.
- Deploy compatible PWA, Android source and server boundaries before deleting
  old cloud study data. Android store publication remains user's responsibility;
  older installed Android clients retain local state but cannot cloud-sync
  bookmarks until the user releases an updated version.
- User has approved deleting historical cloud study archives/revisions and
  reducing current snapshots to bookmarks only, accepting loss of all other
  cloud recovery and cross-device progress history.

## Approach

Project cloud reads/writes to the existing version-1 snapshot envelope,
keeping only `hyperion-bookmarks` and the `bookmarks` deletion markers from
`hyperion-progress-deletions`. This permits shared bookmark merge logic and
question validation without extending the DB schema. In the PWA, overlay a
cloud bookmark response onto the full local snapshot before applying it;
in Android, apply only the bookmark collection and bookmark deletion ledger.
The server gates old protocols before a read or write. A DB trigger enforces
the storage boundary if another privileged code path attempts to write.

## Alternatives

1. Leave full cloud snapshots: easiest backward compatibility, no storage win.
2. **Selected:** versioned bookmarks-only snapshot; older clients pause sync
   safely until updated, and current clients retain their complete local data.
3. New bookmark table: clean long-term model but adds RLS/migration and more
   cross-platform protocol changes for no immediate benefit.

## Rollout and measurement

Verify the client regression suites and server SQL tests, merge source, deploy
the server boundary, verify cloud bookmark-only behavior, then prune only the
three identified learning-progress collections. Record row counts, size before
and after, and warn that PostgreSQL may not immediately return dead space to
the operating system without a table rewrite. No destructive local-data calls.
