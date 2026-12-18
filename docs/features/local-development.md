# Local development and fixtures

## Purpose

Serve the app locally and use a disposable directory of historical fixture data when developing without a configured Supabase project.

## Entry Points

`npm start`, `npm run dev`, [local server](../../server.js), [fixture client](../../js/services/local.js), [startup](../../js/app.js).

## Expected Behavior

- `GET /api/local-data/status` reports fixture availability. With a configured `dataPath`, `GET /api/local-data/players` serves the roster and `GET /api/local-data/matches` aggregates dated match files.
- `POST /api/local-data/write` accepts supported fixture-file writes when a fixture directory is configured; `OPTIONS` serves the preflight.
- `GET /api/dev-config` returns local development configuration or an empty object. The startup loader uses local fixtures only on loopback and when Supabase is not configured.

## Edge Cases & Constraints

- Use the dev server only in a trusted local environment: endpoints are not production authentication boundaries. Do not query or share dev config from a checkout containing credentials.
- Use a disposable fixture tree for write checks. The write handler restricts paths and caps requests at 512 KiB.
- Reference: [local setup](../../README.md#local-development--file-system-local-configjson).

## Verification Recipe

1. In a disposable checkout with no local credentials or fixture configuration, run `npm start` and open `http://localhost:3000/api/local-data/status`; expect `{"available":false}`.
2. Set `dataPath` in `local-config.json` to a disposable directory with `players.json` and a dated tournament fixture, then restart. Verify status is available, the players endpoint returns the fixture roster, and the matches endpoint returns the fixture's normalized match rows.
