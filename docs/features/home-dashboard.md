# Home dashboard

## Purpose

See the latest tournament and current-month standings without navigating to a report.

## Entry Points

`/#/`, `/desktop/#/`; [mobile Home](../../js/pages/home.js), [desktop Home](../../js/desktop/pages/home.js).

## Expected Behavior

- Show latest-tournament and current-month results as separate, independently sortable tables.
- Desktop shows Elo movers for each table. Monthly deltas use the start-of-month baseline, not the last tournament's delta.
- Surface the [attendance confirmation](tournament-confirmation.md) flow when a player has a pending confirmation.

## Edge Cases & Constraints

- Empty months show a no-data state. Unknown Elo deltas are not plotted as zero.
- Home loads route-scoped tournament and rating data, not Doodle availability or attendance records.
- Specs: [current-month dashboard](../../.github/features/home-current-month.md), [route loading](../../.github/features/route-data-loading.md).

## Verification Recipe

`npx vitest run tests/pages/home-kpis.test.js tests/pages/home-confirmation.test.js tests/services/route-data.test.js`
