-- An import issues many INSERT ... ON CONFLICT statements, each of which fires
-- both INSERT and UPDATE statement triggers even when no rows changed.
begin;

alter function public.import_legacy_dataset(jsonb) rename to import_legacy_dataset_rows;
revoke all on function public.import_legacy_dataset_rows(jsonb) from public, anon, authenticated, service_role;

create function public.import_legacy_dataset(payload jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  result jsonb;
  dirty boolean;
begin
  -- set_config, not a function SET clause: non-superusers (Supabase SQL Editor)
  -- may not attach custom parameters to functions. Errors roll the value back.
  perform set_config('mexicano.summary_batch', 'clean', true);
  result := public.import_legacy_dataset_rows(payload);
  dirty := current_setting('mexicano.summary_batch') = 'dirty';
  perform set_config('mexicano.summary_batch', '', true);
  if dirty then
    perform public.rebuild_home_summaries();
    perform public.rebuild_player_totals_summary();
  end if;
  return result;
end;
$$;

revoke all on function public.import_legacy_dataset(jsonb) from public, anon, authenticated;
grant execute on function public.import_legacy_dataset(jsonb) to service_role;

-- Only actual row changes can make a batch dirty. The importer upserts by
-- date, round/order and team/position, so those keys never move on update.
create function public.mark_tournament_summary_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_table_name = 'tournaments' then
    if coalesce(old.status = 'completed', false) = coalesce(new.status = 'completed', false) then
      return null;
    end if;
  elsif tg_table_name = 'matches' then
    if (coalesce(old.score_team_1, 0), coalesce(old.score_team_2, 0))
       is not distinct from (coalesce(new.score_team_1, 0), coalesce(new.score_team_2, 0)) then
      return null;
    end if;
  else
    if old.player_id is not distinct from new.player_id then
      return null;
    end if;
    if not exists (
      select 1 from public.matches
      where id = coalesce(new.match_id, old.match_id)
        and (score_team_1 <> 0 or score_team_2 <> 0)
    ) then
      return null;
    end if;
  end if;
  perform set_config('mexicano.summary_batch', 'dirty', true);
  return null;
end;
$$;

revoke all on function public.mark_tournament_summary_change() from public, anon, authenticated;

create trigger tournaments_mark_summary_change after insert or update or delete on public.tournaments
for each row when (current_setting('mexicano.summary_batch', true) = 'clean')
execute function public.mark_tournament_summary_change();

create trigger matches_mark_summary_change after insert or update or delete on public.matches
for each row when (current_setting('mexicano.summary_batch', true) = 'clean')
execute function public.mark_tournament_summary_change();

create trigger match_players_mark_summary_change after insert or update or delete on public.match_players
for each row when (current_setting('mexicano.summary_batch', true) = 'clean')
execute function public.mark_tournament_summary_change();

-- Keep immediate statement-level refreshes for writes outside the import RPC.
create or replace function public.refresh_home_derived_tables()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('mexicano.summary_batch', true), '') not in ('clean', 'dirty') then
    perform public.rebuild_home_summaries();
  end if;
  return null;
end;
$$;

create or replace function public.refresh_player_totals_derived()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('mexicano.summary_batch', true), '') not in ('clean', 'dirty') then
    perform public.rebuild_player_totals_summary();
  end if;
  return null;
end;
$$;

commit;
