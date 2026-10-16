# Specification Handoff — Perfume Shop v1

## Purpose

This repository is being prepared for spec-driven implementation using Matt Pocock-style discovery → specification → tickets → implementation/review. `.specs/` is canonical for product behavior. `docs/adr/` owns architecture decisions; `CONTEXT.md` is the domain glossary; `AGENTS.md` contains repository/agent rules; `.specs/decision-log.md` tracks confirmed decisions and prerequisites/deferred external choices.

## Confirmed technical foundation

- Nuxt 4 + TypeScript + PostgreSQL + Drizzle.
- Node.js 24 LTS, pnpm 12.14.0 pinned in `package.json`, `justfile` as the command orchestration interface.
- Docker Compose on a Linux VPS, with Nuxt web, separate notification worker, PostgreSQL, RustFS and one-shot ops jobs. Self-hosted GlitchTip is included in Compose. Caddy exposes shop, media, and errors domains with free Let’s Encrypt certificates and automatic renewal; persist Caddy certificate state.
- Persian default locale at unprefixed routes, English under `/en/`; Persian Jalali UI dates and English Gregorian UI dates; UTC persisted timestamps; `Asia/Tehran` for business deadlines.
- Figma-driven storefront token system isolated from the default shadcn-vue admin surface; both visual surfaces support light/dark mode; no component showcase in v1.
- Provider-agnostic payment and SMS interfaces. Zarinpal is the only v1 payment gateway. The SMS vendor is intentionally deferred until the owner chooses one; production cannot launch until one is configured.

## Important operational contracts

- Use `just db-prepare` for local idempotent database setup: ensure database exists → apply committed pending migrations → run due versioned/idempotent seeds → prepare/typecheck generated Nuxt types.
- `just db-generate <name>` creates a migration for review; it does not apply it. Production never uses `drizzle-kit push` or auto-generates schema changes.
- FAQ entries can all be deleted; if the list is empty, omit the entire public FAQ section. Later seed/deploy runs must not restore deleted FAQ rows.
- RustFS private staging bucket and public published-media bucket are separate. App credentials are least-privilege and distinct from RustFS root credentials.
- Notification delivery uses transactional PostgreSQL outbox plus a separate Compose worker. SMS/Telegram have bounded transport retry behavior; Zarinpal verification does not retry.

## Handoff limitation

The ZIP this handoff is based on includes canonical specs and selected configuration/tooling files, not the complete application source tree, a `pnpm-lock.yaml`, all Nuxt source files, Figma API data, or a running Docker environment. The config additions describe the approved architecture, but full install/build/test/Compose/migration validation must be run from the complete repository once all source files are present.

## Ready vs. remaining

Most major product and architecture policies are decided, but the final completeness audit has identified eight remaining policy decisions listed in `.specs/decision-log.md`: tax/invoice presentation, customer account deletion, gift-message behavior, payment-provider processing fees, privacy/cookie notice, transactional-SMS language/opt-out, notification outbox retention, and audit-log retention. You may generate discovery and independent readiness tickets now; do not mark tickets touching those areas implementation-ready until the owner answers them. Automatic sale/compare-at pricing is out of v1 scope under the approved no-automatic-promotions rule. Keep dependencies explicit: review the domain model/state machines before dependent schema/financial implementation; inspect live Figma before design-system implementation; verify the full source tree, pnpm lockfile and commands before treating CI as green; validate Compose/RustFS/Caddy on a real Linux VPS before production. GlitchTip and Caddy are selected. SMS vendor selection remains intentionally deferred and is a production-release gate; external backup destination selection/configuration is intentionally deferred and is not a blocker for CI, application operation, or deployment.


## Round 7 decisions and tooling setup

- Node.js 24 LTS and pnpm 12.14.0 are the toolchain standard. `justfile` is the canonical developer/pre-deploy command surface.
- Added package scripts/dependencies for Vue Query, Nuxt Auth Utils, Nuxt Image, Nuxt Security, Nuxt ESLint, Vitest/Nuxt Test Utils, Playwright, and accessibility tests. Vitest is pinned to major 4 for Nuxt Test Utils v4 compatibility.
- Added Dockerfile and Docker Compose for Nuxt/Nitro, separate notification worker, PostgreSQL, RustFS, and one-shot migration/seed/storage-init services. Linux VPS is the v1 deploy target.
- Added explicit database ensure, Drizzle migration/typecheck, versioned seed, bucket initialization, and deployment smoke-check commands. `db:push` is exposed only through an explicitly local-only Just command.
- Added canonical data-model and order/payment state-machine documents; final review of the full project schema and state transitions remains required before dependent tickets.
- Updated FAQ policy: admins can delete every FAQ; empty list hides the public section. The initial FAQ list starts empty. Database seed scripts never create FAQ entries; admins add them through the content UI. If all are deleted, the homepage omits the FAQ section.
- GlitchTip has been selected and the initial Compose stack includes it. The SMS vendor is intentionally deferred by the owner; the provider abstraction is in scope, but production go-live requires a real configured SMS provider.
- The provided handoff doesn't include application source, `pnpm-lock.yaml`, or Figma export data, and this environment cannot reach the package registry or run Docker/Just. Dependency resolution, lockfile generation, Nuxt build, tests, and Compose runtime validation remain unverified and must be run in the full repository.


## Round 8 — monitoring, HTTPS, optional backups, ADR approval (2026-10-16)

- Approved GlitchTip as self-hosted exception monitoring in Compose, using the `@sentry/nuxt` SDK, scrubbed client/server events, structured JSON logs, health endpoints and bounded Docker log rotation. GlitchTip outages and absent DSNs must not block application behavior or CI. No Prometheus/Grafana stack is required in v1.
- Approved Caddy as the sole public ingress with Let’s Encrypt free TLS certificates and Caddy-managed automatic renewal. Shop, media and errors domains are deployment configuration; certificate files/account state persist on named volumes. Only Caddy exposes public HTTP/HTTPS ports.
- Approved pgBackRest/S3-compatible external backup direction, but destination endpoint/provider/credentials can be added later. Missing destination is a visible warning, not a blocker for local startup, CI, Compose, app readiness or deploy. No backup RPO/RTO is claimed active before configuration and restore verification.
- Confirmed the initial FAQ list starts empty. FAQ content is never seeded; admin-created content can be deleted without a later deployment recreating it.
- ADRs 0001–0005, 0008–0009 are accepted as architectural guidance after reconciliation of ADR-0003 with ADR-0012 component directories. ADR-0015 is accepted with GlitchTip selected. ADR-0020 is updated for Caddy, GlitchTip and non-blocking backups.
- Added Caddyfile, GlitchTip Compose service, idempotent GlitchTip database/role provisioning, `@sentry/nuxt` dependency, backup-status advisory command, optional backup settings and deployment documentation.
- Validation limitation: this bundle still excludes the full app source tree and `pnpm-lock.yaml`; package-registry access and Docker/Just CLIs are unavailable here. No lockfile, install/build/test/Compose runtime success is claimed.


## Current implementation-readiness status (Round 8)

- FAQ entries are never seeded, even on first installation. The list starts empty, admins may delete all entries, and an empty list removes the FAQ section from the storefront.
- Accepted ADR index includes all ADRs 0001–0022; ADR-0015 selects self-hosted GlitchTip and ADR-0020 selects Caddy with Let's Encrypt.
- GlitchTip is Option A: exception monitoring + scrubbed client/server SDK events + structured JSON logs and health checks. No Prometheus/Grafana stack is in v1. Monitoring is optional to application readiness and CI.
- External backup endpoint/bucket/provider credentials remain unconfigured by design. Backup-status warnings are non-blocking; don't claim off-host backup/RPO/RTO until operational backup and restore validation succeeds.
- Ticket generation can start with readiness/discovery tickets and independent features. Full install/build/test/Compose runtime results remain unverified in this reduced handoff because application source, `pnpm-lock.yaml`, package registry access and Docker/Just runtime are unavailable here.

- Round 8 follow-up: GlitchTip initialization and startup are best effort only; the core app, CI, migration/deploy workflow, and Caddy must not depend on monitoring availability or monitoring-only secrets. `just db-prepare` does not initialize monitoring.


## Round 8 final-completeness audit

The initial audit note below was superseded by the Round 8 follow-up and the current list in `.specs/decision-log.md`. The current unresolved policy questions are tax/invoice presentation, customer account deletion, gift-message behavior, payment-provider fee handling, privacy/cookie notice, customer SMS language/opt-out, notification outbox retention, and audit-log retention. Automatic sale/compare-at pricing was ruled out by the approved no-automatic-promotions rule. FAQ is empty initially and is never seeded; GlitchTip is best-effort/self-hosted; Caddy/Let’s Encrypt is the selected public TLS path; off-host backups remain optional/non-blocking.


## Round 8 follow-up — accepted operations and ADRs

- Initial FAQ list is empty and FAQ records are never seeded; admins may remove all FAQs without later deployment recreating them.
- Accepted self-hosted monitoring Option A: GlitchTip plus the Sentry Nuxt SDK, structured redacted logs, and health checks; no Prometheus/Grafana. Monitoring is best-effort and cannot block core operation or CI.
- Accepted Caddy as the only public ingress, with free Let's Encrypt certificates and automatic renewal; persist `/data` and `/config`, configure real DNS and ports before production.
- Accepted pgBackRest/PITR and separate RustFS object backup direction. The external S3-compatible destination is deliberately deferred; absent configuration is a visible warning and must not fail CI, app startup, readiness, or deployment. Backup RPO/RTO are not claimed active until configured and restore-tested.
- Accepted the previously reviewed architecture ADRs 0001–0005 and 0008–0009; ADR index and component directory decisions are reconciled.
- The final completeness pass has added eight explicit questions to `.specs/decision-log.md`: tax/invoice presentation, customer account deletion, gift message, payment-provider fee handling, privacy/cookie notice, order-SMS language/opt-out, notification outbox retention, and audit-log retention. Product/architecture tickets touching these behaviors are not implementation-ready until answered. The v1 has one current bottle-size price and discount codes only; scheduled/automatic sale pricing is out of scope based on the already-approved no-automatic-promotions rule.


## Round 8 owner-confirmed operational decisions

- FAQ data starts empty; FAQs are not seeded, and admins may delete every FAQ without re-seeding.
- GlitchTip Option A is selected for self-hosted exception monitoring; monitoring initialization and delivery are best-effort and cannot block core service/CI/readiness.
- Caddy is the selected only public ingress, with free Let’s Encrypt certificates and automatic renewal. Caddy `/data` and `/config` must be persistent.
- Off-host backup destination remains unconfigured by design and must not block CI, local runtime, app readiness, or deploy. Print a warning; do not claim backup RPO/RTO is active before configured backup jobs and a restore drill pass.
- ADRs 0001–0005 and 0008–0009 have been accepted and reconciled with the accepted component design. All ADRs 0001–0022 are currently Accepted; new architecture changes require a superseding ADR rather than mutating accepted decisions.
- Use Node 24 LTS and pnpm 12.14.0; `justfile` is the supported developer/deployment command interface. The generated `pnpm-lock.yaml` and actual full-repository package/install/build/test/Compose validation remain outstanding because this handoff lacks app sources and the package registry/runtime tools.
