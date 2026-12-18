-- Backfill 2026 Doodle sit-out volunteers (57 player/date pairs).
--
-- Run in the Supabase SQL Editor after migration
-- 20261218090000_doodle_sit_out_volunteers.sql.
-- Source annotations (* on Chris Jul 16 and Peter Oct 6, † on Christian
-- Linkhusen Dec 3 and Gusztav Locsei Dec 10) are dropped; they do not change
-- names or counts. Names are the players.name values (e.g. Mindaugas
-- Kuciauskas = Mino, Peter Møgeltoft = Peter, Enrique Marina Herranz = Kikke).
-- Names must match a roster player exactly (case-insensitive). Any unmatched
-- name aborts the script before anything is inserted. Reruns insert nothing.
-- Only doodle_sit_out_volunteers is written.

drop table if exists pg_temp.sit_out_backfill;
create temp table sit_out_backfill (player_name text not null, session_date date not null);

insert into sit_out_backfill (player_name, session_date) values
  ('Mark Brooks', '2026-01-29'),
  ('Chris', '2026-01-22'),
  ('Morten Westergaard', '2026-01-22'),
  ('Mino', '2026-01-20'),
  ('Peter', '2026-02-12'),
  ('Mark Brooks', '2026-02-05'),
  ('Nikolaj', '2026-02-05'),
  ('Ulrik', '2026-02-05'),
  ('Peter', '2026-04-23'),
  ('Mino', '2026-04-23'),
  ('Kasper Arp', '2026-05-07'),
  ('Mads Prebensen', '2026-05-07'),
  ('Christian Wennergren', '2026-05-12'),
  ('Mattijs', '2026-05-12'),
  ('Morten Sunesen', '2026-05-26'),
  ('Morten Sunesen', '2026-05-28'),
  ('Gusztav Locsei', '2026-06-30'),
  ('Christian Wennergren', '2026-06-30'),
  ('Kikke', '2026-06-30'),
  ('Chris', '2026-07-16'),
  ('Mino', '2026-07-21'),
  ('Jonas', '2026-07-21'),
  ('Ulrik', '2026-08-04'),
  ('Jonas', '2026-08-06'),
  ('Gusztav Locsei', '2026-08-18'),
  ('Kasper Arp', '2026-08-25'),
  ('Peter', '2026-08-25'),
  ('Kikke', '2026-09-10'),
  ('Gusztav Locsei', '2026-09-15'),
  ('Mino', '2026-09-15'),
  ('Ulrik', '2026-09-15'),
  ('Peter', '2026-09-17'),
  ('Peter', '2026-09-29'),
  ('Peter', '2026-10-06'),
  ('Peter', '2026-10-15'),
  ('Christian Wennergren', '2026-10-22'),
  ('Jonas', '2026-11-17'),
  ('Jonas', '2026-11-24'),
  ('Georgios', '2026-11-24'),
  ('Hugo Pereira', '2026-11-24'),
  ('Ulrik', '2026-11-24'),
  ('Christian Wennergren', '2026-11-26'),
  ('Peter', '2026-11-26'),
  ('Christian Linkhusen', '2026-12-03'),
  ('Peter', '2026-12-03'),
  ('Gusztav Locsei', '2026-12-08'),
  ('Peter', '2026-12-10'),
  ('Gusztav Locsei', '2026-12-10'),
  ('Peter', '2026-12-17'),
  ('Mark Brooks', '2026-02-24'),
  ('Ulrik', '2026-03-03'),
  ('Christian Wennergren', '2026-03-10'),
  ('Morten Sunesen', '2026-03-10'),
  ('Kasper Arp', '2026-03-12'),
  ('Morten Sunesen', '2026-03-12'),
  ('Ulrik', '2026-06-30'),
  ('Ulrik', '2026-09-01');

do $$
declare
  unmatched text;
begin
  select string_agg(distinct b.player_name, ', ' order by b.player_name) into unmatched
  from sit_out_backfill b
  where not exists (select 1 from public.players p where lower(p.name) = lower(b.player_name));
  if unmatched is not null then
    raise exception 'Backfill aborted, players not found in roster: %', unmatched;
  end if;
end;
$$;

with resolved as (
  select p.id as player_id, b.session_date
  from sit_out_backfill b
  join public.players p on lower(p.name) = lower(b.player_name)
),
inserted as (
  insert into public.doodle_sit_out_volunteers (player_id, session_date)
  select player_id, session_date from resolved
  on conflict (player_id, session_date) do nothing
  returning 1
)
select
  (select count(*) from sit_out_backfill)::int as supplied,
  (select count(*) from inserted)::int as inserted,
  ((select count(*) from resolved r
    join public.doodle_sit_out_volunteers v
      on v.player_id = r.player_id and v.session_date = r.session_date)
   + (select count(*) from inserted))::int as present;
