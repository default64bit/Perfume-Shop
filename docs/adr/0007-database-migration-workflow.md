# ADR-0007: Database migration workflow

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

`drizzle-kit push` is fast but applies changes without a reviewable history. Production needs auditable, repeatable migrations.

## Decision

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
