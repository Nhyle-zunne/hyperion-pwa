import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const migration = await readFile(new URL('../../supabase/migrations/20261129090042_retire_legacy_paymongo_schedule.sql', import.meta.url), 'utf8')
const db = new PGlite()
try {
  await db.exec(`
    create schema cron;
    create table cron.job (jobid bigint primary key, jobname text, command text, active boolean);
    create function cron.alter_job(job_id bigint, active boolean) returns void language sql as $$
      update cron.job set active = alter_job.active where jobid = job_id;
    $$;
    create table public.checkout_batches (status text, payment_method text);
    create table public.orders (like public.checkout_batches);
    create table public.lifetime_orders (status text, paymongo_checkout_session_id text);
    insert into cron.job values
      (1, 'hyperion-expire-abandoned-paymongo-checkouts', 'legacy HTTP command', true),
      (2, 'other-job', 'unrelated job', true);
    insert into public.orders values ('paid','PayMongo Checkout'), ('failed','PayMongo Checkout'), ('pending','Manual QR');
    insert into public.lifetime_orders values ('pending','cs_fixture');
  `)
  const jobs = async () => (await db.query('select jobname, command, active from cron.job order by jobid')).rows
  const before = await jobs()
  for (const table of ['checkout_batches', 'orders']) {
    await db.exec(`insert into public.${table} values ('pending','PayMongo Checkout')`)
    await assert.rejects(db.exec(migration), /pending legacy PayMongo checkout/i)
    await db.exec('rollback')
    assert.deepEqual(await jobs(), before, 'A pending regular checkout leaves both schedules alone')
    await db.exec(`delete from public.${table} where status='pending' and payment_method='PayMongo Checkout'`)
  }
  await db.exec(migration)
  assert.deepEqual(await jobs(), [{ ...before[0], active: false }, before[1]])
  assert.deepEqual((await db.query('select status from public.orders order by status')).rows,
    [{ status: 'failed' }, { status: 'paid' }, { status: 'pending' }])
  assert.deepEqual((await db.query('select * from public.lifetime_orders')).rows,
    [{ status: 'pending', paymongo_checkout_session_id: 'cs_fixture' }])
  console.log('PASS: retire only the regular checkout schedule, protect pending regular checkouts, and preserve historical orders.')
} finally {
  await db.close()
}
