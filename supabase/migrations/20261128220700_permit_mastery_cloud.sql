begin;
set local lock_timeout = '5s';

-- Add one small account-owned mastery collection to the existing bookmarks-only
-- row. No existing rows are rewritten; legacy bookmark-only clients retain it.
create or replace function public.bookmarks_only_learning_progress(p_data jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  saved_bookmarks jsonb;
  raw_ledger jsonb;
  bookmark_markers jsonb;
  validated_ledger text;
  saved_mastery jsonb;
  mastery_items jsonb;
  mark jsonb;
  track text;
  question_id text;
  id_pattern text;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or
     p_data->>'version' is distinct from '1' or
     jsonb_typeof(p_data->'storage') is distinct from 'object' then
    raise exception using errcode='22023',message='Invalid bookmarks/mastery progress snapshot.';
  end if;
  saved_bookmarks := coalesce(p_data->'storage'->'hyperion-bookmarks','null'::jsonb);
  raw_ledger := public.progress_json_or_null(p_data->'storage'->>'hyperion-progress-deletions');
  if p_data->'storage'->>'hyperion-progress-deletions' is not null and
     jsonb_typeof(raw_ledger) is distinct from 'object' then
    raise exception using errcode='22023',message='Invalid bookmarks deletion ledger.';
  end if;
  bookmark_markers := coalesce(raw_ledger->'bookmarks','{}'::jsonb);
  if jsonb_typeof(bookmark_markers) <> 'object' then
    raise exception using errcode='22023',message='Invalid bookmark deletion markers.';
  end if;
  validated_ledger := public.merge_learning_progress_deletions(
    null,jsonb_build_object('version',1,'bookmarks',bookmark_markers)::text
  );

  saved_mastery := coalesce(p_data->'storage'->'hyperion-mastered','null'::jsonb);
  if saved_mastery <> 'null'::jsonb then
    if jsonb_typeof(saved_mastery) <> 'string' or
       length(p_data->'storage'->>'hyperion-mastered') > 262144 then
      raise exception using errcode='22023',message='Invalid mastery payload.';
    end if;
    mastery_items := public.progress_json_or_null(p_data->'storage'->>'hyperion-mastered');
    if jsonb_typeof(mastery_items) is distinct from 'array' or jsonb_array_length(mastery_items) > 3000 then
      raise exception using errcode='22023',message='Invalid mastery records.';
    end if;
    for mark in select value from jsonb_array_elements(mastery_items) loop
      track := mark->>'track_id';
      question_id := mark->>'question_id';
      id_pattern := case track
        when 'DECK_OIC_NW' then '^D-F[1-3]-C[0-9]+(-P[0-9]+)?-[0-9]{3,}$'
        when 'GMDSS_GOC' then '^G-C[12]-P[0-9]+-[0-9]{3,}$'
        when 'ENGINE_OIC_EW' then '^EW-C[0-9]+-[0-9]{3,}$'
        when 'DECK_MGT' then '^DM-C[0-9]+-[0-9]{3,}$'
        when 'ENGINE_MGT' then '^EM-C[0-9]+-[0-9]{3,}$'
        else null end;
      if jsonb_typeof(mark) <> 'object' or
         id_pattern is null or question_id is null or length(question_id) > 160 or
         question_id !~ id_pattern or
         jsonb_typeof(mark->'mastered') is distinct from 'boolean' or
         jsonb_typeof(mark->'changed_at_ms') is distinct from 'number' or
         (mark->>'changed_at_ms') !~ '^[0-9]{1,15}$' or
         (mark->>'changed_at_ms')::numeric < 1 then
        raise exception using errcode='22023',message='Invalid mastery record.';
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'version',1,
    'savedAt',coalesce(p_data->'savedAt','0'::jsonb),
    'activeSessionChangedAt',0,
    'activeSession','null'::jsonb,
    'changedSections','[]'::jsonb,
    'storage',jsonb_build_object(
      'hyperion-bookmarks',saved_bookmarks,
      'hyperion-progress-deletions',to_jsonb(validated_ledger),
      'hyperion-mastered',saved_mastery
    )
  );
end $$;
revoke all on function public.bookmarks_only_learning_progress(jsonb) from public, anon, authenticated;
grant execute on function public.bookmarks_only_learning_progress(jsonb) to service_role;

create or replace function public.clamp_learning_progress_to_bookmarks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- An older client knows only bookmarks. Never interpret its missing mastery
  -- field as a command to erase records or unmark tombstones from a newer app.
  if tg_op = 'UPDATE' and
     coalesce(jsonb_typeof(new.data->'storage'->'hyperion-mastered'),'null') = 'null' and
     old.data->'storage' ? 'hyperion-mastered' then
    new.data := jsonb_set(new.data,'{storage,hyperion-mastered}',old.data->'storage'->'hyperion-mastered',true);
  end if;
  new.data := public.bookmarks_only_learning_progress(new.data);
  return new;
end $$;
revoke all on function public.clamp_learning_progress_to_bookmarks() from public, anon, authenticated;
grant execute on function public.clamp_learning_progress_to_bookmarks() to service_role;
commit;
