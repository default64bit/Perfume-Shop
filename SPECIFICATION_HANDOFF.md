# Specification Handoff — Perfume Shop v1

## Purpose

This repository is being prepared for spec-driven implementation using Matt Pocock-style discovery → specification → tickets → implementation/review. `.specs/` is canonical for product behavior. `docs/adr/` owns architecture decisions; `CONTEXT.md` is the domain glossary; `AGENTS.md` contains repository/agent rules; `.specs/decision-log.md` tracks confirmed decisions and prerequisites/deferred external choices.

## Confirmed technical foundation

- Nuxt 4 + TypeScript + PostgreSQL + Drizzle.
- Node.js 24 LTS, pnpm 12.14.0 pinned in `package.json`, `justfile` as the command orchestration interface.
- Docker Compose on a Linux VPS, with Nuxt web, separate notification worker, PostgreSQL, RustFS and one-shot ops jobs. Self-hosted monitoring is required, but the specific monitoring stack awaits owner approval.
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

Product behavior is broadly decided across catalog, cart, orders, wallet, discounts, payments, auth, admin, content, notifications, and design system. Before generating implementation tickets, finish the explicit prerequisites in `.specs/decision-log.md`: reviewed domain model/state machine, full source + lockfile install/checks, real Figma inventory, Compose and RustFS validation, worker implementation contract, self-hosted monitoring selection, and the eventual SMS provider selection as a production-release gate.

## Round 7 decisions and tooling setup

- Node.js 24 LTS and pnpm 12.14.0 are the toolchain standard. `justfile` is the canonical developer/pre-deploy command surface.
- Added package scripts/dependencies for Vue Query, Nuxt Auth Utils, Nuxt Image, Nuxt Security, Nuxt ESLint, Vitest/Nuxt Test Utils, Playwright, and accessibility tests. Vitest is pinned to major 4 for Nuxt Test Utils v4 compatibility.
- Added Dockerfile and Docker Compose for Nuxt/Nitro, separate notification worker, PostgreSQL, RustFS, and one-shot migration/seed/storage-init services. Linux VPS is the v1 deploy target.
- Added explicit database ensure, Drizzle migration/typecheck, versioned seed, bucket initialization, and deployment smoke-check commands. `db:push` is exposed only through an explicitly local-only Just command.
- Added canonical data-model and order/payment state-machine documents; final review of the full project schema and state transitions remains required before dependent tickets.
- Updated FAQ policy: admins can delete every FAQ; empty list hides the public section. The owner still needs to decide whether first install seeds the four suggested starter FAQ entries or starts empty. In all cases admins can delete all entries and later seed/deploy runs must not restore them.
- Self-hosted monitoring is required, but the product stack remains pending owner approval. The SMS vendor is intentionally deferred by the owner; the provider abstraction is in scope, but production go-live requires a real configured SMS provider.
- The provided handoff doesn't include application source, `pnpm-lock.yaml`, or Figma export data, and this environment cannot reach the package registry or run Docker/Just. Dependency resolution, lockfile generation, Nuxt build, tests, and Compose runtime validation remain unverified and must be run in the full repository.
