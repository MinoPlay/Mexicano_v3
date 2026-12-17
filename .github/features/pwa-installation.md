# PWA Installation

## Behaviour
Mexicano uses **native browser install affordances** — no custom install button.

The browser decides when the PWA is installable and surfaces its own UI:
- **Android Chrome**: mini-infobar at bottom, or "Add to Home Screen" in browser menu
- **Desktop Chrome/Edge**: install icon in address bar
- **iOS Safari**: "Add to Home Screen" via Share sheet (browser limitation — no API)

## What we do NOT do
- Do NOT call `e.preventDefault()` on `beforeinstallprompt`
- Do NOT show a custom install button that requires the deferred prompt event

## Settings Page
The Settings page shows install status only:
- If running as installed PWA (`display-mode: standalone`): show "App is installed ✅"
- Otherwise: show informational text pointing to browser menu

## Service Worker
The current and desktop entry points register their own module service workers from an inline script. The desktop worker reuses the shared implementation with its own scope and cache. Browser push stays on the current worker.

The Capacitor Android shell bundles these same static assets but does not register a service worker. Native runtime capability checks prevent the browser worker and Web Push flow from being treated as available inside the APK.

## Manifest
`manifest.json` at the repo root describes the existing PWA and is unchanged. `desktop/manifest.json` describes Mexicano Desktop and uses `/desktop/` within each deployment as its start URL and scope. Both manifests use their resolved start URL as their implicit ID so each deployed path, including previews, has a distinct install identity.

## Icons
`assets/icons/icon-192.png` and `assets/icons/icon-512.png`.
Both use `purpose: "any maskable"`.
