import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { calculateAllEloRankings, getEloSnapshots, getScoreEloSnapshots, getTrackEloSnapshots } from '../js/services/elo.js';
import { loadAllMatches } from './helpers/load-matches.js';

const MIGRATION = path.resolve('supabase/migrations/20260930150000_route_scoped_reads.sql');
const PERF_MIGRATION = path.resolve('supabase/migrations/20261104080000_tournament_index_perf.sql');

const BASE_SCHEMA = `
  create role anon; create role authenticated; create role service_role;
  create table public.players (id uuid primary key, name text not null unique, active boolean not null default true);
  create table public.tournaments (
    id uuid primary key default gen_random_uuid(),
    tournament_date date not null unique,
    status text not null default 'planned',
    current_round_number integer
  );
  create table public.tournament_players (
    tournament_id uuid not null references public.tournaments(id) on delete cascade,
    player_id uuid not null references public.players(id),
    seed_position integer, confirmed boolean not null default false,
    primary key (tournament_id, player_id)
  );
  create table public.matches (
    id uuid primary key default gen_random_uuid(),
    tournament_id uuid not null references public.tournaments(id) on delete cascade,
    round_number integer not null, match_order integer not null,
    score_team_1 integer not null, score_team_2 integer not null,
    unique (tournament_id, round_number, match_order)
  );
  create table public.match_players (
    match_id uuid not null references public.matches(id) on delete cascade,
    player_id uuid not null references public.players(id),
    team smallint not null, position smallint not null,
    primary key (match_id, team, position)
  );
`;

function uuidFor(prefix, n) {
  return `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

async function seed(db, matches, { roster = {} } = {}) {
  const names = [...new Set(matches.flatMap((m) => [
    m.team1Player1Name, m.team1Player2Name, m.team2Player1Name, m.team2Player2Name,
  ]))].sort();
  const playerId = new Map(names.map((name, i) => [name, uuidFor('a', i + 1)]));
  const dates = [...new Set(matches.map((m) => m.date))].sort();
  const tournamentId = new Map(dates.map((date, i) => [date, uuidFor('b', i + 1)]));
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

  await db.exec(`insert into public.players (id, name) values ${
    names.map((n) => `(${q(playerId.get(n))}, ${q(n)})`).join(',')};`);
  await db.exec(`insert into public.tournaments (id, tournament_date, status) values ${
    dates.map((d) => `(${q(tournamentId.get(d))}, ${q(d)}, 'completed')`).join(',')};`);
  for (const [date, players] of Object.entries(roster)) {
    await db.exec(`insert into public.tournament_players (tournament_id, player_id) values ${
      players.map((p) => `(${q(tournamentId.get(date))}, ${q(playerId.get(p))})`).join(',')};`);
  }

  const order = new Map();
  const matchRows = [];
  const slotRows = [];
  matches.forEach((m, i) => {
    const key = `${m.date}|${m.roundNumber}`;
    const matchOrder = (order.get(key) || 0) + 1;
    order.set(key, matchOrder);
    const id = uuidFor('c', i + 1);
    matchRows.push(`(${q(id)}, ${q(tournamentId.get(m.date))}, ${m.roundNumber}, ${matchOrder}, ${m.scoreTeam1}, ${m.scoreTeam2})`);
    [[1, 1, m.team1Player1Name], [1, 2, m.team1Player2Name], [2, 1, m.team2Player1Name], [2, 2, m.team2Player2Name]]
      .forEach(([team, position, name]) => slotRows.push(`(${q(id)}, ${q(playerId.get(name))}, ${team}, ${position})`));
  });
  for (let i = 0; i < matchRows.length; i += 2000) {
    await db.exec(`insert into public.matches (id, tournament_id, round_number, match_order, score_team_1, score_team_2) values ${matchRows.slice(i, i + 2000).join(',')};`);
  }
  for (let i = 0; i < slotRows.length; i += 4000) {
    await db.exec(`insert into public.match_players (match_id, player_id, team, position) values ${slotRows.slice(i, i + 4000).join(',')};`);
  }
  const nameById = new Map([...playerId].map(([name, id]) => [id, name]));
  return { playerId, nameById, tournamentId };
}

async function freshDb() {
  const db = new PGlite();
  await db.exec(BASE_SCHEMA);
  await db.exec(fs.readFileSync(MIGRATION, 'utf8'));
  await db.exec(fs.readFileSync(PERF_MIGRATION, 'utf8'));
  return db;
}

const iso = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value));

describe('tournament save summary refreshes', () => {
  let db;
  afterEach(() => db?.close());

  it.each([false, true])('skips setup and unchanged saves, then refreshes once per result change (alternate Elo: %s)', async (alternateElo) => {
    db = await freshDb();
    await db.exec(`
      alter table tournaments add completed_at timestamptz, add access_code text, add courts jsonb;
      alter table match_players add unique (match_id, player_id);
      create table doodle_availability ();
      create table attendance_records ();
      create table attendance_players ();
      create function public.has_active_access() returns boolean language sql as $$ select true $$;
      create function public.resolve_legacy_player_id(text) returns uuid language sql as
        $$ select id from players where name = $1 $$;
      insert into players (id, name) select gen_random_uuid(), 'P' || i from generate_series(1, 16) i;
    `);
    for (const migration of [
      '20260930120000_replace_stale_matches.sql',
      '20261006090000_precomputed_home_summaries.sql',
      '20261006120000_precomputed_player_summaries.sql',
      ...(alternateElo ? ['20261217120000_score_based_elo.sql'] : []),
    ]) await db.exec(fs.readFileSync(path.resolve('supabase/migrations', migration), 'utf8'));
    // Supabase's SQL Editor runs migrations as a non-superuser that owns the schema objects.
    await db.exec(`
      create role migrator nosuperuser;
      grant create on schema public to migrator;
      grant all on all tables in schema public to migrator;
      grant execute on all functions in schema public to migrator;
      alter table tournaments owner to migrator;
      alter table matches owner to migrator;
      alter table match_players owner to migrator;
      alter function import_legacy_dataset(jsonb) owner to migrator;
      alter function refresh_home_derived_tables() owner to migrator;
      alter function refresh_player_totals_derived() owner to migrator;
      set role migrator;
    `);
    await db.exec(fs.readFileSync(path.resolve('supabase/migrations/20261217150000_batch_tournament_summaries.sql'), 'utf8'));
    await db.exec('reset role');
    if (alternateElo) {
      await db.exec(fs.readFileSync(path.resolve('supabase/migrations/20261217120000_score_based_elo.sql'), 'utf8'));
    }

    // Count actual full rebuilds, including DELETEs against empty summary tables.
    await db.exec(`
      create table rebuilds (summary text);
      create function count_rebuild() returns trigger language plpgsql as $$
        begin insert into rebuilds values (tg_table_name); return null; end $$;
      create trigger count_home after delete on player_tournament_elo for each statement execute function count_rebuild();
      create trigger count_totals after delete on player_totals_summary for each statement execute function count_rebuild();
    `);
    const date = '2026-12-22';
    const payload = {
      replace_matches: true,
      tournaments: [{ tournament_date: date, status: 'active', current_round_number: 1 }],
      tournament_players: Array.from({ length: 16 }, (_, i) => ({
        tournament_date: date, player_name: `P${i + 1}`, seed_position: i + 1,
      })),
      matches: Array.from({ length: 4 }, (_, i) => ({
        match_date: date, round_number: 1, match_order: i + 1, score_team_1: 0, score_team_2: 0,
      })),
      match_players: Array.from({ length: 16 }, (_, i) => ({
        match_date: date, round_number: 1, match_order: Math.floor(i / 4) + 1,
        team: Math.floor(i % 4 / 2) + 1, position: i % 2 + 1, player_name: `P${i + 1}`,
      })),
    };
    const save = async (expected) => {
      await db.query('select public.import_legacy_dataset($1::jsonb)', [JSON.stringify(payload)]);
      const { rows } = await db.query('delete from rebuilds returning summary');
      expect(rows.map(row => row.summary).sort()).toEqual(expected);
    };
    const once = ['player_totals_summary', 'player_tournament_elo'];
    await db.exec('begin');
    await save([]);
    expect((await db.query('select count(*)::int as slots from match_players')).rows).toEqual([{ slots: 16 }]);
    for (const match of payload.matches) Object.assign(match, { score_team_1: 13, score_team_2: 12 });
    await save(once);
    await save([]);
    payload.match_players[0].player_name = 'P8';
    payload.match_players[7].player_name = 'P1';
    await save(once);
    expect((await db.query(`select points from player_totals_summary join players on id = player_id where name = 'P1'`)).rows)
      .toEqual([{ points: 12 }]);
    payload.matches.pop();
    payload.match_players.splice(12);
    await save(once);
    expect((await db.query('select count(*)::int as players from player_tournament_elo')).rows).toEqual([{ players: 12 }]);
    payload.tournaments[0].status = 'completed';
    await save(once);
    expect(iso((await db.query('select latest_tournament_date from home_route_summary')).rows[0].latest_tournament_date)).toBe(date);
    await db.exec('update matches set score_team_1 = 0, score_team_2 = 0');
    expect((await db.query('select * from player_totals_summary')).rows).toEqual([]);
    await db.exec('commit');
  }, 30000);
});

describe('Score-based Elo migration', () => {
  let db;
  afterAll(() => db?.close());

  it('backfills Score-based Elo independently and refreshes it after a result is corrected', async () => {
    const matches = loadAllMatches();
    db = await freshDb();
    const { nameById } = await seed(db, matches);
    await db.exec('create function public.has_active_access() returns boolean language sql as $$ select true $$');
    for (const migration of [
      '20261006090000_precomputed_home_summaries.sql',
      '20261006120000_precomputed_player_summaries.sql',
      '20261217120000_score_based_elo.sql',
    ]) await db.exec(fs.readFileSync(path.resolve('supabase/migrations', migration), 'utf8'));

    const expected = getScoreEloSnapshots(matches);
    const team = getTrackEloSnapshots('team', matches);
    const classic = getEloSnapshots(matches).snapshots;
    const { rows } = await db.query('select * from public.player_tournament_elo order by tournament_date');
    const previous = new Map();
    const previousTeam = new Map();
    for (const row of rows) {
      const name = nameById.get(row.player_id);
      const date = iso(row.tournament_date);
      expect(row.elo).toBe(classic[name][date]);
      expect(row.score_elo).toBe(expected[name][date]);
      expect(row.previous_score_elo).toBe(previous.get(name) ?? 1000);
      expect(row.team_elo).toBe(team[name][date]);
      expect(row.previous_team_elo).toBe(previousTeam.get(name) ?? 1000);
      previous.set(name, row.score_elo);
      previousTeam.set(name, row.team_elo);
    }
    expect(rows.length).toBe(Object.values(expected).reduce((total, dates) => total + Object.keys(dates).length, 0));

    await db.exec(`update public.matches set score_team_1 = 0, score_team_2 = 25
      where id = (select m.id from public.matches m join public.tournaments t on t.id = m.tournament_id
        order by t.tournament_date, m.round_number, m.match_order limit 1)`);
    const { rows: corrected } = await db.query('select * from public.player_current_elo');
    expect(corrected.some(row => row.score_elo !== previous.get(nameById.get(row.player_id)))).toBe(true);
  }, 60000);

  it('upgrades a Score-only database and can be reapplied without losing Team Elo', async () => {
    db = await freshDb();
    const { playerId } = await seed(db, [
      { date: '2026-01-01', roundNumber: 1, scoreTeam1: 13, scoreTeam2: 12, team1Player1Name: 'A', team1Player2Name: 'B', team2Player1Name: 'C', team2Player2Name: 'D' },
      { date: '2026-01-02', roundNumber: 1, scoreTeam1: 13, scoreTeam2: 12, team1Player1Name: 'A', team1Player2Name: 'C', team2Player1Name: 'B', team2Player2Name: 'D' },
    ]);
    await db.exec('create function public.has_active_access() returns boolean language sql as $$ select true $$');
    await db.exec(fs.readFileSync(path.resolve('supabase/migrations/20261006090000_precomputed_home_summaries.sql'), 'utf8'));
    await db.exec(`
      alter table public.player_tournament_elo add column score_elo double precision, add column previous_score_elo double precision;
      alter table public.player_monthly_summary add column score_elo double precision, add column previous_score_elo double precision;
      create or replace view public.player_current_elo with (security_invoker = true) as
        select distinct on (player_id) player_id, tournament_date, elo, previous_elo, score_elo, previous_score_elo
        from public.player_tournament_elo order by player_id, tournament_date desc;
      alter function public.rebuild_home_summaries() rename to rebuild_classic_home_summaries;
      create function public.rebuild_home_summaries() returns void language plpgsql as $$
        begin perform public.rebuild_classic_home_summaries(); end;
      $$;
    `);

    const migration = fs.readFileSync(path.resolve('supabase/migrations/20261217120000_score_based_elo.sql'), 'utf8');
    for (let run = 0; run < 2; run += 1) {
      await db.exec(migration);
      const current = await db.query('select score_elo, team_elo from public.player_current_elo where player_id = $1', [playerId.get('A')]);
      expect(current.rows).toEqual([{ score_elo: 1001.28, team_elo: 1031.26 }]);
      const monthly = await db.query(`select team_elo, previous_team_elo from public.player_monthly_summary
        where player_id = $1 and year_month = '2026-01'`, [playerId.get('A')]);
      expect(monthly.rows).toEqual([{ team_elo: 1031.26, previous_team_elo: 1000 }]);
    }
  });
});

describe('route-scoped read migration (Postgres via PGlite)', () => {
  it('ships the migration file with invoker security and authenticated grants', () => {
    const sql = fs.readFileSync(MIGRATION, 'utf8');
    for (const fn of ['elo_timeline', 'get_player_elo', 'get_current_elo']) {
      expect(sql).toMatch(new RegExp(`function public\\.${fn}\\(`));
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to authenticated`));
    }
    expect(sql).toMatch(/view public\.tournament_index\s+with \(security_invoker = true\)/);
    expect(sql).toMatch(/view public\.player_attendance\s+with \(security_invoker = true\)/);
    expect(sql).toMatch(/view public\.player_totals\s+with \(security_invoker = true\)/);
    expect(sql).not.toMatch(/security definer/);
  });

  describe('small fixture', () => {
    let db;
    let ids;
    beforeAll(async () => {
      db = await freshDb();
      ids = await seed(db, [
        { date: '2026-01-01', roundNumber: 1, scoreTeam1: 13, scoreTeam2: 10, team1Player1Name: 'A', team1Player2Name: 'B', team2Player1Name: 'C', team2Player2Name: 'D' },
        { date: '2026-01-01', roundNumber: 2, scoreTeam1: 0, scoreTeam2: 0, team1Player1Name: 'A', team1Player2Name: 'C', team2Player1Name: 'B', team2Player2Name: 'D' },
        { date: '2026-02-01', roundNumber: 1, scoreTeam1: 8, scoreTeam2: 8, team1Player1Name: 'A', team1Player2Name: 'C', team2Player1Name: 'B', team2Player2Name: 'E' },
      ], { roster: { '2026-01-01': ['A', 'B', 'C', 'D', 'E'] } });
    });
    afterAll(() => db?.close());

    it('applies sequential in-match updates (team 2 sees team 1 updated ELO)', async () => {
      const { rows } = await db.query(
        `select player_id, elo, previous_elo from public.get_player_elo(array['2026-01-01']::date[])`,
      );
      const byName = Object.fromEntries(rows.map((r) => [ids.nameById.get(r.player_id), r]));
      expect(byName.A).toMatchObject({ elo: 1016, previous_elo: 1000 });
      expect(byName.C).toMatchObject({ elo: 984.74, previous_elo: 1000 });
      expect(byName.E).toBeUndefined();
    });

    it('filters by player ids and reports previous_elo from the prior tournament date', async () => {
      const { rows } = await db.query(
        'select tournament_date, elo, previous_elo from public.get_player_elo(null, $1::uuid[])',
        [[ids.playerId.get('A')]],
      );
      expect(rows.map((r) => iso(r.tournament_date))).toEqual(['2026-01-01', '2026-02-01']);
      expect(rows[1].previous_elo).toBe(1016);
    });

    it('returns latest ELO strictly before a date for seeding', async () => {
      const { rows } = await db.query(
        `select player_id, tournament_date, elo from public.get_current_elo('2026-02-01')`,
      );
      const byName = Object.fromEntries(rows.map((r) => [ids.nameById.get(r.player_id), r]));
      expect(byName.A.elo).toBe(1016);
      expect(iso(byName.A.tournament_date)).toBe('2026-01-01');
      expect(byName.E).toBeUndefined();
    });

    it('aggregates the tournament index server-side', async () => {
      const { rows } = await db.query(
        'select tournament_date, status, player_count, round_count, match_count, completed_count from public.tournament_index order by tournament_date',
      );
      expect(rows.map((r) => ({ ...r, tournament_date: iso(r.tournament_date) }))).toEqual([
        { tournament_date: '2026-01-01', status: 'completed', player_count: 5, round_count: 2, match_count: 2, completed_count: 1 },
        { tournament_date: '2026-02-01', status: 'completed', player_count: 4, round_count: 1, match_count: 1, completed_count: 1 },
      ]);
    });

    it('aggregates all-time player totals, skipping 0-0 and counting ties as losses', async () => {
      const { rows } = await db.query('select player_id, wins, losses, points, games, tournaments from public.player_totals');
      const byName = Object.fromEntries(rows.map((r) => [ids.nameById.get(r.player_id), r]));
      expect(byName.A).toMatchObject({ wins: 1, losses: 1, points: 21, games: 2, tournaments: 2 });
      expect(byName.D).toMatchObject({ wins: 0, losses: 1, points: 10, games: 1, tournaments: 1 });
      expect(byName.E).toMatchObject({ wins: 0, losses: 1, points: 8, games: 1, tournaments: 1 });
    });

    it('lists distinct (date, player) attendance pairs including 0-0 matches', async () => {
      const { rows } = await db.query('select count(*)::int as n from public.player_attendance');
      expect(rows[0].n).toBe(8);
    });
  });

  describe('full production history parity with js/services/elo.js', () => {
    const matches = loadAllMatches();
    let db;
    let ids;
    beforeAll(async () => {
      db = await freshDb();
      ids = await seed(db, matches);
    }, 120_000);
    afterAll(() => db?.close());

    it('matches every per-date snapshot and previous ELO', async () => {
      const { snapshots } = getEloSnapshots(matches);
      const { rows } = await db.query('select player_id, tournament_date, elo, previous_elo from public.get_player_elo()');
      const expectedCount = Object.values(snapshots).reduce((n, byDate) => n + Object.keys(byDate).length, 0);
      expect(rows.length).toBe(expectedCount);

      let mismatches = 0;
      for (const row of rows) {
        const name = ids.nameById.get(row.player_id);
        const date = iso(row.tournament_date);
        const byDate = snapshots[name];
        const dates = Object.keys(byDate).sort();
        const prev = dates.indexOf(date) > 0 ? byDate[dates[dates.indexOf(date) - 1]] : 1000;
        if (Math.abs(row.elo - byDate[date]) > 0.011 || Math.abs(row.previous_elo - prev) > 0.011) mismatches += 1;
      }
      expect(mismatches).toBe(0);
    });

    it('computes the full timeline quickly', async () => {
      const start = performance.now();
      await db.query("select * from public.get_player_elo(array['2026-05-12']::date[])");
      expect(performance.now() - start).toBeLessThan(3000);
    });

    it('matches all-time totals computed from matches in JS', async () => {
      const totals = {};
      for (const m of matches) {
        if (m.scoreTeam1 === 0 && m.scoreTeam2 === 0) continue;
        for (const [names, own, opp] of [
          [[m.team1Player1Name, m.team1Player2Name], m.scoreTeam1, m.scoreTeam2],
          [[m.team2Player1Name, m.team2Player2Name], m.scoreTeam2, m.scoreTeam1],
        ]) {
          for (const n of names) {
            const t = totals[n] ||= { wins: 0, losses: 0, points: 0, games: 0, dates: new Set() };
            t.points += own; t.games += 1; t.dates.add(m.date);
            if (own > opp) t.wins += 1; else t.losses += 1;
          }
        }
      }
      const { rows } = await db.query('select player_id, wins, losses, points, games, tournaments from public.player_totals');
      expect(rows.length).toBe(Object.keys(totals).length);
      for (const r of rows) {
        const t = totals[ids.nameById.get(r.player_id)];
        expect(r).toMatchObject({ wins: t.wins, losses: t.losses, points: t.points, games: t.games, tournaments: t.dates.size });
      }
    });

    it('matches current ELO rankings', async () => {
      const { rankings } = calculateAllEloRankings(matches);
      const { rows } = await db.query('select player_id, elo from public.get_current_elo()');
      const sqlByName = Object.fromEntries(rows.map((r) => [ids.nameById.get(r.player_id), r.elo]));
      expect(rows.length).toBe(rankings.length);
      for (const r of rankings) expect(sqlByName[r.name]).toBeCloseTo(r.elo, 1);
    });
  });
});
