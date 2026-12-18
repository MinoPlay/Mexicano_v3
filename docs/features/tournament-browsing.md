# Tournament browsing

## Purpose

Find an active or completed tournament and inspect its matches and standings.

## Entry Points

`#/tournaments`, `#/tournament/:date`; [list](../../js/pages/tournaments.js), [desktop list](../../js/desktop/pages/tournaments.js), [detail](../../js/pages/tournament.js).

## Expected Behavior

- List tournament dates newest first and show status. Open a row or card to inspect the dated event; desktop also provides a year filter and row preview.
- The detail view shows rounds, matches, scores, and the leaderboard. Use the player filter and round ordering to narrow the matches shown.
- Mexicano standings order by points, wins, points per game, then name; identical points and wins share a rank.

## Edge Cases & Constraints

- An empty list has its own empty state. A detail view does not grant permission to edit; see [tournament management](tournament-management.md).
- Specs: [tournament management](../../.github/features/tournament-management.md), [matches panel](../../.github/features/tournament-matches-panel.md), [ranking](../../.github/features/player-ranking.md).

## Verification Recipe

`npx vitest run tests/pages/tournaments.test.js tests/tournament/matches-all-rounds.test.js tests/tournament/tournament-view-access.test.js tests/tournament/leaderboard-elo-parity.test.js`
