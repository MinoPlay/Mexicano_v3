# Audit logs

## Purpose

Let elevated administrators inspect recorded domain actions and their associated actor, time, and details.

## Entry Points

`#/logs`, `#/settings` (Enable Logs); [renderer](../../js/pages/git-logs.js), Supabase `GET /rest/v1/audit_events`.

## Expected Behavior

- The Logs navigation item is shown when the user is elevated and the device's Logs toggle is enabled. The toggle is off by default.
- Load the latest Supabase audit events newest first, showing the actor (or System), action, entity, and available details.
- Show an explicit empty or error state rather than treating a failed load as no events.

## Edge Cases & Constraints

- Server authorization protects the audit feed, including direct route navigation. The device toggle does not turn off server-side auditing.
- The view is append-only and fetches up to 200 events by default. Local tournament round diagnostics are separate.
- References: [Supabase audit model](../../.github/features/supabase-migration.md), [Logs tab](../../.github/skills/tab-logs/SKILL.md).

## Verification Recipe

`npx vitest run tests/pages/audit-logs.test.js tests/components/nav-logs.test.js tests/settings/logs-toggle.test.js tests/supabase-review-hardening.test.js`
