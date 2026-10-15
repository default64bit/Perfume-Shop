# ADR-0020: CI/CD and deployment

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

CI (GitHub Actions) on every PR, with cached pnpm store:

1. Install (`--frozen-lockfile`)
2. Lint and `nuxt typecheck`
3. Unit and component tests
4. Integration tests against a Postgres service container, including migrating from scratch
5. Build (`nuxt build`)
6. E2E (Playwright) against the built app on PRs touching UI or API; dependency audit; secret scanning

CD:

- Build once, deploy the same artifact to every environment (staging then production). Promotion from staging to production can be manual.
- Release steps in order: run migrations (ADR-0007) → deploy new version → health/readiness check → automatic rollback on failure.
- Containerize with a multi-stage Dockerfile (Node LTS slim base, non-root user, only `.output` in the final image), using Nitro's `node-server` preset. Alternatives (Vercel, Netlify, Cloudflare) are valid via other Nitro presets, but Postgres driver and connection pooling must be re-evaluated per platform (serverless needs a pooler or HTTP driver).
- Environments: local, preview (per PR, optional), staging, production, each with its own database and secrets.
- Backups: automated Postgres backups with a tested restore procedure; point-in-time recovery for production.
- Releases tagged by version; changelog generated from Conventional Commits.

## Consequences

- Positive: repeatable, safe releases.
- Negative: more pipeline to maintain; serverless hosting would change connection handling.
