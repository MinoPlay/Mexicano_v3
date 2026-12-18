# Mexicano Tournament Manager

A Progressive Web App (PWA) for managing **Mexicano-format padel/tennis tournaments** — with ELO ratings, player statistics, attendance tracking, and scheduling.

## Features

- **Live tournament management** — create, run, and score multi-round Mexicano tournaments (4 / 8 / 12 / 16 players)
- **ELO rating system** — Classic and Scored ELO variants tracked across all tournaments
- **Player statistics** — per-tournament and all-time stats (wins, losses, points, averages, win rate)
- **Attendance tracking** — derived from match participation; monthly views and historical percentages
- **Doodle scheduling** — players indicate availability for upcoming dates
- **Offline support** — service worker caches the app for offline use
- **Dark / Light theme**

## Prerequisites

- [Node.js](https://nodejs.org/) (v18+)

## Running Locally

```bash
node server.js
```

The app starts at **http://localhost:3000**. No `npm install` is needed — the server uses only Node.js built-in modules. (Dev dependencies like Playwright are only required for running tests.)

On first launch with no existing data, demo seed data (12 players, 3 tournaments) is loaded automatically so you can explore the app immediately.

## Data Sources

### Supabase source of truth

Production reads and writes use Supabase. DataHub_Mexicano is a generated backup and compatibility export:

- `supabase/migrations/` defines canonical tables, RLS, access grants, audit events, projections, and the notification outbox.
- `scripts/supabase/import-datahub.mjs` backfills Supabase from the existing `C:\Private\DataHub_Mexicano\mexicano_v3\backup-data` folder.
- `scripts/supabase/export-to-github.mjs` writes legacy JSON plus sanitized canonical snapshots and a hashed manifest.
- `scripts/supabase/verify-backup.mjs` validates exported hashes and row counts.
- `.github/features/supabase-migration.md` documents the source-of-truth rules and the derived-data policy for ELO.

Use the local migration flow when the source repo is available on disk:

```bash
SUPABASE_URL="https://<project>.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="<service-role-key>" \
DATAHUB_ROOT="C:/Private/DataHub_Mexicano/mexicano_v3" \
node scripts/supabase/import-datahub.mjs
```

To preview the import without writing to Supabase, add `--dry-run`. Browser configuration is loaded from `data/supabase-config.json`; it contains only the public project URL and anon key.

### Local development — file system (`local-config.json`)

When running on the local dev server (`npm start`), the server reads an optional **`local-config.json`** file from the project root (git-ignored) to serve real match data from your file system.

Create the file:

```json
{
  "dataPath": "C:\\path\\to\\your\\backup-data"
}
```

The `dataPath` directory should contain:

| File / pattern | Purpose |
|---|---|
| `players.json` | Array of player objects with a `Name` field |
| `YYYY-MM-DD.json` (nested in any subfolder) | Tournament day files with a `matches` array (PascalCase fields) |

The server exposes these via local API endpoints:

| Endpoint | Description |
|---|---|
| `GET /api/local-data/status` | Returns `{ "available": true/false }` indicating if local data is configured |
| `GET /api/local-data/players` | Returns the contents of `players.json` |
| `GET /api/local-data/matches` | Recursively collects all matches from `YYYY-MM-DD.json` files |

On app load, if the local data API is available, matches and players are imported into `localStorage` automatically (once per session).

### Cloud / production — Supabase

On first use, the app creates an anonymous Supabase Auth session, validates the shared app code through an Edge Function, and binds the selected player for attribution. Admin operations require separate temporary elevation.

Pages use `js/services/backend.js`; they do not call GitHub or Supabase directly. Cached data remains readable offline, while mutations are blocked until connectivity returns. Telegram and Web Push use a durable Supabase outbox and server-side DataHub GitHub Actions relays.

DataHub runs the backup workflow Tuesday and Thursday at 08:15 `Europe/Copenhagen`. It exports legacy-compatible JSON and sanitized canonical tables, but excludes auth/session data and Web Push endpoint/key material.

### Summary

| Environment | Data source | Mechanism |
|---|---|---|
| **Local dev** (no `local-config.json`) | Demo seed data | Auto-populated in `localStorage` on first load |
| **Local dev** (with `local-config.json`) | Local JSON files on disk | Served by `server.js` via `/api/local-data/*` endpoints |
| **Cloud / production** | GitHub repository | GitHub Contents API, configured in Settings |

## Testing

Unit / logic tests use [Vitest](https://vitest.dev/) (jsdom):

```bash
npm run test:unit            # full unit suite
npx vitest run <test-file>   # targeted run (used by the TDD skill)
```

End-to-end tests use [Playwright](https://playwright.dev/):

```bash
npm test              # headless
npm run test:headed   # with browser UI
npm run test:ui       # Playwright interactive UI
```

## Development Workflow (AI Skills)

This repo ships caveman-style **skills** under `.github/skills/*/SKILL.md` that guide
AI-assisted development. They replace the older `.github/agents/*` sub-agent setup.

| Skill | Use when | Does |
|---|---|---|
| [**feature-map**](.github/skills/feature-map/SKILL.md) | Change user- or operator-facing behavior | Find the [Feature Map](docs/features/README.md), read the linked canonical spec, and maintain the map and verification recipes |
| **mexicano-tdd** | Add, change, fix, or implement a feature/tab (home, tournaments, statistics, elo-charts, attendance, doodle, logs, settings, …) | Inline TDD pipeline: research (read/update feature MD + acceptance pairs) → failing Vitest (RED) → minimal `js/` change (GREEN) → finalize (full suite + bump `sw.js` `CACHE_NAME`) |
| **mexicano-architect** | Design / tech decisions, PWA & service-worker questions, GitHub-as-backend data shape, general guidance not tied to one TDD change | MD-first architect guidance (PWA, Vanilla JS, GitHub-as-backend). No test pipeline |

Rule of thumb: **"build / fix this"** → `mexicano-tdd`; **"how / why / what approach"** →
`mexicano-architect`.

Conventions enforced by the skills:

- `.github/features/*.md` = source of truth. Read first, update on behavior change.
- Failing test (hardcoded expected data) FIRST, then implementation to green.
- Scope: tests only under `tests/**`, implementation only under `js/**`, canonical specs under
  `.github/features/*.md`, and map summaries under `docs/features/`; `sw.js` cache bump is the finalize step (once per feature).
- No frameworks, no build step, no new dependencies — Vanilla JS PWA.

> Communication-style skills (`caveman`, etc.) live separately under `.agents/skills/` and are
> orthogonal to the dev workflow.

## Project Structure

```
├── index.html              # SPA entry point
├── server.js               # Local dev server (Node.js, no dependencies)
├── sw.js                   # Service worker for offline caching
├── manifest.json           # PWA manifest
├── local-config.json       # (git-ignored) local data path config
├── js/
│   ├── app.js              # App bootstrap & routing
│   ├── router.js           # Client-side SPA router
│   ├── store.js            # localStorage wrapper with auto-sync
│   ├── state.js            # Reactive state management
│   ├── services/           # Business logic (ELO, stats, GitHub sync, …)
│   ├── components/         # Reusable UI components
│   └── pages/              # Page renderers (home, tournaments, stats, …)
├── css/                    # Stylesheets (variables, base, components, pages)
├── assets/                 # Icons and images
├── docs/                   # Detailed design documentation
└── scripts/                # Python utility scripts (data generation)
```

## Documentation

See the `docs/` folder for detailed design documents:

1. [Application Overview](docs/01-OVERVIEW.md)
2. [Data Models](docs/02-DATA-MODELS.md)
3. [Tournament Engine](docs/03-TOURNAMENT-ENGINE.md)
4. [ELO & Statistics](docs/04-ELO-AND-STATISTICS.md)
5. [Attendance & Scheduling](docs/05-ATTENDANCE-AND-SCHEDULING.md)
6. [Implementation Guide](docs/06-IMPLEMENTATION-GUIDE.md)
7. [GitHub Backend](docs/07-GITHUB-BACKEND.md)
