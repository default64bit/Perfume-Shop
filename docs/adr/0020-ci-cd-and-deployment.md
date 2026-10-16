# ADR-0020: CI/CD and deployment

- **Status:** Accepted
- **Date:** 2026-10-15

## Decision

- V1 is deployed to a Linux VPS using Docker Compose. The Compose stack contains Nuxt web, a separate notification-outbox worker, PostgreSQL, RustFS, a one-shot migration/seed tooling profile, and the approved self-hosted monitoring stack once that specific product is selected.
- PostgreSQL and RustFS are services in Compose with named persistent volumes and health/readiness checks. Database ports, RustFS S3, and the RustFS console are not exposed publicly; any required host bindings are loopback-only and placed behind an authenticated/HTTPS reverse proxy when external access is needed.
- Web runtime uses the Nitro `node-server` build output in a minimal non-root Node 24 image. Build/tooling target includes dev dependencies needed for reviewed migrations, seeding, and the notification worker; the web runtime image only contains the compiled `.output` artifacts and required runtime.
- App startup never applies schema migrations. Deployment order is: pre-deploy checks → verify backups → run the one-shot migration service → start/update web and worker containers → readiness checks → verify critical flows.
- `justfile` commands are the supported human-facing orchestration API; CI calls the same underlying package scripts and checks.
- Compose images are pinned to supported major/minor versions and updated deliberately; do not use floating `latest` tags for production. PostgreSQL and RustFS persistent data must survive application/container recreation.
- The SMS adapter/provider choice is not selected yet. The production release is blocked until a real provider configuration is chosen and tested; local/test builds use a mock/disabled adapter only.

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
