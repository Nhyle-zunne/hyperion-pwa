begin;
set local lock_timeout = '5s';

-- The existing cron command holds the endpoint, Vault secret references and
-- timeout. Wrap that command so empty legacy checkout sweeps stay in Postgres.
do $migration$
declare
  existing_job cron.job%rowtype;
begin
  select * into existing_job
  from cron.job
  where jobname = 'hyperion-expire-abandoned-paymongo-checkouts';

  if existing_job.jobid is null
     or existing_job.command !~* '^[[:space:]]*select[[:space:]]+net\.http_post\(' then
    raise exception 'Unexpected legacy PayMongo cleanup command; no changes applied';
  end if;

  perform cron.alter_job(job_id => existing_job.jobid, command => format($job$
    select case when exists (
      select 1 from public.checkout_batches
      where status = 'pending'
        and payment_method = 'PayMongo Checkout'
        and created_at < now() - interval '30 minutes'
        and paymongo_checkout_session_id is not null
    ) or exists (
      select 1 from public.orders
      where status = 'pending'
        and payment_method = 'PayMongo Checkout'
        and checkout_batch_id is null
        and created_at < now() - interval '30 minutes'
        and paymongo_checkout_session_id is not null
    ) then (%s) end as request_id;
  $job$, rtrim(existing_job.command, E' \t\r\n;')));
end
$migration$;

commit;
