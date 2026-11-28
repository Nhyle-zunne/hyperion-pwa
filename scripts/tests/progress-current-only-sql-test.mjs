import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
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
  '20261111174403_throttle_recovery_checkpoints.sql'
]
const migration = new URL('20261129090000_stop_future_progress_revisions.sql', migrations)
const owner = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const bookmark = JSON.stringify({ version: 1, state: { items: [{ id: 'q1', savedAt: 100 }] } })

const db = new PGlite()
try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select null::uuid$$;')
  for (const file of baseline) await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  await db.query('insert into auth.users(id) values ($1), ($2)', [owner, other])
  const original = { version: 1, savedAt: 1, activeSession: null, storage: { 'hyperion-bookmarks': bookmark } }
  await db.query('insert into public.user_learning_progress(user_id,data) values($1,$2),($3,$4)', [owner, original, other, original])
  // Historical backups are protected, not erased when the new policy is installed.
  await db.query("update public.user_learning_progress set data=jsonb_set(data,'{syntheticStep}','1'::jsonb,true) where user_id=$1", [owner])
  const originalCount = Number((await db.query('select count(*) n from public.user_learning_progress_revisions')).rows[0].n)
  assert.ok(originalCount > 0)

  if (existsSync(migration)) await db.exec(await readFile(migration, 'utf8'))

  // A legacy client may omit bookmarks from a current-progress write. Preserve
  // the last saved collection without manufacturing another full backup.
  await db.query('update public.user_learning_progress set data=$2 where user_id=$1', [owner, {
    version: 1, savedAt: 2, activeSession: null, storage: {}, syntheticStep: 2
  }])
  const saved = (await db.query('select data from public.user_learning_progress where user_id=$1', [owner])).rows[0].data
  assert.equal(JSON.parse(saved.storage['hyperion-bookmarks']).state.items[0].id, 'q1', 'Missing bookmarks must not delete saved items')
  await db.query("update public.user_learning_progress set data=jsonb_set(data,'{syntheticStep}','3'::jsonb,true) where user_id=$1", [owner])
  // Old policy specifically captured a new revision on completed-session
  // transitions. The current-only policy must not do so either.
  await db.query("update public.user_learning_progress set data=jsonb_set(data,'{activeSession}', $2::jsonb, true) where user_id=$1", [owner,
    { sessionId: 'completed-1', finished: true, track: 'DECK_OIC_NW', questions: [], answers: {} }])
  const afterCount = Number((await db.query('select count(*) n from public.user_learning_progress_revisions')).rows[0].n)
  assert.equal(afterCount, originalCount, 'Current-progress changes must no longer create full historical revisions')
  assert.equal(Number((await db.query('select count(*) n from public.user_learning_progress where user_id=$1', [other])).rows[0].n), 1)
  console.log('PASS: current-only updates preserve bookmarks, old recovery records and account isolation without new revisions')
} finally {
  await db.close()
}
