-- Doodle sit-out volunteers: which player gave up a Doodle registration for
-- which session, kept apart from ordinary cancellations and from attendance.
--
-- save_doodle_changes replaces the save_doodle Edge Function's separate
-- requests with one transaction: availability, changelog, sit-outs and audit
-- succeed or fail together.

begin;

create table if not exists public.doodle_sit_out_volunteers (
  player_id uuid not null references public.players(id) on delete cascade,
  session_date date not null,
  created_at timestamptz not null default now(),
  primary key (player_id, session_date)
);

create index if not exists doodle_sit_out_volunteers_date_idx
  on public.doodle_sit_out_volunteers (session_date);

alter table public.doodle_sit_out_volunteers enable row level security;

-- Readable by every member; written only through save_doodle_changes.
drop policy if exists doodle_sit_out_volunteers_read on public.doodle_sit_out_volunteers;
create policy doodle_sit_out_volunteers_read on public.doodle_sit_out_volunteers
  for select using (public.has_active_access());

create or replace function public.save_doodle_changes(
  p_year_month text,
  p_entries jsonb,
  p_changes jsonb,
  p_sit_outs jsonb,
  p_actor_user_id uuid,
  p_actor_player_id uuid,
  p_is_admin boolean
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  month_start date;
  month_end date;
  item jsonb;
  target_id uuid;
  session_day date;
  touched uuid[] := '{}';
begin
  if coalesce(p_year_month, '') !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'Invalid doodle month';
  end if;
  month_start := (p_year_month || '-01')::date;
  month_end := (month_start + interval '1 month')::date;

  for item in select value from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb))
  loop
    target_id := public.resolve_legacy_player_id(item->>'name');
    if not p_is_admin and target_id is distinct from p_actor_player_id then
      raise exception 'You can only change your own doodle availability';
    end if;
    delete from public.doodle_availability
    where player_id = target_id
      and availability_date >= month_start
      and availability_date < month_end;
    insert into public.doodle_availability (availability_date, player_id)
    select value::date, target_id
    from jsonb_array_elements_text(coalesce(item->'selectedDates', '[]'::jsonb))
    on conflict do nothing;
    touched := touched || target_id;
  end loop;

  for item in select value from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb))
  loop
    target_id := public.resolve_legacy_player_id(item->>'playerName');
    if not p_is_admin and target_id is distinct from p_actor_player_id then
      raise exception 'You can only change your own doodle availability';
    end if;
    insert into public.doodle_changelog (year_month, player_id, selected_added, selected_removed)
    values (
      p_year_month,
      target_id,
      array(select jsonb_array_elements_text(coalesce(item->'selectedAdded', '[]'::jsonb)))::date[],
      array(select jsonb_array_elements_text(coalesce(item->'selectedRemoved', '[]'::jsonb)))::date[]
    );
  end loop;

  for item in select value from jsonb_array_elements(coalesce(p_sit_outs, '[]'::jsonb))
  loop
    target_id := public.resolve_legacy_player_id(item->>'name');
    if not p_is_admin and target_id is distinct from p_actor_player_id then
      raise exception 'You can only change your own doodle availability';
    end if;
    session_day := (item->>'date')::date;
    if session_day < month_start or session_day >= month_end then
      raise exception 'Sit-out date % is not in %', session_day, p_year_month;
    end if;
    if extract(isodow from session_day) not in (2, 4) then
      raise exception 'Sit-out date % is not a Tuesday or Thursday', session_day;
    end if;
    if session_day < current_date then
      raise exception 'Sit-out date % is in the past', session_day;
    end if;

    if (item->>'volunteered')::boolean then
      if exists (
        select 1 from public.doodle_availability
        where player_id = target_id and availability_date = session_day
      ) then
        raise exception 'Player is still registered on %', session_day;
      end if;
      insert into public.doodle_sit_out_volunteers (player_id, session_date)
      values (target_id, session_day)
      on conflict do nothing;
    else
      delete from public.doodle_sit_out_volunteers
      where player_id = target_id and session_date = session_day;
    end if;
    touched := touched || target_id;
  end loop;

  -- A recorded sit-out must be undone explicitly before registering again.
  if exists (
    select 1
    from public.doodle_availability a
    join public.doodle_sit_out_volunteers v
      on v.player_id = a.player_id and v.session_date = a.availability_date
    where a.player_id = any(touched)
      and a.availability_date >= greatest(month_start, current_date)
      and a.availability_date < month_end
  ) then
    raise exception 'Undo the sit-out before registering again';
  end if;

  insert into public.audit_events (
    actor_user_id, actor_player_id, action, entity_type, entity_id, after_data
  ) values (
    p_actor_user_id, p_actor_player_id, 'save', 'doodle', p_year_month,
    jsonb_build_object(
      'entries', jsonb_array_length(coalesce(p_entries, '[]'::jsonb)),
      'changes', jsonb_array_length(coalesce(p_changes, '[]'::jsonb)),
      'sit_outs', jsonb_array_length(coalesce(p_sit_outs, '[]'::jsonb))
    )
  );

  return jsonb_build_object('saved', true);
end;
$$;

revoke all on function public.save_doodle_changes(text, jsonb, jsonb, jsonb, uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.save_doodle_changes(text, jsonb, jsonb, jsonb, uuid, uuid, boolean)
  to service_role;

commit;
