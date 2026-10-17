# ADR-0020: CI/CD and deployment

- **Status:** Accepted
- **Date:** 2026-10-15
- **Amended:** 2026-10-17 (production images are built in CI and pulled from GHCR; automatic revert; Docker-based development)

## Decision

- V1 is deployed to a Linux VPS using Docker Compose. The Compose stack contains Nuxt web, a separate notification-outbox worker, PostgreSQL, RustFS, a one-shot migration/seed/storage/monitoring-database-init tooling profile, GlitchTip, and Caddy as the public reverse proxy. Caddy terminates HTTPS for shop, media, and monitoring hostnames.
- PostgreSQL and RustFS are services in Compose with named persistent volumes and health/readiness checks. Database ports, RustFS S3, and the RustFS console are not exposed publicly; any required host bindings are loopback-only. Caddy alone exposes public ports 80/443 (and UDP 443 if enabled). Public DNS must direct the configured hostnames to the VPS. Caddy uses the Let’s Encrypt ACME production directory and persists certificate/account data so automatic renewal survives container recreation.
- Web runtime uses the Nitro `node-server` build output in a minimal non-root Node 24 image. Build/tooling target includes dev dependencies needed for reviewed migrations, seeding, and the notification worker; the web runtime image only contains the compiled `.output` artifacts and required runtime.
- App startup never applies application schema migrations. Production images are **never built on the VPS**: CI builds the `runtime` and `tools` images once per commit and pushes them to GitHub Container Registry tagged with the full commit SHA (`vX.Y.Z` tags alias the same digest). The operator runs `just deploy <sha>` on the VPS, which: validates guards (production, `DEPLOY_APPROVED=YES`, real domains/URLs, full 40-character SHA) → takes a host lock → prints the non-blocking backup-destination warning → pulls and verifies the SHA-tagged images → runs one-shot migration, versioned seed and storage initialization jobs (any failure aborts with the old release still serving; the database is never rolled back) → switches web, worker and Caddy to the new tag and waits for container health → attempts best-effort GlitchTip initialization/start → runs the smoke verification (liveness, readiness, public storefront) → records the release in a host-local state file. If anything fails after the switch, web and worker are automatically reverted to the previously recorded release and re-verified; the command still exits non-zero and says whether the revert succeeded. GlitchTip availability, DSNs, and monitoring database initialization MUST NOT block core app startup, CI, or deployment. An absent external backup destination MUST NOT block CI, application startup, or deployment; it MUST be surfaced as an operational warning and the deployment MUST NOT claim off-host backup protection is active.
- `just rollback <sha>` switches web and worker to any earlier release without running migrations or seeds; `just release-status` and `just prune-images` (which always keeps the current and previous releases) complete the operator surface. Schema changes use expand/contract so reverting application images never needs a destructive schema rollback.
- Compose is split into a shared base plus a **dev** overlay (every Node service runs from a `dev` image with the repository bind-mounted and `node_modules` in a named volume, Nuxt HMR) and a **prod** overlay (registry images only, no `build:` sections, Caddy). `just compose-check` validates both resolved configurations. Development runs fully in Docker.
- `justfile` commands are the supported human-facing orchestration API; CI calls the same recipes.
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

- Build once in CI, deploy the same artifact: v1 has a single production environment on one VPS. A separate staging environment is not built in v1, but the overlay structure does not prevent adding one later; promotion would remain a manual `just deploy <sha>` of an already-built SHA.
- Release steps in order: run migrations (ADR-0007) → switch to the new version → health/readiness check → automatic revert of web and worker on failure (see Decision). Deployment is manual and deliberately not triggered by CI in v1.
- Containerize with a multi-stage Dockerfile (Node LTS slim base, non-root user, only `.output` in the final image), using Nitro's `node-server` preset. Alternatives (Vercel, Netlify, Cloudflare) are valid via other Nitro presets, but Postgres driver and connection pooling must be re-evaluated per platform (serverless needs a pooler or HTTP driver).
- Environments: local, preview (per PR, optional), staging, production, each with its own database and secrets.
- Backups: approved future target is pgBackRest to a configurable off-host S3-compatible destination with PostgreSQL point-in-time recovery. Destination config is optional during initial development and deployment. Missing destination values are a non-failing degraded-resilience status; once configured, backup scheduling, retention and restore drills are enabled and validated. Never claim the agreed RPO/RTO are met until the destination and restore path have been tested.
- Releases tagged by version; changelog generated from Conventional Commits.

## Consequences

- Positive: repeatable, safe releases.
- Negative: more pipeline to maintain; serverless hosting would change connection handling.
