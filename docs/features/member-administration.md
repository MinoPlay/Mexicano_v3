# Member administration

## Purpose

Maintain the player roster and manage approval for named email sign-in.

## Entry Points

`#/settings` (Members); [member helpers](../../js/services/members.js), `POST /functions/v1/domain-mutation` for adding a player; `npm run auth:user:supabase -- <approve|revoke|status> <email>` ([operator script](../../scripts/supabase/manage-auth-user.mjs)).

## Expected Behavior

- Elevated admins can add a roster name in Settings. A successful backend save makes the player available for future selection.
- Settings confirms before removing a name from the current member list. This is separate from access revocation and does not erase historical matches.
- An operator can approve or revoke named sign-in, or inspect a member's approval status.

## Edge Cases & Constraints

- Blank and duplicate names are rejected. The Settings removal handler edits the client list; do not assume it deactivates the canonical Supabase player.
- Auth CLI requires a valid email and server-side credentials. Use only a staging project for verification that modifies users.
- Specs: [member creation](../../.github/features/add-member.md), [email authentication](../../.github/features/email-authentication.md), [Supabase ownership](../../.github/features/supabase-migration.md).

## Verification Recipe

`npx vitest run tests/supabase-edge-functions.test.js tests/supabase-email-auth.test.js`

In staging, add a unique player from Settings, reload, and confirm the new player appears in roster choices; resubmit the same name and confirm rejection. Use the CLI `status` command for a staging identity to verify lookup without changing approval.
