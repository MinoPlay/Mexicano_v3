# Player statistics and profiles

## Purpose

Review player results over time and inspect performance against opponents or with partners.

## Entry Points

`#/statistics`; [mobile renderer](../../js/pages/statistics.js), [desktop renderer](../../js/desktop/pages/statistics.js), [profile component](../../js/components/player-profile.js).

## Expected Behavior

- Show sortable player results, including games, wins, losses, and scoring statistics. Period filters select all-time, month, or tournament data.
- Opening a player profile exposes overview, head-to-head, and partnership results, including recent games when available.
- The Attendance view shows participation rather than treating match totals as attendance percentages.

## Edge Cases & Constraints

- Show empty results for selections without matching data. Historical players must remain identifiable even if no longer on the active roster.
- Specs: [statistics](../../.github/features/statistics.md), [route-scoped data](../../.github/features/route-data-loading.md).

## Verification Recipe

`npx vitest run tests/pages/statistics.test.js tests/pages/statistics-sorting.test.js tests/pages/statistics-attendance.test.js tests/pages/recent-results.test.js`
