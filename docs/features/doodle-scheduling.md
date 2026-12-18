# Doodle scheduling and sit-out volunteering

## Purpose

Register availability for upcoming sessions and explicitly volunteer to sit out when needed.

## Entry Points

`#/doodle`, `#/attendance` (volunteering summary); [Doodle service](../../js/services/doodle.js), `POST /functions/v1/domain-mutation` (`save_doodle`).

## Expected Behavior

- Register an available day, cancel registration, volunteer to sit out, or undo a sit-out. Edits are staged until Save; Cancel discards them.
- Volunteering removes availability and adds a sit-out marker. Undo restores availability; canceling a registration does not count as volunteering.
- Attendance summaries can show all-time or recent volunteering counts and dated detail. Saved availability changes can enqueue [Telegram alerts](telegram-alerts.md).

## Edge Cases & Constraints

- Only playable Tuesday/Thursday sessions that are not in the past can be edited. Members edit their own availability; desktop admins can edit other players in Overall availability.
- A save cannot leave a player both registered and volunteered for the same day. No-op availability edits do not create availability changelog entries.
- Specs: [Doodle scheduling](../../.github/features/doodle-scheduling.md), [sit-out rules and historical backfill](../../.github/features/sit-out-volunteers.md).

## Verification Recipe

`npx vitest run tests/pages/doodle.test.js tests/services/sit-out-volunteers.test.js tests/supabase-sit-out-volunteers.test.js`
