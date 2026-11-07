# Perfume Shop

Persian/English perfume storefront and admin panel (Nuxt 4, PostgreSQL + Drizzle, RustFS object storage). Iran-only v1.

Product rules live in `.specs/` (start with `.specs/constitution.md` and `.specs/decision-log.md`); architecture and ADRs live in `docs/`. This README covers **running the project in development and deploying it to production**. Deeper operational detail: [docs/architecture/vps-runbook.md](docs/architecture/vps-runbook.md), [docs/architecture/local-development-deployment.md](docs/architecture/local-development-deployment.md), [ADR-0020](docs/adr/0020-ci-cd-and-deployment.md).

## How it fits together

- Everything runs in Docker via **Docker Compose**, driven only by **`just`** recipes (run `just` to list them). You never pass `-f` flags: the justfile selects the right Compose files.
- Compose is split into a shared base (`compose.yaml`) plus a **dev** overlay (`compose.dev.yaml`) and a **prod** overlay (`compose.prod.yaml`). The stack is `dev` unless `APP_ENV=production`.
- **Development** runs the Nuxt dev server (with hot reload) in a container with your source bind-mounted.
- **Production** never builds on the server. GitHub Actions builds the images once per commit, pushes them to GitHub Container Registry (GHCR) tagged with the full commit SHA, and the server runs `just deploy <sha>` to pull and switch to that exact release.

Services: `app` (Nuxt), `notification-worker`, `postgres`, `rustfs` (S3 storage), `glitchtip` (optional error tracking), `caddy` (production HTTPS reverse proxy only).

---

## Development mode

### Prerequisites

- Docker Engine with the Compose plugin, and [`just`](https://github.com/casey/just) 1.43+.
- In Iran, Docker Hub is often unreachable: set the registry mirror `https://docker.arvancloud.ir` in `/etc/docker/daemon.json` (`{"registry-mirrors": ["https://docker.arvancloud.ir"]}`) and restart Docker. The dev stack pulls `postgres`, `rustfs` and `glitchtip` from Docker Hub by digest-pinned name; production pulls the same digests from GHCR.
- Nothing else for running the app: Node and pnpm are **not** required on your machine for the dev workflow. (Node 24.5+ + Corepack is only needed to run `lint`, `typecheck`, `test` and `build` directly on the host; the pinned pnpm is activated with `corepack enable`.)

### First run

```bash
cp .env.example .env
```

Edit `.env` and replace the placeholders. At minimum for development: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, the two database URLs (`DATABASE_URL_DOCKER`, `DATABASE_ADMIN_URL_DOCKER`, which use the host name `postgres`; the host-side `DATABASE_URL`/`DATABASE_ADMIN_URL`/`NUXT_DATABASE_URL` must use the same port as `POSTGRES_HOST_PORT`, change all four together if 5432 is taken on your machine), `NUXT_SESSION_PASSWORD` and `NUXT_IP_HASH_SECRET` (32+ random characters each), `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY` (`openssl rand -base64 32`), `RUSTFS_ACCESS_KEY`/`RUSTFS_SECRET_KEY`, `NUXT_S3_ACCESS_KEY`/`NUXT_S3_SECRET_KEY`, and `DEFAULT_ADMIN_PHONE` (the Iranian mobile number of the first super admin, e.g. `09123456789`). Keep `APP_ENV=local`. `.env` is git-ignored; never commit it.

Then start everything:

```bash
just dev
```

This is safe to repeat. It starts PostgreSQL and RustFS, creates the database if missing, applies committed migrations, runs the versioned seeds (permissions, `super` role, bottle sizes, default admin), creates the storage buckets, then starts the `app` and `notification-worker` containers. The app is at <http://127.0.0.1:3000> (change with `APP_HOST_PORT`). Editing files on your machine hot-reloads in the container.

The first run builds the dev image and installs dependencies, so allow a couple of minutes. GlitchTip (error tracking) is **off by default in development**; set `DEV_MONITORING=1` in `.env` to start it (best effort: a failure only prints a warning). Production deploys always attempt it.

### Everyday commands

| Task | Command |
| --- | --- |
| Start / update the whole dev stack | `just dev` |
| Stop containers (keeps database, storage, node_modules) | `just dev-down` |
| Follow logs (optionally for one service) | `just logs app` |
| Shell inside a container | `just shell app` |
| Create a migration after changing the Drizzle schema | `just db-generate <name>`, then **review the SQL and commit it** |
| Apply pending migrations / seeds | `just db-migrate` / `just db-seed` |
| Remove abandoned uploads and replaced images (older than 24 h; never one that is still used) | `just media-gc` (`--dry-run` to preview, `--older-than-hours=N` to change the grace period) |
| Wipe all local data and volumes (**destructive**, needs `APP_ENV=local` and a typed confirmation) | `just dev-reset` |

Quality gates run on the host (they need Node 24 + Corepack): `just ci-install`, `just lint`, `just typecheck`, `just test`, `just test-integration` (set `TEST_DATABASE_ADMIN_URL` to a disposable PostgreSQL superuser URL, otherwise the database tests are skipped), `just build`, `just test-e2e`, `just test-e2e-cross-browser` (the `@cross-browser` subset in Firefox and WebKit), `just test-e2e-walkthrough` (the profile acceptance walkthrough on a throwaway database and its own production build; needs `just services-up`), and `just compose-check`. `just predeploy-check` runs them all together and refuses to run with `APP_ENV=production`.

---

## Production deployment

Production targets a single Linux VPS. The flow is: **merge to `master` → CI builds images → you deploy that commit's SHA on the server.**

### 1. One-time GitHub setup

1. Push the repository to GitHub. Workflows live in `.github/workflows/`: `ci.yml` (runs on pull requests and is reused by releases) and `release-images.yml` (runs on pushes to `master` and on `vX.Y.Z` tags).
2. Settings → Actions → General: allow Actions. The release job asks for `packages: write` itself.
3. Settings → Branches: protect `master` and require the CI jobs (`checks`, `integration`, `deploy-automation`, `security`).
4. After the first successful *Release images* run, link the `app` and `tools` packages to the repository and choose their visibility. Private packages need a read token on the server (step 4 below).

### 2. One-time server setup

- A Linux VPS with Docker Engine + Compose plugin, `just` 1.43.0 (SHA-256-verified release binary), `flock` (util-linux), `curl`, `jq` and `git`. No Node on the host: the smoke check and `backup-status` run in the `tools` image through `docker compose run`.
- Firewall: allow SSH, TCP 80, TCP 443 and UDP 443 only. PostgreSQL, RustFS and GlitchTip ports are bound to loopback and must never be exposed.
- DNS: point three hostnames at the VPS before the first deploy: the shop (`SITE_DOMAIN`), public media (`MEDIA_DOMAIN`) and error tracking (`ERRORS_DOMAIN`). All four (with `www`) must point directly at the VPS, ArvanCloud CDN proxy off: Caddy obtains and renews certificates (Let's Encrypt, then ZeroSSL) by the HTTP-01/TLS-ALPN-01 challenges, so ports 80/443 must be reachable; keep its Docker volumes (see `docs/architecture/vps-runbook.md` section 2).
- Clone the repository on the server and check out the commit or tag you will deploy. The checkout supplies the justfile, Compose files, Caddyfile and scripts; the application itself comes from the registry image.

### 3. Production `.env`

Create `.env` on the server from `.env.example` with **real, unique secrets** and `chmod 600` it. Differences from development:

- `APP_ENV=production`.
- Real values for `SITE_DOMAIN`, `MEDIA_DOMAIN`, `ERRORS_DOMAIN`, `ACME_EMAIL`, and matching URLs: `NUXT_PUBLIC_SITE_URL=https://<SITE_DOMAIN>` and `NUXT_PUBLIC_MEDIA_BASE_URL=https://<MEDIA_DOMAIN>/<public bucket>`. Placeholder domains/emails make `deploy` refuse to run.
- Strong database, RustFS root and application S3 credentials. RustFS root credentials are used only by RustFS and the storage-init job, never by the app; storage-init also creates the app identity from `NUXT_S3_ACCESS_KEY`/`NUXT_S3_SECRET_KEY` (these must differ from the root pair).
- `DEFAULT_ADMIN_PHONE` for the first super admin (created once by the seed; later changes never modify it).
- A real SMS provider. Production refuses a disabled or mock SMS adapter, and the chosen vendor (Kavenegar) has no adapter yet, so a customer-facing release is blocked until it is built and smoke-tested.
- Optional: `BACKUP_S3_*` for off-host backups. Blank values only print a warning.

### 4. Registry access (only if the packages are private)

Base images (`postgres`, `rustfs`, `glitchtip`, Caddy build bases) are pinned by `name:tag@sha256:…` in `compose.yaml` and `ops/caddy/base-images.txt`; the release workflow copies them to `ghcr.io/<owner>/perfume-shop/base/<name>:<tag>` and `compose.prod.yaml` pulls those copies. To bump a version, edit the tag and digest in those files (and the matching line in `compose.prod.yaml`); `just compose-check` fails if they disagree or a digest is missing. On the VPS set `registry-mirrors` and `live-restore` in `/etc/docker/daemon.json` (see `docs/architecture/vps-runbook.md`).

Create a GitHub token with `read:packages` only and log in on the server:

```bash
docker login ghcr.io
```

### 5. Release and deploy

1. Merge your change to `master`. Wait for the **Release images** workflow to go green; it pushes `ghcr.io/<owner>/perfume-shop/app:<full-sha>` and `.../tools:<full-sha>`. Copy the full 40-character commit SHA. (Tagging `vX.Y.Z` adds a readable alias to the same images.)
2. On the server:

```bash
APP_ENV=production DEPLOY_APPROVED=YES just deploy <full-commit-sha>
```

`deploy` runs these steps and names the failing one if anything breaks:

1. Guards: production mode, approval flag, real domains and URLs, a full SHA.
2. Takes a lock so two deploys can't run at once.
3. Prints a non-blocking warning if off-host backups are not configured.
4. Pulls the SHA-tagged images and checks they exist locally.
5. Runs the one-shot jobs **before** touching the running release: database migrations, seeds, storage initialization. If one fails, the old release keeps serving.
6. Switches the app, worker and Caddy to the new release and waits for container health.
7. Runs the smoke checks (liveness, readiness, public storefront) and records the release.

If anything fails after the switch, the app and worker are **automatically reverted** to the previous release and re-verified; the command still exits non-zero and says whether the revert worked. The database is never rolled back, which is why schema changes follow expand/contract.

### 6. Operating production

| Task | Command |
| --- | --- |
| Switch back to an earlier release (no migrations or seeds) | `APP_ENV=production DEPLOY_APPROVED=YES just rollback <sha>` |
| Current/previous release, container health, backup and monitoring warnings | `just release-status` |
| Free disk space (always keeps the current and previous release) | `just prune-images` |
| Follow logs | `just logs app` |

Release state is kept in `.deploy/release.env` on the server (git-ignored).

### 7. First-deploy follow-ups and caveats

- **Readiness:** `storage-init` provisions the least-privilege RustFS application identity from `NUXT_S3_ACCESS_KEY`/`NUXT_S3_SECRET_KEY`, so `/api/health/ready` can reach both buckets on the first deploy. It has not yet been run against a real VPS.
- **GlitchTip:** complete the one-time admin/project bootstrap and set the DSNs; keep registration disabled.
- **Not yet verified on a real server:** Let's Encrypt issuance, firewall exposure, pulling from GHCR on the VPS, GlitchTip, and backups. See the "Not yet verified" list in the [runbook](docs/architecture/vps-runbook.md) and do not assume these work until you have tried them.

---

## Project layout

| Path | Purpose |
| --- | --- |
| `app/` | Nuxt application (pages, components, composables) |
| `server/` | Nitro API, database schema/migrations/seeds, notification worker |
| `shared/` | Constants shared by app and server |
| `.specs/` | Feature specs and the decision log (source of truth for behavior) |
| `docs/` | ADRs, architecture notes, VPS runbook |
| `compose*.yaml`, `Dockerfile`, `Caddyfile`, `justfile` | Container and deployment definitions |
| `.github/workflows/` | CI and image publishing |
| `tests/` | Unit and integration tests (including the deploy dry-run) |
