# Attendance tracking

## Purpose

Inspect attendance by date and across the year, and record sessions that did not have a tournament.

## Entry Points

`#/attendance`, `#/statistics` (Attendance), `#/settings` (manual attendance); [attendance service](../../js/services/attendance.js), [manual entry dialog](../../js/components/manual-attendance-dialog.js), `POST /functions/v1/domain-mutation`.

## Expected Behavior

- Show calendar and statistical views based on tournament participation and manually recorded sessions. Desktop also shows a year overview heatmap.
- An administrator can record or update a dated manual session. It contributes to attendance summaries without creating a tournament.
- The volunteering column summarizes [sit-outs](doodle-scheduling.md) separately from attendance and can show the underlying dates.

## Edge Cases & Constraints

- Manual attendance requires a valid date without an existing tournament and at least one player. Duplicate player selections do not create duplicate attendance.
- Specs: [manual entry](../../.github/features/manual-attendance.md), [sit-outs](../../.github/features/sit-out-volunteers.md), [production storage](../../.github/features/supabase-migration.md).

## Verification Recipe

`npx vitest run tests/pages/attendance.test.js tests/desktop/attendance.test.js tests/services/attendance-year-matrix.test.js tests/components/manual-attendance-supabase.test.js tests/settings/attendance-admin-only.test.js`
