# Tasks

## 1. Environment and ignore files

- [x] 1.1 Expand `.env.example` with `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`, `DATABASE_URL`, `APP_PORT`, `NUXT_SESSION_PASSWORD`, `ADMIN_PHONE`, `ADMIN_NAME`, `SMS_PROVIDER`, `ZARINPAL_MERCHANT_ID` — verify every Compose/app required key is documented
- [x] 1.2 Update local `.env` with the same keys and safe local defaults (matching Compose service hostname notes) — verify `DATABASE_URL` points at local Postgres credentials consistently
- [x] 1.3 Add `.dockerignore` excluding `node_modules`, `.nuxt`, `.output`, `.git`, and local env secrets where appropriate — verify build context no longer copies `node_modules`

## 2. Database scripts

- [x] 2.1 Add `scripts/db-ensure.sh` that creates `POSTGRES_DB` when missing via `psql` and exits 0 if it already exists — verify against a throwaway Postgres (create once, second run no-op)
- [x] 2.2 Add migrate step script (`scripts/db-migrate.sh`) that runs Prisma migrate deploy (or documented fallback) against `DATABASE_URL` — verify schema matches `prisma/schema.prisma` after run
- [x] 2.3 Add `scripts/db-seed.mjs` (or ts) that idempotently seeds permissions, super role, default admin from `ADMIN_PHONE`/`ADMIN_NAME`, and bottle sizes 10/20/30/50/100 — verify re-run does not duplicate admin
- [x] 2.4 Add `scripts/db-verify.mjs` that checks connection, default admin, super role, permissions, and five bottle sizes — verify non-zero exit when admin missing
- [x] 2.5 Add `scripts/docker-entrypoint.sh` that runs ensure → migrate → seed → verify → exec app start, failing fast on any step — verify container exits non-zero if verify fails

## 3. Docker and Compose

- [x] 3.1 Add multi-stage `Dockerfile` building the Nuxt app and running via entrypoint — verify `docker build` succeeds
- [x] 3.2 Add `docker-compose.yml` with `db` (Postgres 16, volume, healthcheck) and `app` (build, depends_on healthy db, env_file, ports) — verify `docker compose config` validates
- [x] 3.3 Wire app service `DATABASE_URL` to the Compose `db` hostname and document host-side URL for non-Docker Just recipes — verify app container resolves `db`

## 4. Justfile

- [x] 4.1 Install or document Just; add root `justfile` with header usage — verify `just --list` works when Just is installed
- [x] 4.2 Add recipes: `dev` (local nuxt or compose), `up`, `down`, `build`, `deploy`, `logs`, `db-ensure`, `db-migrate`, `db-seed`, `db-check` — verify each recipe name exists and deploy chains ensure/migrate/seed/verify/up
- [x] 4.3 Add `test` / `smoke` recipe aliases if useful (optional npm test wrap) — verify `just test` runs the Vitest suite when present

## 5. Prisma ops compatibility

- [x] 5.1 Confirm Prisma generate + migrate deploy work inside the Docker build/entrypoint; if Prisma 8 RC blocks classic commands, pin or adjust tooling and record the chosen command in scripts — verify migrate runs non-interactively in CI/Docker
- [x] 5.2 Ensure `prisma/migrations` (or first migration) is complete enough for empty DB bring-up including `isUnavailable` and no stock tables — verify migrate on empty DB succeeds

## 6. Verification

- [x] 6.1 Run `just deploy` (or Compose equivalent) on a clean volume and confirm app responds and `db-check` passes — verify HTTP 200 on app port and verify script exit 0
- [x] 6.2 Run `just db-check` after deleting default admin (or using a broken URL) and confirm failure — verify non-zero exit
- [x] 6.3 Validate OpenSpec change with `openspec validate docker-just-deploy --strict` — verify exit 0
