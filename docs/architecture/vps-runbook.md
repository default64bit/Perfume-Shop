# VPS runbook: first-time bootstrap and operations

Audience: the operator of the single production VPS. Design background: ADR-0020 and `local-development-deployment.md`. Images are built by CI and pulled from GHCR; nothing is built on the server.

> **Being replaced (2026-11-03):** automatic pull-based deployment, per-release directories, the GHCR-only image topology, Caddy DNS-01 behind the ArvanCloud CDN and Kavenegar SMS are specified in `.specs/deployment/spec.md` and `.specs/notifications/spec.md` but not built yet. This runbook describes the current manual flow; each build slice under GitHub issue #1 updates it as it lands. For the host's current setup state, follow `vps-bootstrap-checklist.md`.

## 0. GitHub setup (once, before the first release)

1. Push `master`. The `CI` workflow runs on pull requests; `Release images` runs CI again on every push to `master` and on `vX.Y.Z` tags, then pushes `ghcr.io/<owner>/perfume-shop/{app,tools}:<full-sha>`. Watch the first run end to end: it has not been exercised on GitHub yet.
2. Settings → Actions → General: allow GitHub Actions to run. The release job requests `packages: write` itself, so no repository-wide write default is needed (if your account/org restricts workflow permissions, allow it for this repository).
3. Settings → Branches: protect `master` and require the CI jobs (`checks`, `integration`, `deploy-automation`, `security`) to pass before merging.
4. After the first successful `Release images` run, open the repository's Packages, link the `app` and `tools` packages to the repository, and decide visibility (private packages need the read token in section 4).
5. Release: merge to `master`, wait for `Release images`, copy the full commit SHA from the run, then deploy that SHA on the VPS (section 5). Tag `vX.Y.Z` to add a human-readable alias to the same images.

## 1. Host prerequisites

- Linux VPS with a public IPv4 address.
- Docker Engine with the Compose plugin (`docker compose version` works), configured as below.
- `just` 1.43 or newer, `flock` (util-linux), `git`.
- Node.js 24.5 or newer (24.x) with Corepack (the pinned pnpm 12 is activated by `corepack enable`). The deploy recipes run the smoke check and `backup-status` with host Node; they do not install dependencies.
- Firewall: allow SSH, TCP 80, TCP 443 and UDP 443 only. PostgreSQL, the RustFS S3 API/console and the GlitchTip port are bound to loopback and must never be opened.

### Docker daemon configuration (`/etc/docker/daemon.json`)

Set the Arvan registry mirror and `live-restore` (containers keep running while the Docker daemon restarts or is upgraded):

```json
{
  "registry-mirrors": ["https://docker.arvancloud.ir"],
  "live-restore": true
}
```

Apply it with `sudo systemctl restart docker`, then check `docker info` for `Registry Mirrors` and `Live Restore Enabled: true`. Production pulls only from `ghcr.io/default64bit/perfume-shop/…` (release images and the `base/<name>` copies of `postgres`, `rustfs`, `glitchtip` and the Caddy build bases, pinned by digest), so the mirror is a fallback for anything else the host pulls.

## 2. DNS

Point `SITE_DOMAIN`, `MEDIA_DOMAIN` and `ERRORS_DOMAIN` (three A records) at the VPS before the first deploy. Caddy requests Let's Encrypt certificates on first start and renews them automatically; certificate state lives in the `caddy-data`/`caddy-config` volumes, so do not delete those volumes.

## 3. Checkout and configuration

1. Clone the repository on the server and check out the commit/tag you will deploy (the checkout supplies the justfile, Compose files, Caddyfile and scripts; the application itself comes from the registry image).
2. Create `.env` from `.env.example` with **production values**. Never commit it. Required at minimum: `APP_ENV=production`, database passwords and URLs (`POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL_DOCKER`, `DATABASE_ADMIN_URL_DOCKER`), `NUXT_SESSION_PASSWORD`, `NUXT_IP_HASH_SECRET`, `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY` (base64 32 bytes; its version in `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY_VERSION`, and after a rotation the old keys as `version:base64` in `NUXT_REFUND_DESTINATION_PREVIOUS_KEYS`; never lose a key that still protects stored refund details), RustFS root keys (`RUSTFS_ACCESS_KEY`/`RUSTFS_SECRET_KEY`), the separate least-privilege app S3 identity (`NUXT_S3_ACCESS_KEY`/`NUXT_S3_SECRET_KEY`), the three domains, `ACME_EMAIL`, `NUXT_PUBLIC_SITE_URL=https://<SITE_DOMAIN>`, `NUXT_PUBLIC_MEDIA_BASE_URL=https://<MEDIA_DOMAIN>/<public bucket>`, and `APP_HEALTH_URL`/`APP_READY_URL` (default loopback URLs are correct). Restrict the file (`chmod 600`).
3. Production refuses placeholder domains/emails and a production SMS provider that is disabled or mock. The vendor is Kavenegar (`.specs/notifications/spec.md`); a real production release stays blocked until its adapter is built and the VPS smoke test passes.
4. Optional: `BACKUP_S3_*` for off-host backups. Leaving them blank only produces a warning.

## 4. Registry access

CI publishes `ghcr.io/<owner>/perfume-shop/app:<sha>` and `.../tools:<sha>` (owner path in lowercase), and copies the pinned base images unchanged (same digest) to `ghcr.io/<owner>/perfume-shop/base/<name>:<tag>`. If the packages are private, create a token with `read:packages` only and run `docker login ghcr.io` on the server. Use a read-only credential; CI uses its own write token.

## 5. First deploy

Find the full 40-character commit SHA of a commit whose CI run and image publishing succeeded, then:

```bash
APP_ENV=production DEPLOY_APPROVED=YES just deploy <full-commit-sha>
```

The command is fail-fast and names the failing step. On a first deploy there is no previous release, so a failure after the switch cannot be auto-reverted and the command says so.

After the first deploy:

1. `storage-init` creates the buckets, the public-read policy and the least-privilege S3 identity (`NUXT_S3_ACCESS_KEY`/`NUXT_S3_SECRET_KEY`, limited to the two media buckets). It is rerun on every deploy; changing `NUXT_S3_SECRET_KEY` and redeploying rotates the secret. Confirm `/api/health/ready` returns 200.
2. Complete the one-time GlitchTip bootstrap (admin, project, DSNs) and keep registration disabled.
3. The default super admin is created by the seed from `DEFAULT_ADMIN_PHONE` (and optional `DEFAULT_ADMIN_GIVEN_NAME`/`DEFAULT_ADMIN_FAMILY_NAME`) in `.env`. If the phone was blank during the first deploy, set it and re-run the deploy (or `docker compose --profile ops run --rm seed`); the seed creates the admin once and never changes it afterwards.

## 6. Everyday operations

| Task | Command |
| --- | --- |
| Deploy a release | `APP_ENV=production DEPLOY_APPROVED=YES just deploy <sha>` |
| Revert to an earlier release (no migrations) | `APP_ENV=production DEPLOY_APPROVED=YES just rollback <sha>` |
| Current/previous release, health, warnings | `just release-status` |
| Free disk (keeps current and previous release) | `just prune-images` |
| Logs | `just logs app` |

Deploys and rollbacks take a lock and refuse to run concurrently. If a deploy fails after the switch the command restores the previous release automatically and exits non-zero; read its output for `Reverted to previous release` or `REVERT FAILED`. Database changes are never rolled back, which is why schema changes must follow expand/contract.

## 7. Not yet verified (do not assume these work)

These can only be proven on the real server and have not been exercised:

- Let's Encrypt issuance and renewal for the three hostnames, and Caddy routing.
- Firewall exposure: only 80/443 reachable externally.
- Pulling from GHCR on the VPS, including package visibility and the read token.
- GlitchTip initialization and DSN wiring.
- Backups: no off-host destination is configured or restore-tested, so no RPO/RTO is claimed.
- The deploy dry-run uses stub images. Seed idempotency and the notification outbox are covered by the PostgreSQL integration tests instead (`seed.test.ts`, `notification-outbox.test.ts`); a real deploy has not been run.
- The least-privilege RustFS application identity is provisioned by `storage-init` (section 5) but has not yet been exercised on the VPS.
