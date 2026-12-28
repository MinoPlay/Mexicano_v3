# Android app and builds

## Purpose

Build and sideload the mobile app as an Android APK, with the same core workflows and Android-specific sign-in handling.

## Entry Points

`npm run android:stage`, `npm run android:sync`, `npm run android:build`, `npm run android:release`; [Capacitor config](../../capacitor.config.json), [Android workflow](../../.github/workflows/android-apk.yml), `io.github.minoplay.mexicano://auth`.

## Expected Behavior

- Stage and bundle the mobile web assets. The debug command builds an installable development APK; the signed release workflow publishes a workflow artifact and attaches it to a GitHub Release. Manual runs use `v1.0.<APP_VERSION>`; tag runs use the triggering tag.
- The app handles the Android magic-link callback and offers shared-code sign-in. Cached reads and reconnect behavior use the bundled app rather than a browser service worker.

## Edge Cases & Constraints

- No desktop UI or native push in the APK. Signing credentials are external and must never be committed; the same release key is required for in-place upgrades.
- The native callback URL must be allowed by Supabase Auth. Native builds need the Android toolchain described in the [Android spec](../../.github/features/android-apk.md).

## Verification Recipe

`npx vitest run tests/android-packaging.test.js tests/services/platform.test.js tests/components/onboarding-dialog.test.js`

The packaging tests exercise manual and tag-triggered release selection with a mocked GitHub CLI; no release is published.

With the Android toolchain, build a debug APK, install it on a test device, and verify app startup, the staging magic-link callback, and the unavailable Web Push control. Real-device rendering and signing are not verified by Vitest.
