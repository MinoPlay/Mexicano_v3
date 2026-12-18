# Pages previews and publishing

## Purpose

Publish the production PWA and check branch changes on an isolated GitHub Pages preview.

## Entry Points

[Pages workflow](../../.github/workflows/pages.yml); pushes, branch deletions, and manual dispatch; `/`, `/desktop/`, `/preview/`, `/preview/<slug>/`, `/preview/<slug>/desktop/`.

## Expected Behavior

- Workflow publishes `main` at the site root and branch builds under preview slugs. Rebuilding the site removes deleted branch previews.
- The preview uses its own deploy identity and storage/cache namespace so preview state does not collide with production.

## Edge Cases & Constraints

- A branch name is normalized to a slug; use the workflow output to find the deployed path.
- Deployment is external to Vitest. Do not push or dispatch a workflow solely to verify the map.
- Spec: [preview deployment rules](../../.github/features/preview-deployments.md).

## Verification Recipe

`npx vitest run tests/deploy/deploy-env.test.js tests/sw-fetch.test.js`

After an authorized deployment, open the produced preview URL and its desktop variant, exercise one direct hash route, and verify its storage namespace differs from production.
