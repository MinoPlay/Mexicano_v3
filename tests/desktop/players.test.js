import { afterEach, expect, it, vi } from 'vitest';
import { renderPlayers } from '../../js/desktop/pages/players.js';
import { Store } from '../../js/store.js';

const matches = [
  ['Better', 'Tough', [true, true, false]],
  ['Worse', 'Tougher', [true, false, false]],
  ['Old winner', 'Old victim', [true, true, true]],
  ['Old loser', 'Old nemesis', [false, false, false]],
  ['Short', 'Short opponent', [true]],
].flatMap(([partner, opponent, results]) => results.map(won => ({
  date: '2026-01-01',
  scoreTeam1: won ? 15 : 10,
  scoreTeam2: won ? 10 : 15,
  team1Player1Name: 'Historical',
  team1Player2Name: partner,
  team2Player1Name: opponent,
  team2Player2Name: 'Old regular',
}))).map((match, index) => ({ ...match, roundNumber: index + 1 }));

let cleanup;
let container;

afterEach(() => {
  cleanup?.();
  container?.remove();
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

function mount(members) {
  vi.spyOn(Store, 'getMatches').mockReturnValue(matches);
  vi.spyOn(Store, 'getMembers').mockReturnValue(members);
  vi.spyOn(Store, 'isMatchesFullyLoaded').mockReturnValue(false);
  container = document.body.appendChild(document.createElement('div'));
  cleanup = renderPlayers(container, { p: 'Historical' });
  return container;
}

const picks = (container) => [...container.querySelectorAll('.player-pick-name')].map(el => el.textContent);
const pairNames = (container, section) => [...container.querySelectorAll(`#pd-${section} [data-player]`)]
  .map(el => el.dataset.player);

it('reranks picks and filters both relationship tables without changing the historical profile', () => {
  const container = mount(['better', 'Worse', 'Tough', 'Tougher', 'Short', 'Short opponent']);
  const checkbox = container.querySelector('#players-members-only');
  const recent = () => container.querySelector('#pd-recent').textContent;
  const recentHistory = recent();

  function expectFiltered() {
    expect(picks(container)).toEqual(['Better', 'Worse', 'Tougher', 'Tough']);
    expect(pairNames(container, 'partners').sort()).toEqual(['Better', 'Short', 'Worse']);
    expect(pairNames(container, 'opponents').sort()).toEqual(['Short opponent', 'Tough', 'Tougher']);
  }

  expect(checkbox.checked).toBe(true);
  expectFiltered();

  checkbox.click();
  expect(picks(container)).toEqual(['Old winner', 'Old loser', 'Old nemesis', 'Old victim']);
  expect(pairNames(container, 'partners')).toContain('Old winner');
  expect(pairNames(container, 'opponents')).toContain('Old victim');
  expect(container.querySelector('.player-hero h2').textContent).toBe('Historical');
  expect(window.location.hash).toBe('#/players?p=Historical');
  expect(recent()).toBe(recentHistory);

  checkbox.click();
  expectFiltered();
  expect(container.querySelector('.player-hero h2').textContent).toBe('Historical');
  expect(window.location.hash).toBe('#/players?p=Historical');
  expect(recent()).toBe(recentHistory);
  expect(recent()).toContain('Old winner');
});

it('shows eligible table rows even when no active counterpart meets the pick minimum', () => {
  const container = mount(['Short', 'Short opponent']);
  expect(picks(container)).toEqual(['—', '—', '—', '—']);
  expect(pairNames(container, 'partners')).toEqual(['Short']);
  expect(pairNames(container, 'opponents')).toEqual(['Short opponent']);
});

it('defaults both relationship tables to highest win rate first', () => {
  const container = mount(['Better', 'Worse', 'Tough', 'Tougher', 'Short', 'Short opponent']);
  expect({
    partners: pairNames(container, 'partners'),
    opponents: pairNames(container, 'opponents'),
  }).toEqual({
    partners: ['Short', 'Better', 'Worse'],
    opponents: ['Short opponent', 'Tough', 'Tougher'],
  });
});
