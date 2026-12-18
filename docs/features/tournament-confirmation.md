# Tournament attendance confirmation

## Purpose

Let a rostered player confirm participation and see which players have confirmed.

## Entry Points

`#/`, `#/tournament/:date`; [Home](../../js/pages/home.js), [tournament detail](../../js/pages/tournament.js), [backend facade](../../js/services/backend.js).

## Expected Behavior

- An eligible player with a pending confirmation can confirm from the popup; tournament detail reflects the confirmed state.
- Confirmation applies to the bound player and dated roster, persists through the backend, and updates the confirmation display.
- Dismissing the popup is not confirmation.

## Edge Cases & Constraints

- Confirming requires current access and a roster match. The UI must not treat a rejected mutation as confirmation.
- Spec: [confirmation popup](../../.github/features/tournament-confirmation-popup.md).

## Verification Recipe

`npx vitest run tests/pages/home-confirmation.test.js tests/tournament/attendance-confirmation.test.js tests/services/backend-mutations.test.js`
