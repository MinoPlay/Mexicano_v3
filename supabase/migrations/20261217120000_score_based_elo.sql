begin;

alter table public.player_tournament_elo
  add column if not exists score_elo double precision,
  add column if not exists previous_score_elo double precision,
  add column if not exists team_elo double precision,
  add column if not exists previous_team_elo double precision;

alter table public.player_monthly_summary
  add column if not exists score_elo double precision,
  add column if not exists previous_score_elo double precision,
  add column if not exists team_elo double precision,
  add column if not exists previous_team_elo double precision;

create or replace view public.player_current_elo
with (security_invoker = true) as
select distinct on (p.player_id)
  p.player_id, p.tournament_date, p.elo, p.previous_elo, p.score_elo, p.previous_score_elo,
  p.team_elo, p.previous_team_elo
from public.player_tournament_elo p
order by p.player_id, p.tournament_date desc;

-- Replays one non-Classic rating ('score' or 'team') from 1000 in integer cents.
create or replace function public.alt_elo_timeline(p_track text)
returns table (player_id uuid, tournament_date date, alt_elo double precision, previous_alt_elo double precision)
language plpgsql stable security invoker
set search_path = public
as $$
declare
  ids uuid[];
  ratings integer[];
  prior integer[];
  played integer[] := '{}';
  day date;
  rec record;
  p integer;
  gap double precision;
  residual double precision;
  a_won boolean;
  gap_a integer;
  gap_b integer;
  pool integer;
  a_first integer;
  b_first integer;
begin
  select array_agg(distinct mp.player_id order by mp.player_id) into ids from public.match_players mp;
  if ids is null then return; end if;
  ratings := array_fill(100000, array[cardinality(ids)]);
  prior := ratings;

  for rec in
    with idx as (select u.id, u.n::integer from unnest(ids) with ordinality as u(id, n))
    select t.tournament_date as d, m.score_team_1 as s1, m.score_team_2 as s2,
      max(idx.n) filter (where mp.team = 1 and mp.position = 1) as a1,
      max(idx.n) filter (where mp.team = 1 and mp.position = 2) as a2,
      max(idx.n) filter (where mp.team = 2 and mp.position = 1) as b1,
      max(idx.n) filter (where mp.team = 2 and mp.position = 2) as b2
    from public.matches m
    join public.tournaments t on t.id = m.tournament_id
    join public.match_players mp on mp.match_id = m.id
    join idx on idx.id = mp.player_id
    where not (m.score_team_1 = 0 and m.score_team_2 = 0)
    group by m.id, t.tournament_date, m.round_number, m.match_order, m.score_team_1, m.score_team_2
    having count(distinct mp.player_id) = 4
    order by t.tournament_date, m.round_number, m.match_order, m.id
  loop
    if p_track = 'score' and (rec.s1 < 0 or rec.s2 < 0 or rec.s1 + rec.s2 <> 25) then
      raise exception 'Score-based Elo requires scores totaling 25; received %-% on %', rec.s1, rec.s2, rec.d;
    end if;

    if day is distinct from rec.d then
      foreach p in array played loop
        player_id := ids[p];
        tournament_date := day;
        alt_elo := ratings[p] / 100.0;
        previous_alt_elo := prior[p] / 100.0;
        return next;
        prior[p] := ratings[p];
      end loop;
      played := '{}';
      day := rec.d;
    end if;

    gap := (ratings[rec.b1] + ratings[rec.b2] - ratings[rec.a1] - ratings[rec.a2]) / 80000.0;
    if p_track = 'score' then
      if rec.s1 > rec.s2 then gap := -gap; end if;
      residual := 3200 * (least(rec.s1, rec.s2) / 25::double precision - 1 / (1 + power(10::double precision, gap)));
      a_first := (sign(residual) * floor(abs(residual) + 0.5))::integer;
      if rec.s1 > rec.s2 then a_first := -a_first; end if;
      b_first := -a_first;
      pool := 2 * a_first;
    elsif rec.s1 = rec.s2 then
      pool := 0;
      a_first := 0;
      b_first := 0;
    else
      -- Team Elo: rate from the winner's side; the margin is ignored.
      a_won := rec.s1 > rec.s2;
      if not a_won then gap := -gap; end if;
      gap_a := ratings[rec.a1] - ratings[rec.a2];
      gap_b := ratings[rec.b1] - ratings[rec.b2];
      residual := 6400 * (1 - 1 / (1 + power(10::double precision, gap)));
      pool := case when gap_a = 0 or gap_b = 0 then 2 * floor(residual / 2 + 0.5)
        else floor(residual + 0.5) end;
      a_first := floor(pool / (1 + power(10::double precision, -abs(gap_a) / 80000.0)) + 0.5);
      b_first := floor(pool / (1 + power(10::double precision, -abs(gap_b) / 80000.0)) + 0.5);
      if (gap_a < 0) <> a_won then a_first := pool - a_first; end if;
      if (gap_b < 0) = a_won then b_first := pool - b_first; end if;
      if a_won then
        b_first := -b_first;
      else
        a_first := -a_first;
        pool := -pool;
      end if;
    end if;
    ratings[rec.a1] := ratings[rec.a1] + a_first;
    ratings[rec.a2] := ratings[rec.a2] + pool - a_first;
    ratings[rec.b1] := ratings[rec.b1] + b_first;
    ratings[rec.b2] := ratings[rec.b2] - pool - b_first;

    foreach p in array array[rec.a1, rec.a2, rec.b1, rec.b2] loop
      if not (p = any(played)) then played := played || p; end if;
    end loop;
  end loop;

  foreach p in array played loop
    player_id := ids[p];
    tournament_date := day;
    alt_elo := ratings[p] / 100.0;
    previous_alt_elo := prior[p] / 100.0;
    return next;
  end loop;
end;
$$;

do $$
begin
  if to_regprocedure('public.rebuild_classic_home_summaries()') is null then
    alter function public.rebuild_home_summaries() rename to rebuild_classic_home_summaries;
  end if;
end;
$$;

create or replace function public.rebuild_home_summaries()
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  perform public.rebuild_classic_home_summaries();

  update public.player_tournament_elo p
  set score_elo = s.alt_elo, previous_score_elo = s.previous_alt_elo
  from public.alt_elo_timeline('score') s
  where p.player_id = s.player_id and p.tournament_date = s.tournament_date;

  update public.player_tournament_elo p
  set team_elo = s.alt_elo, previous_team_elo = s.previous_alt_elo
  from public.alt_elo_timeline('team') s
  where p.player_id = s.player_id and p.tournament_date = s.tournament_date;

  with month_elo as (
    select distinct on (player_id, to_char(tournament_date, 'YYYY-MM'))
      player_id, to_char(tournament_date, 'YYYY-MM') as year_month, score_elo, team_elo,
      first_value(previous_score_elo) over (
        partition by player_id, to_char(tournament_date, 'YYYY-MM') order by tournament_date
      ) as previous_score_elo,
      first_value(previous_team_elo) over (
        partition by player_id, to_char(tournament_date, 'YYYY-MM') order by tournament_date
      ) as previous_team_elo
    from public.player_tournament_elo
    where score_elo is not null or team_elo is not null
    order by player_id, to_char(tournament_date, 'YYYY-MM'), tournament_date desc
  )
  update public.player_monthly_summary m
  set score_elo = e.score_elo, previous_score_elo = e.previous_score_elo,
    team_elo = e.team_elo, previous_team_elo = e.previous_team_elo
  from month_elo e
  where m.player_id = e.player_id and m.year_month = e.year_month;

  update public.home_route_summary h set
    latest_tournament = coalesce((
      select jsonb_agg(r.value || jsonb_build_object('score_elo', p.score_elo, 'previous_score_elo', p.previous_score_elo,
        'team_elo', p.team_elo, 'previous_team_elo', p.previous_team_elo) order by r.ordinality)
      from jsonb_array_elements(h.latest_tournament) with ordinality r
      join public.player_tournament_elo p on p.player_id = (r.value->>'player_id')::uuid
        and p.tournament_date = h.latest_tournament_date
    ), '[]'::jsonb),
    current_month = coalesce((
      select jsonb_agg(to_jsonb(m) - 'updated_at' - 'year_month' order by m.points desc)
      from public.player_monthly_summary m where m.year_month = h.current_year_month
    ), '[]'::jsonb),
    previous_month = coalesce((
      select jsonb_agg(to_jsonb(m) - 'updated_at' - 'year_month' order by m.points desc)
      from public.player_monthly_summary m where m.year_month = h.previous_year_month
    ), '[]'::jsonb)
  where h.id = 1;
end;
$$;

revoke all on function public.alt_elo_timeline(text) from public, anon, authenticated;
revoke all on function public.rebuild_classic_home_summaries() from service_role;
revoke all on function public.rebuild_home_summaries() from public, anon, authenticated;
grant execute on function public.rebuild_home_summaries() to service_role;

select public.rebuild_home_summaries();
commit;
