import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const migrations = new URL('../../supabase/migrations/', import.meta.url)
const baseline = [
  '20261026071721_create_user_learning_progress.sql',
  '20261028181820_revoke_client_execute_on_learning_progress_trigger.sql',
  '20261029032520_revoke_client_access_to_learning_progress.sql',
  '20261031094513_add_low_egress_progress_snapshot_comparison.sql',
  '20261102090000_preserve_saved_progress_and_session_audits.sql',
  '20261104010000_optimize_progress_revision_storage.sql',
  '20261104020000_preserve_exact_progress_noops.sql',
  '20261104030000_bound_future_progress_revisions.sql',
  '20261111174403_throttle_recovery_checkpoints.sql',
  '20261128195145_stop_future_progress_revisions.sql'
]
const owner = '11111111-1111-4111-8111-111111111111'
const saved = JSON.stringify({ version: 0, state: { items: [{ id: 'Q1', savedAt: 10 }] } })
const ledger = JSON.stringify({ version: 1, bookmarks: { Q0: { at: 20, deleted: true } }, vault: { WRONG: { at: 15, deleted: true } } })
const mastered = JSON.stringify([{ track_id: 'DECK_OIC_NW', question_id: 'D-F1-C1-014', mastered: false, changed_at_ms: 250 }])
const full = { version: 1, savedAt: 1, activeSession: { questions: [], answers: {} }, storage: {
  'hyperion-bookmarks': saved, 'hyperion-progress-deletions': ledger,
  'hyperion-vault': JSON.stringify({ version: 0, state: { items: [] } }),
  'hyperion-history': JSON.stringify({ version: 0, state: { entries: [], savedSessions: [] } })
} }

const db = new PGlite()
try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select null::uuid$$;')
  for (const file of baseline) await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  await db.query('insert into auth.users(id) values($1)', [owner])
  await db.query('insert into public.user_learning_progress(user_id,data) values($1,$2)', [owner, full])
  await db.exec(await readFile(new URL('20261128204725_enforce_bookmarks_only_cloud.sql', migrations), 'utf8'))
  await db.query('update public.user_learning_progress set data=$2 where user_id=$1', [owner, full])

  const get = async () => (await db.query('select data from public.user_learning_progress where user_id=$1', [owner])).rows[0].data
  const current = await get()
  assert.deepEqual(Object.keys(current.storage).sort(), ['hyperion-bookmarks', 'hyperion-progress-deletions'])
  assert.equal(current.activeSession, null)
  assert.equal(JSON.parse(current.storage['hyperion-bookmarks']).state.items[0].id, 'Q1')
  assert.deepEqual(JSON.parse(current.storage['hyperion-progress-deletions']).vault, undefined)

  await db.query('update public.user_learning_progress set data=$2 where user_id=$1', [owner, full])
  assert.deepEqual(Object.keys((await get()).storage).sort(), ['hyperion-bookmarks', 'hyperion-progress-deletions'])
  await db.query('insert into auth.users(id) values($1)', ['22222222-2222-4222-8222-222222222222'])
  await db.query('insert into public.user_learning_progress(user_id,data) values($1,$2)', ['22222222-2222-4222-8222-222222222222', full])
  await assert.rejects(db.query('update public.user_learning_progress set data=$2 where user_id=$1', [owner, {
    version: 1, savedAt: 2, storage: {
      'hyperion-progress-deletions': JSON.stringify({ version: 1, bookmarks: { Q1: { at: 'bad', deleted: true } } })
    }
  }]), /Invalid progress deletion marker/)
  assert.equal((await db.query("select data ? 'activeSession' as has_session from public.user_learning_progress where user_id=$1", [owner])).rows[0].has_session, true)

  await db.exec(await readFile(new URL('20261128213809_permit_mastery_cloud.sql', migrations), 'utf8'))
  const withMastery = { ...full, savedAt: 5, storage: { ...full.storage, 'hyperion-mastered': mastered } }
  await db.query('update public.user_learning_progress set data=$2 where user_id=$1', [owner, withMastery])
  assert.deepEqual(Object.keys((await get()).storage).sort(), ['hyperion-bookmarks', 'hyperion-mastered', 'hyperion-progress-deletions'])
  assert.equal((await get()).storage['hyperion-mastered'], mastered)
  await db.query('update public.user_learning_progress set data=$2 where user_id=$1', [owner, full])
  assert.equal((await get()).storage['hyperion-mastered'], mastered, 'legacy bookmark writes retain all previous marks and unmark tombstones')
  await assert.rejects(db.query('update public.user_learning_progress set data=$2 where user_id=$1', [owner, {
    version: 1, storage: { 'hyperion-bookmarks': saved, 'hyperion-mastered': JSON.stringify([{ track_id: 'DECK_OIC_NW', question_id: 'WRONG', mastered: true, changed_at_ms: 2 }]) }
  }]), /Invalid mastery/)
  assert.equal((await get()).storage['hyperion-mastered'], mastered, 'invalid updates cannot destroy the last valid state')
  console.log('PASS: DB clamps bookmarks/mastery, retains old-client marks and deletion markers, rejects invalid payloads')
} finally {
  await db.close()
}
