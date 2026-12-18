# Sign-in and player setup

## Purpose

Get club access, bind actions to the right player, and elevate temporarily for administrator tasks.

## Entry Points

[App startup](../../js/app.js), [onboarding dialog](../../js/components/onboarding-dialog.js), `#/settings`, `POST /functions/v1/claim-access`, `POST /functions/v1/elevate-admin`.

## Expected Behavior

- Sign in with an approved email magic link or the shared access code. Restore a persistent member grant when available.
- Select a player if access is granted but no player is bound. Binding an identity enables attribution; it is not admin elevation.
- An eligible administrator uses the separate admin code for time-limited elevation.
- Signing out from Settings clears the local session and player selection and reloads the app.

## Edge Cases & Constraints

- Magic-link requests do not create new accounts. Invalid codes and missing project configuration keep onboarding open with an error.
- Raw access and admin codes are not persisted. The Android callback differs from the browser callback; see [Android app](android-app.md).
- Specs: [onboarding](../../.github/features/onboarding.md), [email authentication](../../.github/features/email-authentication.md).

## Verification Recipe

`npx vitest run tests/components/onboarding-dialog.test.js tests/supabase-email-auth.test.js tests/supabase-persistent-access.test.js tests/supabase-edge-functions.test.js`

On staging, request a link for an approved test identity, open the email, and verify that the callback restores the correct player or prompts for binding. Verify that Settings only exposes admin controls after elevation.
