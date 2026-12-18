# App layouts, device padding, and seasonal presentation

## Purpose

Use the app in its mobile or desktop layout without losing access to the shared workflows.

## Entry Points

`/`, `/desktop/`, `/#/settings` (iPhone Device); [mobile UI](../../js/ui.js), [desktop UI](../../js/desktop/ui.js), [startup](../../js/app.js).

## Expected Behavior

- Mobile presents the compact layout and bottom navigation; desktop presents its navigation and wider table/panel layouts. Shared routes keep their workflow behavior; Players and Compare are desktop-only.
- Mobile Settings offers a per-device iPhone padding toggle for notch/status-bar clearance. Desktop Settings does not offer this toggle.
- In the seasonal release, the Christmas theme decorates both layouts without changing route controls. The startup holiday poster can be dismissed across both layouts in the same browser.

## Edge Cases & Constraints

- Reduced-motion preferences suppress decorative snowfall. The holiday poster must fit a small viewport and be dismissible by keyboard.
- Specs: [mobile UI](../../.github/features/mobile-ui-modernization.md), [desktop UI](../../.github/features/desktop-ui.md), [device padding](../../.github/features/device-type-padding.md), [seasonal theme](../../.github/features/christmas-theme.md), [holiday poster](../../.github/features/holiday-poster.md).

## Verification Recipe

`npx vitest run tests/mobile-ui-modernization.test.js tests/desktop-responsive-layout.test.js tests/components/desktop-nav.test.js tests/settings/device-type.test.js tests/christmas-theme.test.js`

Use a staging browser profile with no saved poster dismissal. Open the app, dismiss the poster with the keyboard, and reload in the other layout. Verify the poster stays dismissed and route controls still work.
