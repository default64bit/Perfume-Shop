# Design

## Context

The Nuxt app already declares PostgreSQL via Prisma (`prisma/schema.prisma`) and constitution hosting is “Self-hosted Docker container(s) on a VPS”. There is no Dockerfile, Compose file, Justfile, or deploy seed/verify pipeline yet. Prisma CLI in this repo is currently a Prisma 8 RC with a non-classic command surface; apply tasks must pick a workable migrate/generate path (pin a Prisma ORM CLI that supports `migrate deploy` / client generate, or use an explicit SQL apply + `pg` seed). See `proposal.md` for motivation.

## Goals / Non-Goals

**Goals:**

- Compose stack: `db` (Postgres) + `app` (Nuxt).
- Just recipes for day-to-day run/deploy/db ops.
- Scripts: ensure DB exists, migrate, seed (idempotent), verify — wired into deploy.
- `.env` / `.env.example` complete for Compose.

**Non-Goals:**

- Kubernetes / managed cloud PaaS.
- Multi-region HA Postgres.
- Replacing Prisma with another ORM.
- CI publishing images to a registry (optional later).

## Decisions

### 1. Just as the operator UX

**Choice:** Root `justfile` wrapping `docker compose` and `scripts/*.sh` (and npm where useful).

**Alternatives:** Make-only (rejected — user asked for just.systems); raw Compose docs only (rejected — friction).

### 2. Compose topology

**Choice:**

| Service | Image / build | Role |
| --- | --- | --- |
| `db` | `postgres:16-alpine` | Persistent volume, healthcheck |
| `app` | multi-stage Dockerfile (Node build → Nuxt `.output`) | Depends on healthy `db`; entrypoint runs ensure→migrate→seed→verify→node |

App connects with `DATABASE_URL=postgresql://$POSTGRES_USER:$POSTGRES_PASSWORD@db:5432/$POSTGRES_DB`.

**Alternatives:** Host-network Postgres (rejected — less portable); app-only image with external DB only (still support via env host override, but default Compose includes `db`).

### 3. Ensure-database script

**Choice:** `scripts/db-ensure.sh` using `psql` against `postgres` maintenance DB (`POSTGRES_DB` default server db) with `SELECT 1 FROM pg_database WHERE datname = ...` then `CREATE DATABASE` when missing. Runs from app entrypoint and via `just db-ensure` (exec into `db` or use a one-shot container with the same network).

### 4. Migrate + Prisma tooling

**Choice on apply:** Prefer installing/using a Prisma CLI that can `prisma generate` + `prisma migrate deploy` against `prisma/migrations`. If Prisma 8 RC in package.json cannot, pin `prisma` / `@prisma/client` to a stable 6.x for ops or add `prisma.config` + documented `prisma db` workflow — recorded in tasks as an explicit spike with fallback to `prisma db push` for first bring-up only if migrate deploy is blocked (must not stay as the long-term path without noting in tasks).

### 5. Seed + verify

**Choice:** `scripts/db-seed.mjs` (or `.ts` via `tsx`) using Prisma Client / `pg`: upsert permissions, super role, default admin (`ADMIN_PHONE`), bottle sizes 10–100. `scripts/db-verify.mjs` asserts the same markers and connection. Both exit non-zero on failure. Entrypoint: `scripts/docker-entrypoint.sh`.

### 6. Env layout

**Choice:** `.env` used by Compose variable substitution and app. Keys:

- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` (host map)
- `DATABASE_URL` (for local non-Docker) and Compose overrides URL to `@db:5432` inside the network
- `NUXT_SESSION_PASSWORD`, `ADMIN_PHONE`, `ADMIN_NAME`, `SMS_PROVIDER`, `ZARINPAL_MERCHANT_ID`
- `APP_PORT` (host port, default 3000)

### 7. Constitution Check

| Principle | Status |
| --- | --- |
| I Minimal First | OK — one Postgres, one app, no extra brokers |
| VII Secrets | OK — secrets via env, not image layers |
| Stack / Hosting | OK — Docker Compose matches locked hosting |

## Risks / Trade-offs

- [Prisma 8 CLI incompatibility] → Mitigation: task to validate migrate/generate in Docker build; fallback pin documented in tasks.
- [Seed duplicates] → Mitigation: idempotent upserts keyed by phone / millilitres / permission key.
- [Just not installed] → Mitigation: README/justfile header shows install link; Compose commands still work raw.

## Migration Plan

1. Land files behind OpenSpec apply.
2. Operator: copy `.env.example` → `.env`, `just deploy` (or `docker compose up --build -d`).
3. Rollback: `just down` / `docker compose down` (volume retain unless `-v`).

## Open Questions

None blocking. Image registry push can wait until a hosting target is named.
