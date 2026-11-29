import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
try {
  await db.exec(`
    create schema cron;
    create table cron.job (jobid bigint primary key, jobname text, schedule text, command text);
    create function cron.alter_job(job_id bigint, command text) returns void language sql as $$
      update cron.job set command = alter_job.command where jobid = job_id;
    $$;
    create schema net;
    create table sent_requests (id serial);
    create function net.http_post() returns bigint language sql volatile as $$
      insert into sent_requests default values returning id::bigint;
    $$;
    create table public.checkout_batches (
      status text, payment_method text, created_at timestamptz, paymongo_checkout_session_id text
    );
    create table public.orders (like public.checkout_batches, checkout_batch_id uuid);
    insert into cron.job values (
      1, 'hyperion-expire-abandoned-paymongo-checkouts', '*/5 * * * *',
      E'\\n  select net.http_post() as request_id; \\n'
    );
  `)
  await db.exec(await readFile(new URL('../../supabase/migrations/20261129081000_skip_empty_legacy_checkout_cleanup.sql', import.meta.url), 'utf8'))
  const { command, schedule } = (await db.query('select command, schedule from cron.job')).rows[0]
  assert.equal(schedule, '*/5 * * * *', 'The existing cleanup cadence is retained')
  const count = async () => (await db.query('select count(*)::int as total from sent_requests')).rows[0].total
  const sweep = () => db.exec(command)

  await sweep()
  assert.equal(await count(), 0, 'An empty sweep never queues a network request')
  await db.exec(`
    insert into checkout_batches values
      ('pending', 'PayMongo Checkout', now() - interval '29 minutes', 'young'),
      ('cancelled', 'PayMongo Checkout', now() - interval '1 hour', 'done'),
      ('pending', 'PayMongo Checkout', now() - interval '1 hour', null);
    insert into orders values
      ('pending', 'Manual QR', now() - interval '1 hour', 'manual', null),
      ('pending', 'PayMongo Checkout', now() - interval '1 hour', 'linked', '00000000-0000-0000-0000-000000000001');
  `)
  await sweep()
  assert.equal(await count(), 0, 'Young, completed, unbound, manually paid and batch-linked records do not wake cleanup')
  await db.exec("insert into checkout_batches values ('pending','PayMongo Checkout',now()-interval '31 minutes','batch')")
  await sweep()
  assert.equal(await count(), 1, 'An eligible batch wakes the original cleanup request')
  await db.exec("update checkout_batches set status='cancelled' where paymongo_checkout_session_id='batch'")
  await db.exec("insert into orders values ('pending','PayMongo Checkout',now()-interval '31 minutes','standalone',null)")
  await sweep()
  assert.equal(await count(), 2, 'An eligible standalone order also wakes cleanup')
  console.log('PASS: empty legacy checkout sweeps skip Edge calls; eligible batches and orders retain the five-minute cleanup.')
} finally {
  await db.close()
}
