# Elo ratings and charts

## Purpose

Track player ratings across tournaments and see how results change ratings within an event.

## Entry Points

`#/elo-charts`, `#/tournament/:date`, `#/settings`; [rating engine](../../js/services/elo.js), [charts renderer](../../js/pages/elo-charts.js).

## Expected Behavior

- Display Classic, Score-based, or Team Elo according to the device's Elo Ratings setting; Classic is enabled by default.
- View latest-tournament and historical charts and select players to inspect. Within a tournament, Round 0 represents the pre-tournament rating; later points reflect played rounds.
- Match badges and standings use the event's rating baseline and completed matches.

## Edge Cases & Constraints

- The last selected rating cannot be disabled. Missing alternate-track data is not replaced with Classic Elo.
- `0-0` placeholders are unrated; Score-based Elo requires nonnegative integers totaling 25.
- Specs: [rating rules](../../.github/features/elo-rating-system.md), [progression chart](../../.github/features/tournament-elo-progression.md), [route reads](../../.github/features/route-data-loading.md).

## Verification Recipe

`npx vitest run tests/elo tests/pages/elo-member-typeahead.test.js tests/settings/elo-tracks.test.js tests/tournament/elo-progression-chart.test.js`
