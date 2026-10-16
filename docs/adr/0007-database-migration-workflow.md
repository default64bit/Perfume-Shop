# ADR-0007: Database migration workflow

- **Status:** Accepted
- **Date:** 2026-10-15

## Context

`drizzle-kit push` is fast but applies changes without a reviewable history. Production needs auditable, repeatable migrations.

## Decision

- `just` is the supported command entry point for repeated developer, database, pre-deploy, and release operations. Package scripts remain the underlying portable operations; `justfile` sequences them and performs readiness checks.
- `just db-prepare` is idempotent: ensure the target database exists, apply only committed pending migrations, run versioned/idempotent seeds that have not yet run, then prepare Nuxt types and typecheck.
- Seed runs are versioned and recorded. A completed seed version is not reapplied merely because an admin later deletes or edits admin-managed content. FAQ rows are never seeded: the initial list is empty and content is created only through the admin UI.
- Drizzle infers schema TypeScript types directly from source schema modules; there is no generated Prisma-style database client. `db:types` means Nuxt type preparation plus typechecking of inferred Drizzle types.
- The workflow MUST NOT silently generate a migration and immediately apply it. Schema changes first create a reviewable migration using `just db-generate <name>`, then a reviewer inspects and commits it. `just db-migrate` applies committed pending migrations only.
- `drizzle-kit push` is limited to disposable local prototyping and MUST NOT be used by pre-deploy/production commands.

- Local throwaway prototyping: `db:push` is allowed on a local database only.
- Anything that merges: `db:generate` creates a SQL migration, committed to `server/database/migrations/`, reviewed in the PR like code. Never edit a migration that has run in a shared environment.
- Apply with `db:migrate` as an explicit release step in CI/CD, before the new app version starts receiving traffic. The app does not auto-migrate on boot.
- Destructive changes use expand/contract: add new column, backfill, switch code, drop old column in a later release.
- Migration PRs must be backward compatible with the previous app version (zero-downtime rollouts).
- Seed data for development lives in `server/database/seed.ts`, never in migrations (except required reference data).
- CI runs migrations against a fresh Postgres to prove they apply cleanly.

## Consequences

- Positive: auditable history, safe deploys, rollback paths.
- Negative: slower than `push`; developers must resolve migration conflicts on merge.
