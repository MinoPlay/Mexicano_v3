# Web Push and notification history

## Purpose

Receive tournament updates on subscribed devices and reopen recent notifications from the app.

## Entry Points

`#/settings` (Push Notifications), app notification bell; [push service](../../js/services/push.js), [notification store](../../js/services/notification-store.js), [pinned announcements](../../js/services/pinned-announcements.js), [service worker](../../sw.js), `POST /functions/v1/dispatch-outbox`.

## Expected Behavior

- Enabling Push requests browser permission and registers a subscription bound to the player. Re-enabling replaces the browser subscription.
- Tournament notifications target participants; supported admin controls can send a custom broadcast or target a player.
- The relay sends to matching subscriptions. The service worker handles receipt and opens or focuses the app on click; the bell shows local notification history.
- The bell also shows pinned announcements that open as detail cards and survive clearing notification history.

## Edge Cases & Constraints

- Requires an active member grant and browser support; iOS Web Push requires a home-screen install. The Capacitor APK does not support Web Push.
- Delivery failure does not silently delete subscriptions. Notification backup exports exclude subscription endpoint/key material.
- Spec: [Web Push](../../.github/features/push-notifications.md).

## Verification Recipe

`npx vitest run tests/services/push.test.js tests/services/notification-store.test.js tests/components/notification-bell.test.js tests/supabase-notification-rules.test.js`

In staging, subscribe a supported test browser and send a targeted message to that test player. Confirm the system notification appears, opens the app when clicked, and is listed in the bell.
