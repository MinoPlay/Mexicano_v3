# Live tournament management

## Purpose

Set up a Mexicano tournament, score rounds, and publish final results.

## Entry Points

`#/create-tournament`, `#/tournament/:date`; [tournament service](../../js/services/tournament.js), `POST /functions/v1/domain-mutation` ([handler](../../supabase/functions/domain-mutation/index.ts)).

## Expected Behavior

- Start with a date, courts, and a roster of 4, 8, 12, or 16 players. A same-date active replacement requires confirmation and preserves confirmation for retained players.
- Enter or correct scores and advance rounds. Completing the event saves results and updates the leaderboard and rating views.
- A completed tournament cannot be overwritten by starting another for the same date.

## Edge Cases & Constraints

- Creation and administrative actions require elevated access. Match editing applies the active tournament's access rules; seeing the event does not grant write access.
- Match scores follow the 25-point scoring rules. Offline writes cannot be committed to Supabase.
- Specs: [lifecycle and access](../../.github/features/tournament-management.md), [local round diagnostics](../../.github/features/tournament-round-logs.md).

## Verification Recipe

`npx vitest run tests/pages/create-tournament-override.test.js tests/tournament/tournament-lifecycle.test.js tests/tournament/previous-round-edit.test.js tests/tournament/tournament-access-control.test.js tests/tournament/admin-only-controls.test.js`
