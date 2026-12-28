# Android APK

## Goal

Package the existing mobile PWA as a signed Capacitor Android application without maintaining a second UI or data layer.

## Scope

- Mobile routes from `/` only.
- Capacitor Android wrapper with bundled static assets.
- Supabase magic-link deep-link callback and shared-code fallback.
- Android safe areas, status/navigation bars, splash/icon assets, lifecycle, offline snapshots, and reconnect behavior.
- Local debug APK and signed release APK for sideloading.

## Out of scope

- `/desktop/` packaging.
- Google Play AAB/store publishing.
- Native FCM/Web Push delivery.
- A separate native UI.

## Runtime platform contract

- `isNativeApp()` is `true` only inside the Capacitor Android shell.
- Browser PWA service workers remain enabled; the bundled app does not register a service worker.
- Browser Web Push is unsupported in the bundled app and must be displayed as unavailable.
- Native magic links use the custom callback URL `io.github.minoplay.mexicano://auth`.
- Existing browser magic links continue to use the current browser page URL.
- External Supabase callback URLs may be passed into `captureAuthSessionFromUrl(url)` without changing browser callback behavior.

## Packaging

- Android application ID: `io.github.minoplay.mexicano`.
- Capacitor `webDir`: `www`.
- A Python staging script copies only mobile production assets into `www`.
- `index.html`, manifest, service worker, mobile CSS/JS, assets, and public data are included.
- Development, tests, desktop, Supabase infrastructure, scripts, and dependency trees are excluded.
- Signing files are never committed.

## Authentication setup

- Add `io.github.minoplay.mexicano://auth` to the Supabase Auth allowed redirect URL list before shipping an APK.
- The Capacitor App plugin receives Android `VIEW` callbacks with that scheme and forwards the callback URL to the existing Supabase session parser.
- `MEXICANO_KEYSTORE_BASE64`, `MEXICANO_KEYSTORE_PASSWORD`, `MEXICANO_KEY_ALIAS`, and `MEXICANO_KEY_PASSWORD` are the four GitHub Actions secrets required for signed APK builds.
- Keep the release keystore outside git and retain it permanently; changing it prevents Android in-place upgrades.
- Android debug builds use Gradle's local debug key and are for development only.

## Acceptance

- Browser runtime => native false, service worker true, Web Push capability uses browser support.
- Native runtime => native true, service worker false, Web Push false.
- Browser auth redirect => current page URL before the route hash.
- Native auth redirect => `io.github.minoplay.mexicano://auth`.
- Android callback URL containing a Supabase token fragment => session is captured.
- Staged web directory => required mobile files present; desktop/tests/node_modules absent.
- `npm run android:sync` => Capacitor web assets and Android platform synchronized.
- Debug Gradle build => installable APK.
- Release Gradle build with injected signing secrets => signed APK.
- No signing material or service secret is tracked by git.

## Build and release

- Local debug APK: `npm run android:build`
- Local signed release: set the four `MEXICANO_*` signing environment variables, then run `npm run android:release`
- The GitHub Actions workflow `Build Android APK` produces a signed workflow artifact.
- SDK setup explicitly installs `platform-tools`, `platforms;android-37.0`, and `build-tools;36.0.0`; it must not use the setup action's obsolete default `tools` package.
- Manual runs create or update a GitHub Release tagged and titled `v1.0.<APP_VERSION>` at the selected commit. Runs started from a `v*` tag create or update the matching GitHub Release with the APK.
- Android `versionCode` and `1.0.<version>` track `APP_VERSION` from `sw.js` unless explicitly overridden for a one-off build.

## Files

- `capacitor.config.json`
- `android/`
- `scripts/stage-capacitor-web.py`
- `js/services/platform.js`
- `js/app.js`
- `js/components/onboarding-dialog.js`
- `js/pages/settings.js`
- `js/services/supabase.js`
- `.github/workflows/android-apk.yml`
