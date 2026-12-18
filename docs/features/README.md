# Feature Map

Active user and operator workflows in Mexicano. `.github/features/` remains the source of truth for detailed behavior; the [feature-map skill](../../.github/skills/feature-map/SKILL.md) keeps this index and the linked verification recipes current. Hash routes work at the site root and under `/desktop/` unless marked desktop-only.

| Feature | Status | Entry points | Doc |
|---|---|---|---|
| Home dashboard | Active | `#/` | [Home dashboard](home-dashboard.md) |
| Tournament browsing | Active | `#/tournaments`, `#/tournament/:date` | [Tournament browsing](tournament-browsing.md) |
| Live tournament management | Active | `#/create-tournament`, `#/tournament/:date`, `domain-mutation` | [Tournament management](tournament-management.md) |
| Tournament attendance confirmation | Active | `#/`, `#/tournament/:date` | [Tournament confirmation](tournament-confirmation.md) |
| Player statistics and profiles | Active | `#/statistics` | [Player statistics](player-statistics.md) |
| Players and comparison | Active | `/desktop/#/players`, `/desktop/#/players/compare` | [Players and comparison](players-and-comparison.md) |
| Elo ratings and charts | Active | `#/elo-charts`, `#/tournament/:date`, `#/settings` | [Elo ratings and charts](elo-ratings-and-charts.md) |
| Attendance tracking | Active | `#/attendance`, `#/statistics`, `#/settings`, `domain-mutation` | [Attendance tracking](attendance-tracking.md) |
| Doodle scheduling and sit-out volunteering | Active | `#/doodle`, `#/attendance`, `domain-mutation` | [Doodle scheduling](doodle-scheduling.md) |
| Sign-in and player setup | Active | `js/app.js`, `#/settings`, `claim-access`, `elevate-admin` | [Sign-in and player setup](sign-in-and-player-setup.md) |
| Member administration | Active | `#/settings`, `domain-mutation`, `npm run auth:user:supabase` | [Member administration](member-administration.md) |
| Audit logs | Active | `#/logs`, `#/settings` | [Audit logs](audit-logs.md) |
| Telegram alerts | Active | `#/doodle`, `#/settings`, `dispatch-outbox` | [Telegram alerts](telegram-alerts.md) |
| Web Push and notification history | Active | App notification bell, `#/settings`, `dispatch-outbox` | [Web Push](web-push.md) |
| PWA installation, offline use, and updates | Active | `/`, `/desktop/`, `#/settings`, `sw.js` | [PWA lifecycle](pwa-lifecycle.md) |
| App layouts, device padding, and seasonal presentation | Active | `/`, `/desktop/`, `/#/settings`, `js/app.js` | [App presentation](app-presentation.md) |
| Local development and fixtures | Active | `npm start`, `npm run dev`, `/api/dev-config`, `/api/local-data/*` | [Local development](local-development.md) |
| Supabase data operations | Active | `npm run migrate:datahub:supabase`, `npm run backup:supabase:github`, backup verifier and SQL scripts | [Supabase data operations](supabase-data-operations.md) |
| Pages previews and publishing | Active | `.github/workflows/pages.yml`, `/preview/<slug>/` | [Pages deployments](pages-deployments.md) |
| Android app and builds | Active | Capacitor Android app, `npm run android:build`, `npm run android:release`, `.github/workflows/android-apk.yml` | [Android app](android-app.md) |

## Coverage notes

- Old GitHub PAT bootstrap is not listed as an active user workflow. The `/logs` renderer shows Supabase audit events, not the legacy local round log.
- Vitest covers logic and selected UI paths. No tracked Playwright suites were found despite the package scripts and older testing guide. Browser install, device behavior, and hosted/provider integrations have manual checks where local tests cannot confirm the end-to-end result.
