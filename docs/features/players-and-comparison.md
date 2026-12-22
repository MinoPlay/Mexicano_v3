# Players and comparison

## Purpose

Browse player metrics and compare selected players side by side on desktop.

## Entry Points

`/desktop/#/players`, `/desktop/#/players/compare?p=<comma-separated-names>`; [Players](../../js/desktop/pages/players.js), [Compare](../../js/desktop/pages/player-compare.js).

## Expected Behavior

- Browse a sortable player grid, select rows to view individual insights, and select at least two players to start a comparison.
- Partners and Opponents default to highest Win% first.
- Members only filters the player grid, Partners and Opponents tables, and all four relationship picks to active members without changing the selected profile or its match history.
- Compare performance metrics and Elo histories on a shared date axis. Removing a player updates the comparison selection.

## Edge Cases & Constraints

- Desktop-only routes. The comparison discards duplicate names and names not found in the player data.
- References: [desktop UI spec](../../.github/features/desktop-ui.md), [Players tab](../../.github/skills/tab-players/SKILL.md).

## Verification Recipe

`npx vitest run tests/desktop/players.test.js tests/pages/player-compare.test.js tests/services/player-insights.test.js tests/components/data-grid.test.js`

In the desktop app with at least two players, select two rows, open Compare, and verify both players appear. Remove one and verify the selection and comparison update.

Open a profile with active and inactive match partners and opponents. Turn Members only off and back on. Verify both tables and the four picks update, while the selected profile and Recent matches stay unchanged.
