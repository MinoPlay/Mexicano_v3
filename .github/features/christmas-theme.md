# Christmas theme

The current UI and desktop UI share a Christmas theme: evergreen surfaces, ivory text, brass controls, and a small padel-court illustration with a cranberry net in Home's Latest Tournament header. Home also has a string of lights below the app header and Santa hats on the app title, Latest Tournament, and Current Month. A brief snowfall plays behind the interface once at launch. Layout and workflows stay the same.

## Activation

`CHRISTMAS_THEME_ENABLED` in `js/app.js` is the only switch. It ships enabled and stays on until a maintainer sets it to `false` and deploys that commit. There is no calendar rule, user setting, or stored preference. Bump `APP_VERSION` in `sw.js` for either release so installed PWAs pick it up.

## Acceptance

- Enabled + open either UI, including a direct link to a non-Home route → themed controls and surfaces from the first route render.
- Enabled + Home with tournament data → the same heading, date, and scores, with a static court motif that does not cover the text. No tournament data → the existing empty state.
- Enabled + open Home in either UI → static lights and hats decorate the named headings without changing their text or intercepting controls.
- Enabled + no reduced-motion preference → one decorative snowfall lasting under five seconds, with no restart on route changes. Reduced motion → no snowfall; static decorations remain.
- Enabled + narrow viewport or keyboard navigation → existing controls still fit and work, focus is visible, and dense tables still scroll within their containers.
- Disabled + load the new release → the original appearance with no decorations in either UI, with no reset needed. Offline clients keep their cached release until they reconnect and update.
