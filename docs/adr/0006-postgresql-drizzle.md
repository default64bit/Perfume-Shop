# ADR-0006: PostgreSQL with Drizzle ORM

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

The app needs a relational, transactional store and a type-safe data access layer that works well with Nitro and is close to SQL.

## Decision

- Database: PostgreSQL (current supported major version; same major locally, in CI, and in production).
- Access: Drizzle ORM with the `node-postgres` (`pg`) driver and a connection pool created once per process.
- Schema lives in `server/database/schema/`, one file per feature, re-exported from `schema/index.ts`.
- Conventions: `snake_case` in the database, `camelCase` in code (use Drizzle's casing option); `uuid` or identity primary keys chosen per table and documented; `created_at` / `updated_at` as `timestamptz`; money as integer minor units; foreign keys and indexes declared explicitly.
- Version policy: Drizzle's v1 line introduces Relational Queries v2 (`defineRelations`) and a new migrations folder format. Before starting, check whether v1 is GA. Greenfield projects should start on v1 once it is stable, otherwise pin the latest 0.x and plan the upgrade. Pin `drizzle-orm` and `drizzle-kit` to compatible versions together.
- No raw SQL in services. Raw SQL is allowed in repositories with a comment when Drizzle cannot express it.

## Alternatives considered

- Prisma: strong DX but heavier engine/generation step and less SQL-transparent.
- Kysely / raw SQL: more manual typing and schema management.

## Consequences

- Positive: SQL-like queries, inferred types, lightweight runtime.
- Negative: ORM still moving toward 1.0; migrations tooling needs discipline (ADR-0007).
