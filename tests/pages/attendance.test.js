import { beforeEach, describe, expect, it, vi } from 'vitest';

const ensureParticipationLoaded = vi.fn(async () => {
  const { Cache: cache } = await import('../../js/cache.js');
  cache.set('participation_2026-08', [{ date: '2026-08-20', players: ['Z'] }]);
  cache.set('supabase_res_participation_all', true);
});
const loadSitOutVolunteers = vi.fn(async () => []);
vi.mock('../../js/services/backend.js', () => ({ ensureParticipationLoaded, loadSitOutVolunteers }));
import { Store } from '../../js/store.js';
import { Cache } from '../../js/cache.js';
import { renderAttendance } from '../../js/pages/attendance.js';

describe('Attendance page rendering', () => {
  beforeEach(() => {
    localStorage.clear();
    Cache.clear();
    document.body.innerHTML = '';
    Store.setMatches([{
      date: '2026-09-10',
      team1Player1Name: 'A',
      team1Player2Name: 'B',
      team2Player1Name: 'C',
      team2Player2Name: 'D',
      scoreTeam1: 13,
      scoreTeam2: 10,
    }]);
    Store.setManualAttendance([{
      date: '2026-09-12',
      players: ['A', 'E'],
      note: 'Training',
    }]);
  });

  it('renders tournament and manual attendance in the calendar', () => {
    const container = document.createElement('div');
    renderAttendance(container);

    const attendedDays = [...container.querySelectorAll('.attendance-day.has-tournament')];
    expect(attendedDays).toHaveLength(2);
    expect(attendedDays.map((cell) => cell.textContent.replace(/\s+/g, ' ').trim())).toEqual([
      '10 4 🏸',
      '12 2 🏸',
    ]);
  });

  it('maps attendance statistics into visible table columns', () => {
    const container = document.createElement('div');
    renderAttendance(container);
    [...container.querySelectorAll('.tab')]
      .find((button) => button.textContent === 'Statistics')
      .click();

    const rows = [...container.querySelectorAll('tbody tr')]
      .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows[0]).toEqual(['1', 'A', '2', '2', '100.0%', '0']);
    expect(rows.find((row) => row[1] === 'E')).toEqual(['5', 'E', '1', '2', '50.0%', '0']);
  });

  it('renders from participation rows alone, without any match history', () => {
    Store.setMatches([]);
    Cache.set('participation_2026-09', [{ date: '2026-09-10', players: ['A', 'B', 'C', 'D'] }]);
    const container = document.createElement('div');
    renderAttendance(container);

    const attendedDays = [...container.querySelectorAll('.attendance-day.has-tournament')];
    expect(attendedDays.map((cell) => cell.textContent.replace(/\s+/g, ' ').trim())).toEqual([
      '10 4 🏸',
      '12 2 🏸',
    ]);
    [...container.querySelectorAll('.tab')]
      .find((button) => button.textContent === 'Statistics')
      .click();
    const rows = [...container.querySelectorAll('tbody tr')]
      .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows[0]).toEqual(['1', 'A', '2', '2', '100.0%', '0']);
  });

  it('loads full participation when only some months are cached', async () => {
    Store.setMatches([]);
    Store.setSupabaseConfig({ url: 'https://example.supabase.co', anonKey: 'anon' });
    Cache.set('participation_2026-09', [{ date: '2026-09-10', players: ['A'] }]);
    const container = document.createElement('div');
    renderAttendance(container);

    expect(container.textContent).toContain('Loading');
    await vi.waitFor(() => expect(container.querySelector('.tab')).not.toBeNull());
    expect(ensureParticipationLoaded).toHaveBeenCalled();
    [...container.querySelectorAll('.tab')]
      .find((button) => button.textContent === 'Statistics')
      .click();
    const names = [...container.querySelectorAll('tbody tr')].map((row) => row.children[1].textContent);
    expect(names).toContain('Z');
  });

  describe('Volunteering column', () => {
    const records = [
      { playerId: 'a', name: 'A', date: '2026-09-15' },
      { playerId: 'e', name: 'E', date: '2026-09-17' },
      { playerId: 'a', name: 'A', date: '2025-03-04' },
    ];
    const statsRows = (container) => [...container.querySelectorAll('.data-table tbody tr')]
      .map((row) => [...row.children].map((cell) => cell.textContent));

    beforeEach(() => {
      Store.setSupabaseConfig({ url: 'https://example.supabase.co', anonKey: 'anon' });
      Cache.set('supabase_res_participation_all', true);
    });

    it('shows all-time sit-out counts and opens the dates on click', async () => {
      loadSitOutVolunteers.mockResolvedValueOnce(records);
      const container = document.createElement('div');
      document.body.appendChild(container);
      renderAttendance(container);
      [...container.querySelectorAll('.tab')].find((button) => button.textContent === 'Statistics').click();
      await vi.waitFor(() => expect(statsRows(container)[0][5]).toBe('2'));

      const headings = [...container.querySelectorAll('.data-table thead th')].slice(2);
      expect(headings.map((heading) => heading.textContent)).toEqual(['Attended', 'Total', 'Attendance%', 'Volunteering']);
      expect(headings.map((heading) => getComputedStyle(heading).textAlign)).toEqual(['center', 'center', 'center', 'center']);
      expect(statsRows(container)[0]).toEqual(['1', 'A', '2', '2', '100.0%', '2']);
      expect(statsRows(container).find((row) => row[1] === 'E')).toEqual(['5', 'E', '1', '2', '50.0%', '1']);
      expect(statsRows(container).find((row) => row[1] === 'B')[5]).toBe('0');
      for (const row of container.querySelectorAll('.data-table tbody tr')) {
        expect([...row.cells].slice(2).map((cell) => getComputedStyle(cell).textAlign)).toEqual(['center', 'center', 'center', 'center']);
      }
      expect(container.querySelector('.sit-out-volunteers')).toBeNull();

      container.querySelector('.data-table tbody tr .volunteering-link').click();
      const dialog = document.querySelector('.dialog');
      expect(dialog.querySelector('h2').textContent).toBe('A volunteered to sit out');
      expect([...dialog.querySelectorAll('.leaderboard-name')].map((el) => el.textContent))
        .toEqual(['4 Mar 2025', '15 Sep 2026']);
    });

    it('keeps the selected period when volunteering finishes loading', async ({ onTestFinished }) => {
      vi.setSystemTime(new Date(2026, 11, 18, 12));
      onTestFinished(() => vi.useRealTimers());
      let finish;
      loadSitOutVolunteers.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      const container = document.createElement('div');
      renderAttendance(container);
      [...container.querySelectorAll('.tab')].find(button => button.textContent === 'Statistics').click();
      const period = container.querySelector('label select');
      expect(period?.selectedOptions[0].textContent).toBe('All-time');
      period.selectedIndex = 2;
      period.dispatchEvent(new Event('change'));
      expect(statsRows(container)[0][5]).toBe('…');
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      finish([...records, { playerId: 'a', name: 'A', date: '2026-12-18' }]);
      await vi.waitFor(() => expect(statsRows(container)[0]).toEqual(['1', 'A', '2', '2', '100.0%', '1']));
      expect(period.options[period.selectedIndex].textContent).toBe('Last 60 days');
      expect(container.querySelector('label select')).toBe(period);
    });

    it('does not replace the calendar when volunteers finish loading after a tab switch', async () => {
      let finish;
      loadSitOutVolunteers.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      const container = document.createElement('div');
      renderAttendance(container);
      [...container.querySelectorAll('.tab')].find((button) => button.textContent === 'Statistics').click();
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      [...container.querySelectorAll('.tab')].find((button) => button.textContent === 'Calendar').click();
      finish(records);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(container.querySelectorAll('.attendance-day.has-tournament')).toHaveLength(2);
      expect(container.querySelector('.data-table')).toBeNull();
    });

    it('keeps attendance statistics when volunteers fail to load', async () => {
      loadSitOutVolunteers.mockRejectedValueOnce(new Error('offline'));
      const container = document.createElement('div');
      renderAttendance(container);
      [...container.querySelectorAll('.tab')].find((button) => button.textContent === 'Statistics').click();
      await vi.waitFor(() => expect(statsRows(container)[0][5]).toBe('—'));
      expect(statsRows(container)[0]).toEqual(['1', 'A', '2', '2', '100.0%', '—']);
      expect(container.querySelector('.volunteering-link')).toBeNull();
    });
  });
});
