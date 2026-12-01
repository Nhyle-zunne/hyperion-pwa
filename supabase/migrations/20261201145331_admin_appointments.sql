-- Serialize appointments with existing checkout and retention deletion intents.
create function public.set_hyperion_admin_appointment(p_user_id uuid, p_email text, p_enabled boolean)
returns text language plpgsql security definer
set search_path to 'pg_catalog','public','pg_temp'
as $$
declare
  v_email text;
  v_confirmed_at timestamptz;
  v_metadata jsonb;
begin
  if p_user_id is null or nullif(btrim(p_email),'') is null or p_enabled is null then
    raise exception 'Invalid appointment' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hyperion-checkout-account:'||p_user_id::text,0));
  select email, email_confirmed_at, raw_app_meta_data
    into v_email, v_confirmed_at, v_metadata from auth.users where id=p_user_id for update;
  if not found or lower(btrim(v_email)) is distinct from lower(btrim(p_email)) then
    return 'account_changed';
  end if;
  if p_enabled and v_confirmed_at is null then
    return 'email_unverified';
  end if;
  if p_enabled and exists (
    select 1 from public.checkout_account_deletion_holds where user_id=p_user_id and expires_at>now()
  ) then
    return 'deletion_pending';
  end if;
  if coalesce(v_metadata->'hyperion_admin' = 'true'::jsonb, false) <> p_enabled then
    update auth.users
      set raw_app_meta_data = coalesce(v_metadata,'{}'::jsonb) || jsonb_build_object('hyperion_admin',p_enabled),
          updated_at = now()
      where id=p_user_id;
  end if;
  return 'updated';
end;
$$;

revoke all on function public.set_hyperion_admin_appointment(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.set_hyperion_admin_appointment(uuid,text,boolean) to service_role;

create or replace function public.begin_checkout_account_deletion(p_user_id uuid,p_reason text)
returns boolean language plpgsql security definer
set search_path to 'pg_catalog','public','pg_temp'
as $$
declare v_app_metadata jsonb;
begin
  if p_user_id is null or p_reason is null or p_reason not in ('customer','retention') then
    raise exception 'Invalid account deletion hold' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hyperion-checkout-account:'||p_user_id::text,0));
  select raw_app_meta_data into v_app_metadata from auth.users where id=p_user_id for update;
  if not found then return false; end if;
  if exists(select 1 from public.manual_checkout_claims where user_id=p_user_id
    and (status='pending_verification' or (status='awaiting_proof' and expires_at>now())))
    or exists(select 1 from public.orders where user_id=p_user_id and status in ('pending','submitted'))
    or exists(select 1 from public.lifetime_orders where user_id=p_user_id and status='pending') then
    return false;
  end if;
  if p_reason='retention' and (
    v_app_metadata->'hyperion_admin' = 'true'::jsonb
    or
    exists(select 1 from public.lifetime_entitlements where user_id=p_user_id and status='active')
    or exists(select 1 from public.entitlements where user_id=p_user_id and status='active' and expires_at>now())
    or exists(select 1 from public.google_play_entitlements where user_id=p_user_id and status='active' and expires_at>now())
  ) then return false; end if;
  insert into public.checkout_account_deletion_holds(user_id,reason,expires_at)
    values(p_user_id,p_reason,now()+interval '10 minutes')
  on conflict(user_id) do update set reason=excluded.reason,expires_at=excluded.expires_at;
  return true;
end;
$$;
