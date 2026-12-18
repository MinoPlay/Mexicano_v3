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
import { renderAttendance } from '../../js/desktop/pages/attendance.js';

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
    const rows = [...container.querySelectorAll('.data-table tbody tr')]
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
    const rows = [...container.querySelectorAll('.data-table tbody tr')]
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
    await vi.waitFor(() => expect(container.querySelector('.data-table')).not.toBeNull());
    expect(ensureParticipationLoaded).toHaveBeenCalled();
    const names = [...container.querySelectorAll('.data-table tbody tr')].map((row) => row.children[1].textContent);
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

    it('filters volunteering counts, sorting, and dates by local calendar day', async ({ onTestFinished }) => {
      vi.setSystemTime(new Date(2026, 11, 18, 12));
      onTestFinished(() => vi.useRealTimers());
      const requestsBefore = loadSitOutVolunteers.mock.calls.length;
      loadSitOutVolunteers.mockResolvedValueOnce([
        ...['2026-11-18', '2026-11-19', '2026-12-12', '2026-12-19'].map(date => ({ playerId: 'a', name: 'A', date })),
        ...['2026-10-20', '2026-11-18', '2026-12-13', '2026-12-18'].map(date => ({ playerId: 'e', name: 'E', date })),
        { playerId: 'b', name: 'B', date: '2026-10-19' },
      ]);
      const container = document.body.appendChild(document.createElement('div'));
      renderAttendance(container);
      await vi.waitFor(() => expect(statsRows(container)[0][5]).toBe('4'));

      const period = container.querySelector('label select');
      expect(period?.selectedOptions[0].textContent).toBe('All-time');
      expect([...period.options].map(option => option.textContent)).toEqual(['All-time', 'Last 30 days', 'Last 60 days']);
      container.querySelector('.data-table thead th:last-child').click();
      const setPeriod = index => {
        period.selectedIndex = index;
        period.dispatchEvent(new Event('change'));
      };

      setPeriod(1);
      expect(statsRows(container).filter(row => ['A', 'E'].includes(row[1])).map(row => [row[1], row[5]]))
        .toEqual([['A', '2'], ['E', '2']]);
      container.querySelector('.data-table tbody tr .volunteering-link').click();
      expect([...document.querySelectorAll('.dialog .leaderboard-name')].map(el => el.textContent))
        .toEqual(['19 Nov 2026', '12 Dec 2026']);
      document.querySelector('.dialog-close').click();
      setPeriod(2);
      expect(container.querySelector('label select')).toBe(period);
      expect(statsRows(container)[0]).toEqual(['1', 'E', '1', '2', '50.0%', '4']);
      expect(statsRows(container).find(row => row[1] === 'A').slice(2)).toEqual(['2', '2', '100.0%', '3']);
      const bob = [...container.querySelectorAll('.data-table tbody tr')].find(row => row.cells[1].textContent === 'B');
      expect(bob.cells[5].textContent).toBe('0');
      expect(bob.querySelector('button')).toBeNull();
      container.querySelector('.data-table tbody tr .volunteering-link').click();
      expect([...document.querySelectorAll('.dialog .leaderboard-name')].map(el => el.textContent))
        .toEqual(['20 Oct 2026', '18 Nov 2026', '13 Dec 2026', '18 Dec 2026']);
      setPeriod(0);
      expect(statsRows(container)[0]).toEqual(['1', 'A', '2', '2', '100.0%', '4']);
      expect(loadSitOutVolunteers.mock.calls).toHaveLength(requestsBefore + 1);
    });

    it('keeps attendance statistics when volunteers fail to load', async () => {
      loadSitOutVolunteers.mockRejectedValueOnce(new Error('offline'));
      const container = document.createElement('div');
      renderAttendance(container);
      await vi.waitFor(() => expect(statsRows(container)[0][5]).toBe('—'));
      expect(statsRows(container)[0]).toEqual(['1', 'A', '2', '2', '100.0%', '—']);
      expect(container.querySelector('.volunteering-link')).toBeNull();
    });
  });
});
