# ADR-0020: CI/CD and deployment

- **Status:** Accepted
- **Date:** 2026-10-15
- **Amended:** 2026-10-17 (production images are built in CI and pulled from GHCR; automatic revert; Docker-based development); 2026-11-03 (automatic pull-based deployment, GHCR-only registry topology, Caddy DNS-01 behind an optional ArvanCloud CDN, Kavenegar SMS; wayfinder map #381)

## Decision

- V1 is deployed to a Linux VPS using Docker Compose. The Compose stack contains Nuxt web, a separate notification-outbox worker, PostgreSQL, RustFS, a one-shot migration/seed/storage/monitoring-database-init tooling profile, GlitchTip, and Caddy as the public reverse proxy. Caddy terminates HTTPS for shop, media, and monitoring hostnames.
- PostgreSQL and RustFS are services in Compose with named persistent volumes and health/readiness checks. Database ports, RustFS S3, and the RustFS console are not exposed publicly; any required host bindings are loopback-only. Caddy alone exposes public ports 80/443 (and UDP 443 if enabled). Public DNS (ArvanCloud) must direct the configured hostnames to the VPS; each hostname must work with the Arvan CDN proxy on or off. Caddy obtains certificates with the DNS-01 challenge through Arvan's DNS API (a CI-built Caddy image: xcaddy, Caddy 2.10.2, `libdns/arvancloud` pinned by upstream commit and `caddy-dns/arvancloud` carried in `ops/caddy/arvancloud/` with the fix that keeps an invalid API key out of error messages), from Let's Encrypt with ZeroSSL ACME as fallback, renews at Caddy's default window (one third of the lifetime remaining; the Caddyfile has no `renewal_window_ratio` option in Caddy 2.10.2, and ARI never postpones it), and persists certificate/account data so renewal survives container recreation. Caddy trusts only Arvan's committed edge ranges for the client IP and overwrites `X-Forwarded-For` for the app.
- Web runtime uses the Nitro `node-server` build output in a minimal non-root Node 24 image. Build/tooling target includes dev dependencies needed for reviewed migrations, seeding, and the notification worker; the web runtime image only contains the compiled `.output` artifacts and required runtime.
- App startup never applies application schema migrations. Production images are **never built on the VPS**: CI builds the `runtime`, `tools` and `caddy` images once per commit and pushes them to GitHub Container Registry tagged with the full commit SHA (`vX.Y.Z` tags alias the same digest); base images are copied into the same GHCR namespace and pinned by digest, so production pulls from one registry with one read-only credential. `just deploy <sha>` on the VPS (run by the automatic deployment below, or by hand): validates guards (production, `DEPLOY_APPROVED=YES`, real domains/URLs, full 40-character SHA) → takes a host lock → prints the non-blocking backup-destination warning → pulls and verifies the SHA-tagged images → runs one-shot migration, versioned seed and storage initialization jobs (any failure aborts with the old release still serving; the database is never rolled back) → switches web, worker and Caddy to the new tag and waits for container health → attempts best-effort GlitchTip initialization/start → runs the smoke verification (liveness, readiness, public storefront) → records the release in a host-local state file. If anything fails after the switch, web and worker are automatically reverted to the previously recorded release and re-verified; the command still exits non-zero and says whether the revert succeeded. GlitchTip availability, DSNs, and monitoring database initialization MUST NOT block core app startup, CI, or deployment. An absent external backup destination MUST NOT block CI, application startup, or deployment; it MUST be surfaced as an operational warning and the deployment MUST NOT claim off-host backup protection is active.
- `just rollback <sha>` switches web and worker to any earlier release without running migrations or seeds; `just release-status` and `just prune-images` (which always keeps the current and previous releases) complete the operator surface. Schema changes use expand/contract so reverting application images never needs a destructive schema rollback.
- Compose is split into a shared base plus a **dev** overlay (every Node service runs from a `dev` image with the repository bind-mounted and `node_modules` in a named volume, Nuxt HMR) and a **prod** overlay (registry images only, no `build:` sections, Caddy). `just compose-check` validates both resolved configurations. Development runs fully in Docker.
- `justfile` commands are the supported human-facing orchestration API; CI calls the same recipes.
- Compose images are pinned to supported major/minor versions and updated deliberately; do not use floating `latest` tags for production. PostgreSQL and RustFS persistent data must survive application/container recreation.
- The production SMS provider is Kavenegar (template API); production stays fail-closed until its adapter is built and a VPS smoke test passes. Local/test builds use the mock/disabled adapter only.

CI (GitHub Actions) on every PR, with cached pnpm store:

1. Install (`--frozen-lockfile`)
2. Lint and `nuxt typecheck`
3. Unit and component tests
4. Integration tests against a Postgres service container, including migrating from scratch
5. Build (`nuxt build`)
6. E2E (Playwright) against the built app on PRs touching UI or API; dependency audit; secret scanning

CD:

- Build once in CI, deploy the same artifact: v1 has a single production environment on one VPS. A separate staging environment is not built in v1, but the overlay structure does not prevent adding one later.
- Release steps in order: run migrations (ADR-0007) → switch to the new version → health/readiness check → automatic revert of web and worker on failure (see Decision).
- **Deployment is automatic and pull-based (amended 2026-11-03).** Merging into `master` is the release. After CI and the image pushes succeed, the release workflow creates a `queued` GitHub Deployment for the SHA. A systemd timer on the VPS discovers the newest queued Deployment, extracts that release's deploy files from its tools image into a per-release directory, runs `just deploy <sha>` with the Deployment as its approval, and reports the outcome as Deployment statuses with a repository-scoped token. GitHub never holds a credential to the VPS. Failures from the migration step onward are never retried automatically; network and registry failures only delay. Details: `.specs/deployment/spec.md`. Reason for pull over push: the VPS sits in Iran behind unpredictable international filtering, and keeping production credentials only on the VPS removes CI as an attack path.
- Containerize with a multi-stage Dockerfile (Node LTS slim base, non-root user, only `.output` in the final image), using Nitro's `node-server` preset. Alternatives (Vercel, Netlify, Cloudflare) are valid via other Nitro presets, but Postgres driver and connection pooling must be re-evaluated per platform (serverless needs a pooler or HTTP driver).
- Environments: local, preview (per PR, optional), staging, production, each with its own database and secrets.
- Backups: approved future target is pgBackRest to a configurable off-host S3-compatible destination with PostgreSQL point-in-time recovery. Destination config is optional during initial development and deployment. Missing destination values are a non-failing degraded-resilience status; once configured, backup scheduling, retention and restore drills are enabled and validated. Never claim the agreed RPO/RTO are met until the destination and restore path have been tested.
- Releases tagged by version; changelog generated from Conventional Commits.

## Consequences

- Positive: repeatable, safe releases.
- Negative: more pipeline to maintain; serverless hosting would change connection handling; a custom Caddy build and a young third-party DNS module to keep pinned and reviewed; a polling delay of up to two minutes before a release starts.
