# Proposal

## Why

The shop has no reproducible way to run or deploy with Docker, and no project-local command runner for day-to-day ops. Constitution hosting already targets self-hosted Docker on a VPS; deploy must create the database if missing, migrate, seed, and verify connectivity/seed state before the app serves traffic.

## What Changes

- Add Docker and Docker Compose so the Nuxt app and PostgreSQL run as composed services.
- Add a [Just](https://just.systems/) `justfile` with project recipes for local run, build, deploy, logs, stop, db ensure/seed/check.
- Add scripts that: create the PostgreSQL database when it does not exist; apply schema/migrations; seed required baseline data (permissions, super role, default admin, bottle sizes as needed); verify the database is reachable and seed markers are present on every deploy.
- Expand `.env` / `.env.example` with Compose-oriented database and app variables (Postgres user/password/db/host/port, session, admin, SMS, payment).
- Document the deploy gate: deploy MUST fail if connect or seed verification fails.

## Capabilities

### New Capabilities

- `deployment`: Docker image, Compose stack, Just recipes, and the ordered deploy lifecycle (up → ensure DB → migrate → seed → verify → serve).
- `database-ops`: Create-database-if-missing, connectivity check, seed contents, and post-deploy seed verification rules.

### Modified Capabilities

- (none — hosting choice already locked in the constitution Technology Stack; this change adds the operational specs that were missing)

## Impact

- New files on apply: `Dockerfile`, `docker-compose.yml`, `justfile`, `scripts/` (ensure-db, migrate, seed, verify), updated `.env` / `.env.example`, possibly `.dockerignore`.
- Runtime: PostgreSQL container + app container; local `just` CLI required for recipe UX (installable via OS package or cargo).
- Prisma: deploy scripts must work with the project's Prisma toolchain to apply `prisma/schema.prisma` / migrations and run seed against `DATABASE_URL`.
- Does not change shopper-facing product behavior; ops/deploy only.
