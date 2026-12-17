import { vi, describe, it, expect, beforeEach } from 'vitest';

function makeLocalStorage() {
  let store = {};
  return {
    getItem: (key) => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; },
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i] ?? null,
  };
}
const localStorageStub = makeLocalStorage();
vi.stubGlobal('localStorage', localStorageStub);

import { Store } from '../../js/store.js';
import { eloText, eloHeader, buildEloDatasets } from '../../js/components/elo.js';

const ROW = { elo: 1200.4, scoreElo: 1100.6, teamElo: 990.2 };

beforeEach(() => localStorageStub.clear());

describe('Elo track preference', () => {
  it('defaults to Classic only and keeps the canonical order', () => {
    expect(Store.getEloTracks()).toEqual(['classic']);
    Store.setEloTracks(['team', 'classic']);
    expect(Store.getEloTracks()).toEqual(['classic', 'team']);
  });

  it('never stores an empty selection', () => {
    Store.setEloTracks(['score']);
    Store.setEloTracks([]);
    expect(Store.getEloTracks()).toEqual(['score']);
  });
});

describe('Elo display helpers', () => {
  it('show only the enabled ratings', () => {
    expect(eloText(ROW)).toBe('1200');
    expect(eloHeader('ELO')).toBe('ELO');

    Store.setEloTracks(['classic', 'team']);
    expect(eloText(ROW)).toBe('1200 / 990');
    expect(eloHeader('ELO')).toBe('Elo: Classic / Team');

    Store.setEloTracks(['score']);
    expect(eloText(ROW)).toBe('1101');
    expect(eloHeader('ELO')).toBe('Score Elo');
  });

  it('marks an enabled rating without data instead of hiding it', () => {
    Store.setEloTracks(['classic', 'score']);
    expect(eloText({ elo: 1200 })).toBe('1200 / —');
  });

  it('builds chart lines only for enabled ratings', () => {
    const history = { dates: ['d1'], players: { Ann: [{ date: 'd1', elo: 1016, delta: 16, scoreElo: 1001, teamElo: 1016, teamEloDelta: 16 }] } };
    const label = () => '';
    expect(buildEloDatasets(history, {}, label).map(d => [d.label, !!d.dashed])).toEqual([['Ann', false]]);

    Store.setEloTracks(['classic', 'team']);
    expect(buildEloDatasets(history, {}, label).map(d => [d.label, !!d.dashed])).toEqual([
      ['Ann · Classic', false], ['Ann · Team', true],
    ]);
  });
});
