# Local development, database workflow, Docker Compose, and VPS deployment

## Scope

The project uses Node.js 24 LTS, pnpm 12 (repository-pinned), `just` as the primary developer-facing task runner, and Docker Compose for local dependencies and the v1 Linux VPS deployment.

## Canonical commands

Use `just --list` to see commands. Important workflows:

- `just install`: install dependencies and create/update `pnpm-lock.yaml` during setup.
- `just ci-install`: reproducible install from a committed lockfile (`pnpm install --frozen-lockfile`).
- `just services-up`: start only PostgreSQL and RustFS.
- `just db-prepare`: start dependencies, ensure the configured database exists, apply committed pending migrations, run idempotent/versioned seeds that remain due, then prepare Nuxt-generated types and typecheck.
- `just db-generate <name>`: produce a new migration from the Drizzle schema. Review and commit the migration; generation MUST NOT auto-apply it.
- `just db-migrate`: apply already generated and committed pending migrations. Safe to repeat.
- `just db-seed`: apply versioned seeds that have not completed; safe to repeat. Seed data must never override admin edits or restore deleted FAQs after an initial seed version has completed.
- `just db-types`: Nuxt generated types + `nuxt typecheck`. Drizzle types are inferred from schema definitions; there is no separate generated ORM client.
- `just storage-ensure`: ensure configured RustFS buckets and public-media policy exist. This uses RustFS bootstrap/admin credentials and MUST NOT pass those credentials into the app service.
- `just predeploy-check`: run migration-chain consistency, lint, typecheck, unit/integration tests, production build, and critical Playwright checks in CI or a non-production checkout. It is non-mutating and refuses `APP_ENV=production`.
- `just deploy`: on the VPS, requires `APP_ENV=production`, `DEPLOY_APPROVED=YES`, and `BACKUP_CONFIRMED=YES`; builds the selected commit images, runs one-shot migration, versioned-seed, and storage-initialization jobs, updates web/worker services, and verifies liveness/public storefront. Run `just predeploy-check` in CI or a non-production checkout first.

The `just db-push-local` command is for disposable local prototyping only and requires `APP_ENV=local` to be explicitly set. It MUST NOT be used in staging/production and MUST NOT replace reviewed migrations. Direct `db:push` package scripts are intentionally omitted.

## Idempotent database setup contract

1. Compose starts PostgreSQL with a persistent named volume. On fresh volume initialization, the Postgres entrypoint creates the initial database and `scripts/postgres/10-create-app-role.sh` provisions a dedicated app role.
2. `scripts/db/ensure-database.mjs` requires the explicit `DATABASE_ADMIN_URL` maintenance connection, checks `pg_database`, and creates the target database only when it is missing. It never drops or recreates a database. The application role cannot create databases.
3. `drizzle-kit migrate` applies committed pending migrations using Drizzle's migration journal. If the database is current, no change is made.
4. Seed versions are recorded in the database. Each seed is transactional and idempotent. Machine-owned reference records use stable keys and conflict-safe inserts. User/admin-editable data is not overwritten by rerunning seed code. FAQ seed data is never reintroduced after its one-time seed version has completed.
5. `db:types` does not generate an ORM client; it prepares Nuxt type artifacts and typechecks inferred types from the source schema.

`just db-prepare` MUST stop immediately if any step fails. It MUST NOT silently create migrations from unreviewed schema changes, delete data, reset volumes, or apply destructive schema changes.

## Compose topology

- `app`: compiled Nuxt/Nitro runtime, non-root, loopback-bound behind an HTTPS reverse proxy.
- `notification-worker`: separate process/container polling the PostgreSQL outbox; no public ingress.
- `postgres`: PostgreSQL 18.x using a persistent named volume; application uses a dedicated DB role, not the cluster superuser.
- `rustfs`: pinned RustFS 1.0.x version, S3 endpoint on internal network, persistent data/log volumes. Console and host bindings are loopback-only.
- `migrate`, `seed`, and `storage-init`: one-shot Compose `ops` profile services.
- Self-hosted error-monitoring services will be added after explicit owner approval of the product/stack; until then JSON logs, log rotation, redaction, and health checks are mandatory.

Compose services use bounded Docker `json-file` log rotation (10 MiB per file, 5 files per service) so container logs cannot grow without bound. Compose secrets use `.env` only for local development and server-provisioned environment/secret files in production. `.env.example` contains placeholders only. Do not publish PostgreSQL, S3 API, or RustFS console publicly. Browser-facing media uses `NUXT_PUBLIC_MEDIA_BASE_URL`; the server's S3 endpoint is internal (`http://rustfs:9000`).

## Storage workflow

A private bucket stores pending/draft assets. A public bucket stores only approved/published media and has a read-only public object policy. The server verifies real file type, size (max 10 MiB), decoding, dimensions/pixel safety, and image transformations before promoting an object to public storage. The app uses a least-privilege service identity; RustFS root keys are confined to RustFS/bootstrap tasks. Validate the bucket-policy and path-style behavior against the selected pinned RustFS build before production.

## Production release order

1. Build the immutable app/tooling images from a commit and the committed `pnpm-lock.yaml`.
2. Run lint, typecheck, unit/component tests, PostgreSQL integration tests, `drizzle-kit check`, build, dependency/security scanning, and critical Playwright/A11y flows.
3. Verify PostgreSQL and RustFS backups and the restore procedure.
4. Run the one-shot migration container against the production database. Do not start a new app version if migration fails.
5. Apply versioned seed changes and idempotently initialize RustFS buckets/policies; then update web and notification-worker containers.
6. Wait for liveness/readiness checks; verify public pages, database connectivity, private-bucket access, notification-worker health, and critical auth/checkout/payment flows. The included deployment smoke script checks liveness, readiness (database + private-bucket access), and the public root; it does not replace the full E2E suite.
7. Keep previous image tags available for rollback. Database changes must use expand/contract so rolling back the app does not require destructive schema rollback.

## Honest limitations for the current handoff archive

The ZIP currently contains specs and selected project/configuration files, not the complete app source tree or lockfile. Vitest is kept on major v4 to match `@nuxt/test-utils` v4 peer compatibility; do not upgrade either independently without reviewing their peer requirements. The toolchain commands and Compose services express the approved contracts, but a full dependency install, Nuxt build, Compose validation, migrations, tests, and end-to-end flows must be run from the full repository once the missing implementation files and `pnpm-lock.yaml` are present. Do not claim those checks passed based on this handoff archive alone.
