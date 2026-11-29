begin;
set local lock_timeout = '5s';

-- New hosted checkout sessions are disabled. Retire the regular PayMongo
-- sweeper only after its queue is clear. Preserve the existing job definition
-- for rollback and keep historical verification, cancellation and webhooks.
do $migration$
declare
  legacy_job_id bigint;
begin
  if exists (
    select 1 from public.checkout_batches
    where status = 'pending' and payment_method = 'PayMongo Checkout'
  ) or exists (
    select 1 from public.orders
    where status = 'pending' and payment_method = 'PayMongo Checkout'
  ) then
    raise exception 'Pending legacy PayMongo checkout found; reconcile it before retiring the schedule.';
  end if;

  select jobid into legacy_job_id
  from cron.job
  where jobname = 'hyperion-expire-abandoned-paymongo-checkouts' and active;

  if legacy_job_id is not null then
    perform cron.alter_job(job_id => legacy_job_id, active => false);
  end if;
end
$migration$;

commit;
