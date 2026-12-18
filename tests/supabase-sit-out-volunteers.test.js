import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';

const MIGRATION = path.resolve('supabase/migrations/20261218090000_doodle_sit_out_volunteers.sql');
const BACKFILL = path.resolve('supabase/scripts/backfill-doodle-sit-out-volunteers-2026.sql');

const ALICE = 'a0000000-0000-4000-8000-000000000001';
const BOB = 'a0000000-0000-4000-8000-000000000002';
const USER = 'c0000000-0000-4000-8000-000000000001';

const BASE_SCHEMA = `
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function public.has_active_access() returns boolean language sql stable as $$ select true $$;

  create table public.players (id uuid primary key default gen_random_uuid(), name text not null);
  create unique index players_name_unique on public.players (lower(name));
  create function public.resolve_legacy_player_id(p_name text) returns uuid language plpgsql stable as $$
  declare resolved_id uuid;
  begin
    select id into resolved_id from public.players where lower(name) = lower(trim(p_name));
    if resolved_id is null then raise exception 'Unmapped legacy player: %', p_name; end if;
    return resolved_id;
  end $$;

  create table public.doodle_availability (
    availability_date date not null,
    player_id uuid not null references public.players(id) on delete cascade,
    primary key (availability_date, player_id)
  );
  create table public.doodle_changelog (
    id uuid primary key default gen_random_uuid(),
    year_month text not null,
    player_id uuid not null references public.players(id) on delete cascade,
    selected_added date[] not null default '{}',
    selected_removed date[] not null default '{}',
    created_at timestamptz not null default now()
  );
  create table public.audit_events (
    id uuid primary key default gen_random_uuid(),
    actor_user_id uuid, actor_player_id uuid, action text not null,
    entity_type text not null, entity_id text, after_data jsonb
  );
`;

let db;

const count = async (sql) => (await db.query(`select count(*)::int as n from ${sql}`)).rows[0].n;

describe('doodle sit-out volunteers migration (Postgres via PGlite)', () => {
  // One Postgres instance for the file; every test starts from Alice and Bob only.
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(BASE_SCHEMA);
    await db.exec(fs.readFileSync(MIGRATION, 'utf8'));
  }, 30000);

  beforeEach(async () => {
    await db.exec(`
      delete from public.doodle_sit_out_volunteers;
      delete from public.doodle_availability;
      delete from public.doodle_changelog;
      delete from public.audit_events;
      delete from public.players;
      insert into public.players (id, name) values ('${ALICE}', 'Alice'), ('${BOB}', 'Bob');
    `);
  });

  // 2030-01-01 is a Tuesday, 2030-01-03 a Thursday, 2030-01-02 a Wednesday.
  const save = ({ entries = [], changes = [], sitOuts = [], actor = ALICE, admin = false, month = '2030-01' }) => db.query(
    'select public.save_doodle_changes($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6, $7) as result',
    [month, JSON.stringify(entries), JSON.stringify(changes), JSON.stringify(sitOuts), USER, actor, admin],
  );

  const availability = async () => (await db.query(
    'select p.name, a.availability_date::text as date from public.doodle_availability a join public.players p on p.id = a.player_id order by 1, 2',
  )).rows;
  const volunteers = async () => (await db.query(
    'select p.name, v.session_date::text as date from public.doodle_sit_out_volunteers v join public.players p on p.id = v.player_id order by 1, 2',
  )).rows;

  it('records a volunteer, removes availability and writes changelog and audit together', async () => {
    await db.exec(`insert into public.doodle_availability values ('2030-01-01', '${ALICE}'), ('2030-01-03', '${ALICE}')`);
    await save({
      entries: [{ name: 'Alice', selectedDates: ['2030-01-03'] }],
      changes: [{ playerName: 'Alice', selectedAdded: [], selectedRemoved: ['2030-01-01'] }],
      sitOuts: [{ name: 'Alice', date: '2030-01-01', volunteered: true }],
    });

    expect(await availability()).toEqual([{ name: 'Alice', date: '2030-01-03' }]);
    expect(await volunteers()).toEqual([{ name: 'Alice', date: '2030-01-01' }]);
    expect(await count('public.doodle_changelog')).toBe(1);
    const audit = await db.query('select entity_type, entity_id, after_data from public.audit_events');
    expect(audit.rows).toEqual([{
      entity_type: 'doodle', entity_id: '2030-01', after_data: { entries: 1, changes: 1, sit_outs: 1 },
    }]);
  });

  it('undo restores availability and removes the volunteer record', async () => {
    await db.exec(`insert into public.doodle_sit_out_volunteers (player_id, session_date) values ('${ALICE}', '2030-01-01')`);
    await save({
      entries: [{ name: 'Alice', selectedDates: ['2030-01-01'] }],
      changes: [{ playerName: 'Alice', selectedAdded: ['2030-01-01'], selectedRemoved: [] }],
      sitOuts: [{ name: 'Alice', date: '2030-01-01', volunteered: false }],
    });

    expect(await availability()).toEqual([{ name: 'Alice', date: '2030-01-01' }]);
    expect(await volunteers()).toEqual([]);
  });

  it('keeps availability-only saves working', async () => {
    await save({
      entries: [{ name: 'Alice', selectedDates: ['2030-01-01'] }],
      changes: [{ playerName: 'Alice', selectedAdded: ['2030-01-01'], selectedRemoved: [] }],
    });
    expect(await availability()).toEqual([{ name: 'Alice', date: '2030-01-01' }]);
  });

  it.each([
    ['a member targeting another player', { actor: ALICE, sitOuts: [{ name: 'Bob', date: '2030-01-01', volunteered: true }] }, /only change your own/],
    ['a member writing another player\'s availability', { actor: ALICE, entries: [{ name: 'Bob', selectedDates: [] }] }, /only change your own/],
    ['a past date', { month: '2020-01', sitOuts: [{ name: 'Alice', date: '2020-01-07', volunteered: true }] }, /past/],
    ['a non-playable weekday', { sitOuts: [{ name: 'Alice', date: '2030-01-02', volunteered: true }] }, /Tuesday or Thursday/],
    ['a date outside the saved month', { sitOuts: [{ name: 'Alice', date: '2030-02-05', volunteered: true }] }, /2030-01/],
    ['volunteering while still registered', {
      entries: [{ name: 'Alice', selectedDates: ['2030-01-01'] }],
      sitOuts: [{ name: 'Alice', date: '2030-01-01', volunteered: true }],
    }, /still registered/],
  ])('rejects %s and changes nothing', async (_label, args, error) => {
    await db.exec(`insert into public.doodle_availability values ('2030-01-03', '${ALICE}')`);
    await expect(save({ changes: [{ playerName: 'Alice', selectedAdded: [], selectedRemoved: [] }], ...args }))
      .rejects.toThrow(error);
    expect(await availability()).toEqual([{ name: 'Alice', date: '2030-01-03' }]);
    expect(await volunteers()).toEqual([]);
    expect(await count('public.doodle_changelog')).toBe(0);
    expect(await count('public.audit_events')).toBe(0);
  });

  it('rejects registering a recorded sit-out without an undo', async () => {
    await db.exec(`insert into public.doodle_sit_out_volunteers (player_id, session_date) values ('${ALICE}', '2030-01-01')`);
    await expect(save({ entries: [{ name: 'Alice', selectedDates: ['2030-01-01'] }] }))
      .rejects.toThrow(/Undo the sit-out/);
    expect(await availability()).toEqual([]);
    expect(await volunteers()).toEqual([{ name: 'Alice', date: '2030-01-01' }]);
  });

  it('lets an admin volunteer another player', async () => {
    await save({
      admin: true,
      entries: [{ name: 'Bob', selectedDates: [] }],
      sitOuts: [{ name: 'Bob', date: '2030-01-03', volunteered: true }],
    });
    expect(await volunteers()).toEqual([{ name: 'Bob', date: '2030-01-03' }]);
  });

  it('only lets the service role call the save function', () => {
    const sql = fs.readFileSync(MIGRATION, 'utf8');
    expect(sql).toMatch(/revoke all on function public\.save_doodle_changes\([^)]*\)\s+from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.save_doodle_changes\([^)]*\)\s+to service_role/);
  });

  describe('2026 backfill script', () => {
    const ROSTER = [
      'Mark Brooks', 'Chris', 'Morten Westergaard', 'Mino', 'Peter', 'Nikolaj', 'Ulrik', 'Kasper Arp',
      'Mads Prebensen', 'Christian Wennergren', 'Mattijs', 'Morten Sunesen', 'Gusztav Locsei', 'Kikke',
      'Jonas', 'Georgios', 'Hugo Pereira', 'Christian Linkhusen',
    ];
    const seed = (names) => db.query(
      'insert into public.players (name) select unnest($1::text[])',
      [names],
    );
    const runBackfill = async () => (await db.exec(fs.readFileSync(BACKFILL, 'utf8'))).at(-1).rows[0];

    it('imports all 57 pairs once and is idempotent', async () => {
      await seed(ROSTER);
      expect(await runBackfill()).toEqual({ supplied: 57, inserted: 57, present: 57 });
      expect(await runBackfill()).toEqual({ supplied: 57, inserted: 0, present: 57 });

      const peter = await db.query(`
        select v.session_date::text as date from public.doodle_sit_out_volunteers v
        join public.players p on p.id = v.player_id where p.name = 'Peter' order by 1`);
      expect(peter.rows.map((row) => row.date)).toEqual([
        '2026-02-12', '2026-04-23', '2026-08-25', '2026-09-17', '2026-09-29', '2026-10-06',
        '2026-10-15', '2026-11-26', '2026-12-03', '2026-12-10', '2026-12-17',
      ]);
      const ulrik = await db.query(`
        select count(*)::int as n from public.doodle_sit_out_volunteers v
        join public.players p on p.id = v.player_id where p.name = 'Ulrik'`);
      expect(ulrik.rows[0].n).toBe(7);
    });

    it('aborts without inserting when a name is not in the roster', async () => {
      await seed(ROSTER.filter((name) => name !== 'Hugo Pereira'));
      await expect(runBackfill()).rejects.toThrow(/Hugo Pereira/);
      expect(await count('public.doodle_sit_out_volunteers')).toBe(0);
    });
  });
});

describe('domain-mutation saves doodle changes through the transactional RPC', () => {
  it('delegates availability, changelog and sit-out writes to save_doodle_changes', () => {
    const source = fs.readFileSync(path.resolve('supabase/functions/domain-mutation/index.ts'), 'utf8');
    const start = source.indexOf('async function saveDoodle');
    const body = source.slice(start, source.indexOf('\nasync function ', start + 1));
    expect(body).toContain("rpc('save_doodle_changes'");
    expect(body).toContain('payload.sit_outs');
    expect(body).not.toContain("from('doodle_availability')");
    expect(body).not.toContain("from('doodle_changelog')");
    expect(body).not.toContain('audit(');
  });
});
