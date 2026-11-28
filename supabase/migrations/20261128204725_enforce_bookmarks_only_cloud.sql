begin;
set local lock_timeout = '5s';

-- Production migration version 20261128204725.
-- Clamp every privileged insert/update to bookmark data, including legacy
-- incremental RPCs. This runs AFTER the existing bookmark-preservation trigger.
-- Existing rows are not bulk-updated by this migration. Any subsequent
-- progress-row write is immediately clamped; preflight must precede rollout.
create or replace function public.bookmarks_only_learning_progress(p_data jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  saved_bookmarks jsonb;
  raw_ledger jsonb;
  bookmark_markers jsonb;
  validated_ledger text;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or
     p_data->>'version' is distinct from '1' or
     jsonb_typeof(p_data->'storage') is distinct from 'object' then
    raise exception using errcode='22023',message='Invalid bookmarks-only progress snapshot.';
  end if;
  saved_bookmarks := coalesce(p_data->'storage'->'hyperion-bookmarks','null'::jsonb);
  raw_ledger := public.progress_json_or_null(p_data->'storage'->>'hyperion-progress-deletions');
  if p_data->'storage'->>'hyperion-progress-deletions' is not null and
     jsonb_typeof(raw_ledger) is distinct from 'object' then
    raise exception using errcode='22023',message='Invalid bookmarks-only deletion ledger.';
  end if;
  bookmark_markers := coalesce(raw_ledger->'bookmarks','{}'::jsonb);
  if jsonb_typeof(bookmark_markers) <> 'object' then
    raise exception using errcode='22023',message='Invalid bookmark deletion markers.';
  end if;
  validated_ledger := public.merge_learning_progress_deletions(
    null,jsonb_build_object('version',1,'bookmarks',bookmark_markers)::text
  );
  return jsonb_build_object(
    'version',1,
    'savedAt',coalesce(p_data->'savedAt','0'::jsonb),
    'activeSessionChangedAt',0,
    'activeSession','null'::jsonb,
    'changedSections','[]'::jsonb,
    'storage',jsonb_build_object(
      'hyperion-bookmarks',saved_bookmarks,
      'hyperion-progress-deletions',to_jsonb(validated_ledger)
    )
  );
end $$;
revoke all on function public.bookmarks_only_learning_progress(jsonb) from public, anon, authenticated;
grant execute on function public.bookmarks_only_learning_progress(jsonb) to service_role;

create or replace function public.clamp_learning_progress_to_bookmarks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.data := public.bookmarks_only_learning_progress(new.data);
  return new;
end $$;
revoke all on function public.clamp_learning_progress_to_bookmarks() from public, anon, authenticated;
grant execute on function public.clamp_learning_progress_to_bookmarks() to service_role;

drop trigger if exists zz_learning_progress_bookmarks_only on public.user_learning_progress;
create trigger zz_learning_progress_bookmarks_only
before insert or update on public.user_learning_progress
for each row execute function public.clamp_learning_progress_to_bookmarks();
commit;
