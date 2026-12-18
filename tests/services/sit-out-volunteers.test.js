import { describe, expect, it } from 'vitest';
import { applyDoodleAction, doodleCellActions, diffSitOuts } from '../../js/services/doodle.js';
import { summarizeSitOutVolunteers } from '../../js/services/attendance.js';

describe('Doodle sit-out actions', () => {
  it.each([
    ['register', [], [], ['2026-11-12'], []],
    ['cancel', ['2026-11-12'], [], [], []],
    ['sit-out', ['2026-11-12'], [], [], ['2026-11-12']],
    ['undo-sit-out', [], ['2026-11-12'], ['2026-11-12'], []],
  ])('%s moves the cell to the expected state', (action, selected, sitOuts, expectedSelected, expectedSitOuts) => {
    const selectedSet = new Set(selected);
    const sitOutSet = new Set(sitOuts);
    applyDoodleAction(selectedSet, sitOutSet, '2026-11-12', action);
    expect([...selectedSet]).toEqual(expectedSelected);
    expect([...sitOutSet]).toEqual(expectedSitOuts);
  });

  it('offers a menu only for registered and sit-out cells', () => {
    expect(doodleCellActions(false, false)).toBeNull();
    expect(doodleCellActions(true, false)).toEqual(['cancel', 'sit-out']);
    expect(doodleCellActions(false, true)).toEqual(['undo-sit-out']);
  });

  it('diffs staged sit-outs into volunteer and undo deltas', () => {
    expect(diffSitOuts('Alice', new Set(['2026-11-19']), new Set(['2026-11-12']))).toEqual([
      { name: 'Alice', date: '2026-11-12', volunteered: true },
      { name: 'Alice', date: '2026-11-19', volunteered: false },
    ]);
    expect(diffSitOuts('Alice', undefined, new Set())).toEqual([]);
  });
});

describe('Sit-out volunteer overview', () => {
  const records = [
    { playerId: 'b', name: 'Bob', date: '2026-01-20' },
    { playerId: 'c', name: 'Carl', date: '2026-03-12' },
    { playerId: 'a', name: 'Alice', date: '2026-05-07' },
    { playerId: 'b', name: 'Bob', date: '2025-03-04' },
    { playerId: 'a', name: 'Alice', date: '2026-02-05' },
  ];

  it('aggregates all time, sorted by count then name, with sorted dates', () => {
    expect(summarizeSitOutVolunteers(records)).toEqual([
      { name: 'Alice', count: 2, dates: ['2026-02-05', '2026-05-07'] },
      { name: 'Bob', count: 2, dates: ['2025-03-04', '2026-01-20'] },
      { name: 'Carl', count: 1, dates: ['2026-03-12'] },
    ]);
  });
});
