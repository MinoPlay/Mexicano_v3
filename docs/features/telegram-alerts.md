# Telegram alerts

## Purpose

Notify the configured Telegram groups about scheduling and tournament events and let administrators check the integration.

## Entry Points

`#/doodle`, `#/create-tournament`, `#/tournament/:date`, `#/settings` (test alert); [Telegram service](../../js/services/telegram.js), `POST /functions/v1/domain-mutation`, `POST /functions/v1/dispatch-outbox`.

## Expected Behavior

- Supported domain events enqueue alerts after a successful save. Doodle changes report added or removed dates, not a resubmitted unchanged selection.
- The dispatcher relays queued alerts to a DataHub GitHub Actions workflow. An admin can enqueue a test alert from Settings.

## Edge Cases & Constraints

- Enqueueing successfully is not proof of Telegram delivery. The relay and provider are external; credentials must remain server-side.
- Test alerts require administrator authorization. Failed or rejected saves must not look like successful alert delivery.
- Spec: [Telegram triggers and relay](../../.github/features/telegram-alerts.md).

## Verification Recipe

`npx vitest run tests/services/telegram.test.js tests/services/telegram-dispatch.test.js tests/services/relay-dispatch-timeout.test.js tests/supabase-notification-rules.test.js`

With an isolated staging relay and test chat, enqueue one Settings test alert, check relay status, and confirm one message reaches the chat.
