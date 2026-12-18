# Supabase data operations

## Purpose

Import legacy data, create and verify backup exports, and repair an explicitly reviewed test dataset.

## Entry Points

`npm run migrate:datahub:supabase -- --dry-run`, `npm run backup:supabase:github`, `node scripts/supabase/verify-backup.mjs <DataHub-root>`; [scripts](../../scripts/supabase), [migrations](../../supabase/migrations), [repair SQL](../../supabase/scripts).

## Expected Behavior

- Import normalizes legacy DataHub rosters, tournaments, and related records for Supabase. Dry-run reports the data summary without importing.
- Export writes compatibility JSON and sanitized canonical snapshots with a hashed manifest. The verifier checks the export's hashes and row counts.
- DataHub owns the external scheduled backup. This repo also contains operator SQL for inspecting or repairing tournament data and backfilling volunteering history.

## Edge Cases & Constraints

- Supabase is authoritative; DataHub output is not the live write path. Exports exclude auth/session secrets and Web Push subscription material.
- Live imports, exports, and repair scripts need explicit environment selection and appropriate credentials. Use fixtures or staging for verification.
- Specs: [Supabase migration and backups](../../.github/features/supabase-migration.md), [sit-out backfill](../../.github/features/sit-out-volunteers.md).

## Verification Recipe

`npx vitest run tests/supabase-migration.test.js tests/supabase-backup.test.js tests/supabase-corrupt-tournament-scripts.test.js tests/supabase-sit-out-volunteers.test.js`

For an existing disposable export, run `node scripts/supabase/verify-backup.mjs <DataHub-root>` with the actual fixture root and no `DATAHUB_ROOT` override. Verify the report succeeds; it does not run the external schedule.
