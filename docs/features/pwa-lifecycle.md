# PWA installation, offline use, and updates

## Purpose

Install the web app, revisit available cached views offline, and pick up new releases.

## Entry Points

`/`, `/desktop/`, `#/settings`; [manifest](../../manifest.json), [desktop manifest](../../desktop/manifest.json), [service worker](../../sw.js), [version helper](../../js/version.js).

## Expected Behavior

- The browser owns installation prompts; Settings shows installation status or browser instructions.
- The service worker serves cached assets when fetches fail. Previously loaded route data may be available from a persisted snapshot; returning online allows live reads and writes again.
- Settings displays the app version. Browser release updates use the service-worker controller change; the version comes from `APP_VERSION`.

## Edge Cases & Constraints

- A first offline visit may have no app or domain data cached. Supabase mutations require connectivity.
- Browser install menus vary by platform; iOS uses the Share menu. The native Android wrapper does not register the browser service worker.
- Specs: [installation](../../.github/features/pwa-installation.md), [app version and refresh](../../.github/features/app-version.md).

## Verification Recipe

`npx vitest run tests/sw-fetch.test.js tests/cache-offline.test.js tests/settings/app-version.test.js tests/pages/home-version-refresh.test.js`

On a supported test browser, open a populated test route online, install through the browser, then revisit the loaded route offline. Verify reads use the cached view and no write is reported as successful offline.
