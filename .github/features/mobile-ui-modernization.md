# Mobile UI Modernization

## Goal

Modernize every route in the current phone UI while retaining the Mexicano identity, dark brand palette, browser PWA behavior, data contracts, routes, and backend. The desktop UI remains unchanged.

## Scope

In scope: Home, Tournaments, Tournament, Create Tournament, Statistics, ELO Charts, Attendance, Doodle, Settings, Logs, onboarding, shared dialogs, toast/error/empty/loading states, and mobile navigation.

Out of scope: `/desktop/`, framework migration, business-rule changes, backend schema changes, and native push delivery.

## Visual system

- Keep the blue/dark Mexicano identity.
- Use one token-based hierarchy for page backgrounds, cards, raised controls, borders, muted text, semantic states, spacing, radius, shadow, and motion.
- Page and component surfaces must not rely on one-off hard-coded colors for new work.
- Modern controls use 44px minimum interactive targets, 2px visible focus rings, and clear disabled/busy states.
- Motion is subtle and disabled by `prefers-reduced-motion: reduce`.
- The shell handles top and bottom safe areas without requiring the user to choose a device type.
- Dense content scrolls within its own component; the page itself never scrolls horizontally.

## Shell

- `#app` is the only mobile width-constrained shell.
- Page headers use a consistent title block and optional action.
- The bottom navigation exposes the active route with both visual state and `aria-current="page"`.
- Decorative icons are hidden from assistive technology.
- The native/installed PWA shell remains compatible with the browser PWA shell.

## Route migration

Routes retain their current route names and behavior. Each route moves to the shared visual primitives in these waves:

1. Home and Tournaments.
2. Tournament and Create Tournament.
3. Statistics, ELO Charts, and Attendance.
4. Doodle, Settings, and Logs.

## Acceptance

- 320px, 375px, and 430px viewports => no document-level horizontal scrolling.
- Primary and navigation controls => at least 44px interactive target.
- Keyboard focus on interactive elements => visible 2px focus indicator.
- Reduced motion enabled => transitions/animations are disabled.
- Home route active => Home navigation item has class `active` and `aria-current="page"`.
- Home data surfaces => fill the usable `#app` width; nested page-container padding must not create an additional 16px inset.
- Home table headers and rows => last column has 8px right padding so ELO changes do not touch the screen edge; cards remain full-width.
- Tournament route active => Tournaments navigation item has the same active semantics.
- Decorative navigation emoji => `aria-hidden="true"`.
- Device safe areas => top header and bottom navigation include `env(safe-area-inset-*)`.
- Existing browser PWA manifest, service worker, routing, permissions, and data behavior => unchanged.
- `/desktop/` => unchanged.

## Files

- `css/variables.css`
- `css/base.css`
- `css/components.css`
- `css/pages.css`
- `js/app.js`
- `js/components/nav.js`
- `js/components/*`
- `js/pages/*`
- `tests/mobile-ui-modernization.test.js`
