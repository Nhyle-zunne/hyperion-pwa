begin;
set local lock_timeout = '5s';

-- Cloud learning progress now keeps one current owner-bound backup. All
-- historical recovery revisions remain untouched until a separately approved
-- recovery/export and cleanup process has been verified.
-- Keep the existing canonicalization and merge/tombstone safeguards: an older
-- device must not erase bookmarks or mistakes simply by omitting a section.
create or replace function public.preserve_learning_progress() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception using errcode='22023',message='Progress ownership cannot be changed.';
  end if;
  if public.canonical_learning_progress(new.data) = public.canonical_learning_progress(old.data) then
    return new;
  end if;
  new.data := public.prepare_learning_progress(old.data,new.data);
  -- No new full historical revision. The current row, on-device encrypted
  -- backups, and all pre-existing recovery records remain available.
  return new;
end $$;
revoke all on function public.preserve_learning_progress() from public, anon, authenticated;
grant execute on function public.preserve_learning_progress() to service_role;
commit;
