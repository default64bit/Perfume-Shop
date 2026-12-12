# Local development, database workflow, Docker Compose, and VPS deployment

## Scope

The project uses Node.js 24 LTS, pnpm 12 (repository-pinned), `just` as the primary developer-facing task runner, and Docker Compose for local dependencies and the v1 Linux VPS deployment.

## Canonical commands

Use `just --list` to see commands. Important workflows:

- `just install`: install dependencies and create/update `pnpm-lock.yaml` during setup.
- `just ci-install`: reproducible install from a committed lockfile (`pnpm install --frozen-lockfile`).
- `just services-up`: start only PostgreSQL and RustFS.
- `just db-prepare`: start core dependencies, ensure the app database exists, apply committed pending migrations, run idempotent/versioned seeds that remain due, then prepare Nuxt-generated types and typecheck. GlitchTip database initialization is a separate best-effort `just monitoring-up` workflow and is not part of core database preparation.
- `just db-generate <name>`: produce a new migration from the Drizzle schema. Review and commit the migration; generation MUST NOT auto-apply it.
- `just db-migrate`: apply already generated and committed pending migrations. Safe to repeat.
- `just db-seed`: apply versioned seeds that have not completed; safe to repeat. Seed data must never override admin edits or restore deleted FAQs after an initial seed version has completed.
- `just db-types`: Nuxt generated types + `nuxt typecheck`. Drizzle types are inferred from schema definitions; there is no separate generated ORM client.
- `just storage-ensure`: ensure configured RustFS buckets and public-media policy exist. This uses RustFS bootstrap/admin credentials and MUST NOT pass those credentials into the app service.
- `just predeploy-check`: run migration-chain consistency, lint, typecheck, unit/integration tests, production build, and critical Playwright checks in CI or a non-production checkout. It is non-mutating and refuses `APP_ENV=production`.
- `just deploy <sha>`: on the VPS, requires `APP_ENV=production`, `DEPLOY_APPROVED=YES`, real shop/media/errors domains, ACME email, HTTPS-matching public URLs and the full commit SHA of a CI-built release. It never builds images: it pulls the SHA-tagged GHCR images, runs migration/seed/storage-init jobs, switches web, worker and Caddy, verifies the release and records it, and automatically reverts web and worker to the previous release if verification fails. Backup readiness is reported non-blockingly and GlitchTip is best effort. It MUST NOT require a configured external backup destination. Run the CI gates first.
- `just rollback <sha>`: switch web and worker to an earlier release without migrations or seeds. `just release-status`: current/previous release, container health, backup and monitoring warnings. `just prune-images`: remove old release images, keeping the current and previous ones.
- `just dev` / `just dev-down` / `just logs [service]` / `just shell [service]` / `just dev-reset`: the whole development stack runs in Docker (see below). `dev-reset` is the only volume-destroying command; it requires `APP_ENV=local` and a typed confirmation.
- See `vps-runbook.md` for first-time server bootstrap and operations.
- `just compose-check`: validate the resolved dev and prod Compose configurations (no floating tags, loopback-only ports, log rotation, no prod `build:`, RustFS root credentials confined to RustFS/storage-init).

The `just db-push-local` command is for disposable local prototyping only and requires `APP_ENV=local` to be explicitly set. It MUST NOT be used in staging/production and MUST NOT replace reviewed migrations. Direct `db:push` package scripts are intentionally omitted.

## Idempotent database setup contract

1. Compose starts PostgreSQL with a persistent named volume. On fresh volume initialization, the Postgres entrypoint creates the initial database and `scripts/postgres/10-create-app-role.sh` provisions a dedicated app role.
2. `scripts/db/ensure-database.mjs` requires the explicit `DATABASE_ADMIN_URL` maintenance connection, checks `pg_database`, and creates the target database only when it is missing. It never drops or recreates a database. The application role cannot create databases.
3. `drizzle-kit migrate` applies committed pending migrations using Drizzle's migration journal. If the database is current, no change is made.
4. Seed versions are recorded in the database. Each seed is transactional and idempotent. Machine-owned reference records use stable keys and conflict-safe inserts. User/admin-editable data is not overwritten by rerunning seed code. The seed scope is limited to immutable system/reference data only: the five enabled global bottle sizes (10/20/30/50/100 ml), the full seeded permission catalog and `super` role, and the environment-configured default admin (`DEFAULT_ADMIN_PHONE`, optional `DEFAULT_ADMIN_GIVEN_NAME`/`DEFAULT_ADMIN_FAMILY_NAME`; created once, never modified afterwards; blank phone prints a warning and creates nothing, leaving the seed version open for a later run). The permission catalog is reconciled on every seed run: missing permissions are added and granted to `super`, nothing is ever removed. Seeds MUST NOT create products, brands, scent notes, occasions, reviews, or FAQ rows; the initial list for each of these is empty and entries are created only by an admin. Delivery fee, free-delivery threshold, and gift-wrap fee are left unconfigured by seeds, so order creation and gift wrap remain disabled until an admin explicitly configures them.
5. `db:types` does not generate an ORM client; it prepares Nuxt type artifacts and typechecks inferred types from the source schema.

`just db-prepare` MUST stop immediately if any step fails. It MUST NOT silently create migrations from unreviewed schema changes, delete data, reset volumes, or apply destructive schema changes.

## Compose layout and development stack

`compose.yaml` is the shared base. `compose.dev.yaml` and `compose.prod.yaml` are overlays selected by the single `stack` variable in the `justfile` (`dev` unless `APP_ENV=production`; `STACK` overrides). The `justfile` exports `COMPOSE_FILE`, so recipes never pass `-f`; raw `docker compose` outside `just` sees only the base file.

- **dev overlay:** the app, worker and all one-shot jobs run from the `dev` image (`perfume-shop-dev:local`) as the unprivileged `node` user (`HOST_UID`/`HOST_GID`, default 1000), with the repository bind-mounted and `node_modules` in a named volume that the entrypoint keeps in sync with the lockfile. The app runs the Nuxt dev server with HMR. Database and storage preparation (`db-ensure`, `migrate`, `seed`, `storage-init`) and `db-types` run in containers, so no host Node is needed for the dev workflow; lint, typecheck and tests remain host/CI commands.
- **prod overlay:** images are `ghcr.io/<owner>/perfume-shop/{app,tools}:<APP_IMAGE_TAG>` (override the repository with `APP_IMAGE_REPO`), there are no `build:` sections, and Caddy lives here.
- **Release state:** `.deploy/release.env` (git-ignored, host-local) records `CURRENT_SHA` and `PREVIOUS_SHA`; `.deploy/deploy.lock` serializes deploys and rollbacks. It is not a source of truth for schema state.
- **Deploy dry-run test:** `tests/integration/deploy-dry-run.test.ts` exercises `deploy`, `rollback`, the lock, status and pruning against a disposable Compose project with stub images; it is skipped when Docker is unavailable.

## Compose topology

- `app`: compiled Nuxt/Nitro runtime, non-root, loopback-bound behind an HTTPS reverse proxy.
- `notification-worker`: separate process/container polling the PostgreSQL outbox; no public ingress.
- `postgres`: PostgreSQL 18.x using a persistent named volume; application uses a dedicated DB role, not the cluster superuser.
- `rustfs`: pinned RustFS 1.0.x version, S3 endpoint on internal network, persistent data/log volumes. Console and host bindings are loopback-only.
- `migrate`, `seed`, and `storage-init`: one-shot Compose `ops` profile services.
- `media-gc`: one-shot Compose `ops` profile job (`just media-gc`) that deletes uploads nobody attached and images that were replaced or removed, once they are older than 24 hours, registry row first and stored object second. It never deletes an object that a brand, scent note, perfume image or order line references, is safe to repeat, and uses the least-privilege application S3 identity. The app never runs it by itself; running it on a schedule (cron or a systemd timer on the VPS calling `just media-gc`) is an operations choice and is not part of `just deploy`.
- GlitchTip is included as an optional-to-core-operation self-hosted Compose service. JSON logs, log rotation, redaction, and app health checks remain mandatory even when GlitchTip is unavailable. Its DB initialization/start is best effort and must not block the shop. The Caddy `edge` profile exposes the shop, public media path, and GlitchTip UI over HTTPS using Let’s Encrypt certificates with persistent renewal state.

Compose services use bounded Docker `json-file` log rotation (10 MiB per file, 5 files per service) so container logs cannot grow without bound. Compose secrets use `.env` only for local development and server-provisioned environment/secret files in production. `.env.example` contains placeholders only. Do not publish PostgreSQL, S3 API, or RustFS console publicly. Browser-facing media uses `NUXT_PUBLIC_MEDIA_BASE_URL`; the server's S3 endpoint is internal (`http://rustfs:9000`).

## Storage workflow

A private bucket stores pending/draft assets. A public bucket stores only approved/published media and has a read-only public object policy. The server verifies real file type, size (max 10 MiB), decoding, dimensions/pixel safety, and image transformations before promoting an object to public storage. The app uses a least-privilege service identity; RustFS root keys are confined to RustFS/bootstrap tasks. Validate the bucket-policy and path-style behavior against the selected pinned RustFS build before production.

## Production release order

1. CI builds the immutable app/tooling images once from the commit and the committed `pnpm-lock.yaml` and pushes them to GHCR tagged with the commit SHA; the VPS only pulls them. On `master` CI then queues a GitHub Deployment, and a systemd timer on the VPS (`scripts/ops/autodeploy.sh`, `ops/systemd/`) deploys the newest one automatically and reports the outcome (`.specs/deployment/spec.md`, "Automatic deployment"; `vps-runbook.md` section 7).
2. Run lint, typecheck, unit/component tests, PostgreSQL integration tests, `drizzle-kit check`, build, dependency/security scanning, and critical Playwright/A11y flows.
3. Run `just backup-status`. If the external destination is not configured, emit a non-blocking warning and continue; do not state that off-host backup/RPO/RTO targets are active. If configured, verify the latest PostgreSQL/RustFS backup and restore status.
4. Run the one-shot migration container against the production database. Do not start a new app version if migration fails.
5. Apply versioned seed changes and idempotently initialize RustFS buckets/policies; then update web and notification-worker containers.
6. Wait for liveness/readiness checks; verify public pages, database connectivity, private-bucket access, notification-worker health, and critical auth/checkout/payment flows. The included deployment smoke script checks liveness, readiness (database + private-bucket access), and the public root; it does not replace the full E2E suite.
7. Keep previous image tags available for rollback (`just prune-images` always keeps the current and previous release; `just rollback <sha>` can pull older ones from the registry). Database changes must use expand/contract so rolling back the app does not require destructive schema rollback.

## Backup readiness behavior

A missing off-host backup destination is deliberately non-blocking. CI, pre-deploy checks, Compose startup, application readiness, and deployment must continue. The status command prints a warning; it never fakes backup success. When an S3-compatible destination is configured, the approved pgBackRest/PITR and object-backup jobs still require implementation and a successful restore drill before backup coverage is reported as active.

## HTTPS / monitoring bootstrap

Set `SITE_DOMAIN`, `MEDIA_DOMAIN`, `ERRORS_DOMAIN`, `ACME_EMAIL`, and matching public URL values in deployment secrets. DNS for all three domains must point to the VPS, and TCP ports 80/443 must be reachable for Let’s Encrypt issuance and renewal. Specified, not built yet: DNS-01 through ArvanCloud's DNS API, so issuance no longer depends on inbound ports or the CDN proxy mode, plus a `www` redirect host (`.specs/deployment/spec.md`, "Edge: Caddy, certificates and the CDN"). `just deploy` enables the Caddy `edge` profile. After the GlitchTip database is provisioned, follow the one-time GlitchTip admin bootstrap, disable registrations, set up the application project, and configure client/server DSNs. Do not expose the GlitchTip direct port to the internet.

## Payment expiry tick and pre-launch payment checklist

- **Expiry tick:** the existing `notification-worker` process also runs the idempotent `expireDueIntents()` service every minute (ADR-0027); the worker's one heartbeat covers both duties, each run logs one `intent_expiry` line (or `intent_expiry_error`) with its own correlation id, and a failed run is retried on the next interval without stopping notification delivery. The same function runs lazily when a top-up is read or touched (the wallet read, the top-up result, continue payment and, after it is recorded, the gateway callback), and tests call it directly. It only moves local database state (open top-ups past their deadline become `expired`, with a `no_callback` or `unknown` reconciliation case where required) and never calls the payment provider. It handles wallet top-ups only until the Orders effort adds order expiry with hold and reservation release (`.specs/payments/spec.md`, "Order payment flow"; build plan `.specs/orders-effort/plan.md`). The Orders effort also runs the Telegram bot's long-polling loop in this worker, in its own async loop guarded by a PostgreSQL advisory lock (`.specs/telegram-bot/spec.md`), and raises the Node floor to 24.5.
- **Environment (placeholders only in `.env.example`; never commit a real value):** `NUXT_PAYMENT_PROVIDER=mock` (`zarinpal` in production; `mock` is refused there), `NUXT_ZARINPAL_MERCHANT_ID=` (secret, server-only, redacted from logs), `NUXT_ZARINPAL_SANDBOX=true` (explicit sandbox host switch, refused in production), `NUXT_ZARINPAL_TIMEOUT_MS=10000`. The callback base is `NUXT_PUBLIC_SITE_URL`. App startup, readiness and CI MUST NOT depend on Zarinpal being reachable or on a merchant id being configured outside production.
- **Zarinpal adapter checks:** CI runs the adapter against a faithful fake of Zarinpal's HTTP (the shared port contract plus the code mapping). A real round trip against Zarinpal's sandbox (request, StartPay, the OK callback, one verification, the repeat that reads as already verified) is available on demand and never runs in CI: `pnpm test:zarinpal-smoke` (sets `ZARINPAL_SANDBOX_SMOKE=1`; uses a throwaway random merchant id and a fake amount, no real account or money). It is not a substitute for the production smoke payment in the checklist below.
- **Pre-launch checklist (owner dependency; the owner has no merchant account yet, so this is not a build blocker):** obtain the Zarinpal merchant account and id; check the panel's auto-verify default (the adapter sends `auto_verify: false` regardless); set the gateway fee type to `Merchant`; register the callback domain (error -14) and the app host's egress IP (error -10); reach the verification level the terminal needs (errors -13/-16/-17); run one real small payment as a production smoke test; confirm with Zarinpal support the authority lifetime and the verify-after-payment window (both undocumented). Do not claim payments verified for production until these are done.
- **Sandbox:** any random UUID works as a merchant id and the callback is a browser redirect, so `http://localhost` callbacks work. The sandbox smoke test is gated by an env flag and never runs in CI by default.

## Honest limitations for the current handoff archive

The ZIP currently contains specs and selected project/configuration files, not the complete app source tree or lockfile. Vitest is kept on major v4 to match `@nuxt/test-utils` v4 peer compatibility; do not upgrade either independently without reviewing their peer requirements. The toolchain commands and Compose services express the approved contracts, but a full dependency install, Nuxt build, Compose validation, migrations, tests, and end-to-end flows must be run from the full repository once the missing implementation files and `pnpm-lock.yaml` are present. Do not claim those checks passed based on this handoff archive alone.

## Payment gateway switches and Zibal pre-launch checklist

- **Switching & rollback:** Changing `NUXT_PAYMENT_PROVIDER` (`zarinpal` or `zibal`) affects only payments with no recorded attempt. Retain the previous gateway's server-side credentials (`NUXT_ZARINPAL_MERCHANT_ID` or `NUXT_ZIBAL_MERCHANT_ID`) until all open payments, outstanding links, and in-flight verifications have settled or expired and been accounted for. Apply the same retention rule during rollback. If prior credentials are removed early, continuations on that gateway are blocked (`503 payment_unavailable`) and correlated uncertain returns enter individual reconciliation without automatic settlement or gateway fallback. Unused Zarinpal credentials are not required solely to start Zibal.
- **Zibal environment (placeholders only in `.env.example` and `deploy/production.env.example`; never commit real credentials):** `NUXT_PAYMENT_PROVIDER=zibal`, `NUXT_ZIBAL_MERCHANT_ID=` (opaque server-only secret; production rejects blank and the public test id `zibal`), `NUXT_ZIBAL_MAX_AMOUNT_TOMAN=` (optional integer Toman in `1000–100000000`; blank defaults to `100000000`), `NUXT_ZIBAL_TIMEOUT_MS=10000` (`1000–60000` ms, no automatic retries).
- **Zibal pre-launch checks (operator responsibility before live traffic):**
  1. Confirm Zibal merchant activation and supply the real `NUXT_ZIBAL_MERCHANT_ID` privately on the VPS.
  2. Confirm the terminal's actual transaction ceiling and set `NUXT_ZIBAL_MAX_AMOUNT_TOMAN` if lower than `100,000,000` Toman.
  3. Confirm the registered HTTPS callback domain matches `NUXT_PUBLIC_SITE_URL` (`/api/v1/payments/callback/zibal`) and that any Zibal outbound IP allowlist includes the VPS egress IP.
  4. Confirm browser navigation to `https://gateway.zibal.ir/start/{trackId}` sends the registered-domain `Referer` (do not add `Referrer-Policy: no-referrer` on checkout or wallet pages).
  5. Complete a separate non-production walkthrough of both checkout and wallet top-up using the public test merchant id (`NUXT_ZIBAL_MERCHANT_ID=zibal`) outside production before enabling live credentials.
