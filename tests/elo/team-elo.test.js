import { describe, expect, it } from 'vitest';
import { getTrackEloSnapshots, processTrackElo } from '../../js/services/elo.js';

const match = (date, scoreTeam1, scoreTeam2) => ({
  date, roundNumber: 1, scoreTeam1, scoreTeam2,
  team1Player1Name: 'A', team1Player2Name: 'B', team2Player1Name: 'C', team2Player2Name: 'D',
});

describe('Team Elo', () => {
  it.each([
    [1200, 1000, 1200, 1300, 12, 13, [-12.15, -6.83, 10.85, 8.13]],
    [1200, 1000, 1200, 1300, 13, 12, [16.20, 28.82, -19.29, -25.73]],
    [1200, 1000, 1200, 900, 12, 13, [-23.41, -13.16, 10.85, 25.72]],
    [1200, 1000, 1200, 900, 13, 12, [9.87, 17.56, -19.29, -8.14]],
    [1200, 1000, 1200, 900, 20, 5, [9.87, 17.56, -19.29, -8.14]],
    [1100, 1100, 1200, 900, 13, 12, [13.71, 13.71, -19.29, -8.13]],
    [1200, 1000, 1200, 900, 12, 12, [0, 0, 0, 0]],
  ])('splits rating by teammate strength for %i + %i vs %i + %i (%i–%i)', (A, B, C, D, sa, sb, expected) => {
    const ratings = { A, B, C, D };
    expect(processTrackElo('team', match('2026-01-01', sa, sb), ratings)).toEqual(expected);
    expect(processTrackElo('team', match('2026-01-01', sb, sa), {
      A: D, B: C, C: B, D: A,
    })).toEqual([...expected].reverse());
    expect(Object.values(ratings).reduce((sum, elo) => sum + Math.round(elo * 100), 0)).toBe((A + B + C + D) * 100);
  });

  it('replays chronologically from 1000 and skips placeholders', () => {
    expect(getTrackEloSnapshots('team', [
      match('2026-01-03', 5, 20), match('2026-01-02', 0, 0), match('2026-01-01', 13, 12),
    ])).toEqual({
      A: { '2026-01-01': 1016, '2026-01-03': 998.53 },
      B: { '2026-01-01': 1016, '2026-01-03': 998.53 },
      C: { '2026-01-01': 984, '2026-01-03': 1001.47 },
      D: { '2026-01-01': 984, '2026-01-03': 1001.47 },
    });
  });
});
