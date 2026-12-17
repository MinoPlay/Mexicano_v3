import { describe, expect, it } from 'vitest';
import { calculateScoreEloDelta, getScoreEloSnapshots } from '../../js/services/elo.js';

const match = (date, scoreTeam1, scoreTeam2) => ({
  date, roundNumber: 1, scoreTeam1, scoreTeam2,
  team1Player1Name: 'A', team1Player2Name: 'B', team2Player1Name: 'C', team2Player2Name: 'D',
});

describe('Score-based Elo', () => {
  it.each([
    [[1200, 1000], [1200, 1300], 12, 13, 5.87],
    [[1200, 1000], [1200, 900], 12, 13, -2.93],
    [[1200, 1000], [1200, 900], 13, 12, -1.65],
    [[1200, 1000], [1200, 900], 20, 5, 7.31],
    [[1000, 1000], [1000, 1000], 25, 0, 16],
  ])('uses both teams and the score (%j vs %j, %i–%i)', (a, b, sa, sb, expected) => {
    expect(calculateScoreEloDelta(a, b, sa, sb)).toBe(expected);
    expect(calculateScoreEloDelta([...b].reverse(), [...a].reverse(), sb, sa)).toBe(-expected);
  });

  it('replays chronologically from 1000 and transfers the same amount to each teammate', () => {
    expect(getScoreEloSnapshots([
      match('2026-01-03', 20, 5), match('2026-01-02', 0, 0), match('2026-01-01', 13, 12),
    ])).toEqual({
      A: { '2026-01-01': 1000.64, '2026-01-03': 1010.18 },
      B: { '2026-01-01': 1000.64, '2026-01-03': 1010.18 },
      C: { '2026-01-01': 999.36, '2026-01-03': 989.82 },
      D: { '2026-01-01': 999.36, '2026-01-03': 989.82 },
    });
  });

  it('surfaces invalid historical score totals instead of rating them', () => {
    expect(() => getScoreEloSnapshots([match('2026-01-01', 14, 8)])).toThrow(/25/);
  });
});
