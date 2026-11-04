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
- `just` 1.43.0 (SHA-256-verified release binary), `flock` (util-linux), `curl`, `jq`, `git`.
- No Node.js on the host. The deploy smoke check and `just backup-status` run in the `tools` image of the release (`docker compose run --rm`).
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

Point `SITE_DOMAIN`, `MEDIA_DOMAIN` and `ERRORS_DOMAIN` (three A records in the ArvanCloud DNS zone) at the VPS before the first deploy. The CDN proxy of each record may be on or off; certificates do not depend on it.

Caddy obtains certificates with the DNS-01 challenge through ArvanCloud's DNS API, so no inbound HTTP-01 validation is needed. It runs the custom `caddy:<sha>` release image (stock Caddy 2.10.2 plus the `dns.providers.arvancloud` module, built by CI from `ops/caddy/Dockerfile`). Issuers are tried in order: Let's Encrypt, then ZeroSSL's ACME endpoint (Caddy generates the EAB credentials from `ACME_EMAIL`).

1. In the ArvanCloud panel create a machine user whose policy covers only this domain, with the DNS/Domain roles the module needs, and put its API key in `.env` as `ARVAN_API_KEY` (a UUID). Only the `caddy` service receives it, and `just deploy` refuses to run without it. An invalid key is rejected at Caddy start-up with an error that does not contain the key.
2. First issuance against Let's Encrypt staging: set `CADDY_ACME_CA=https://acme-staging-v02.api.letsencrypt.org/directory` in `.env`, deploy, and check `docker compose logs caddy` for a successful issuance. Then empty or remove `CADDY_ACME_CA` and deploy again; Caddy requests the real certificates. `just release-status` warns while the override is set.
3. Renewal is automatic and starts at Caddy's default of one third of the certificate lifetime remaining (about 30 days before expiry for a 90-day certificate); the ACME Renewal Information (ARI) hint from the CA can only make it earlier. `just release-status` prints each hostname's certificate expiry, read through a loopback handshake with SNI, and warns under 14 days. Certificate state lives in the `caddy-data`/`caddy-config` volumes, so do not delete those volumes.

## 3. Checkout and configuration

1. Clone the repository on the server and check out the commit/tag you will deploy (the checkout supplies the justfile, Compose files, Caddyfile and scripts; the application itself comes from the registry image).
2. Create `.env` from `.env.example` with **production values**. Never commit it. Required at minimum: `APP_ENV=production`, database passwords and URLs (`POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `DATABASE_URL_DOCKER`, `DATABASE_ADMIN_URL_DOCKER`), `NUXT_SESSION_PASSWORD`, `NUXT_IP_HASH_SECRET`, `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY` (base64 32 bytes; its version in `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY_VERSION`, and after a rotation the old keys as `version:base64` in `NUXT_REFUND_DESTINATION_PREVIOUS_KEYS`; never lose a key that still protects stored refund details), RustFS root keys (`RUSTFS_ACCESS_KEY`/`RUSTFS_SECRET_KEY`), the separate least-privilege app S3 identity (`NUXT_S3_ACCESS_KEY`/`NUXT_S3_SECRET_KEY`), the three domains, `ACME_EMAIL`, `NUXT_PUBLIC_SITE_URL=https://<SITE_DOMAIN>`, `NUXT_PUBLIC_MEDIA_BASE_URL=https://<MEDIA_DOMAIN>/<public bucket>`. Restrict the file (`chmod 600`).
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
| Free disk (keeps current and previous release images and `releases/<sha>/` directories) | `just prune-images` |
| Stop / allow automatic deployment | `just autodeploy-pause` / `just autodeploy-resume` |
| Logs | `just logs app` |

Deploys and rollbacks take a lock and refuse to run concurrently. If a deploy fails after the switch the command restores the previous release automatically and exits non-zero; read its output for `Reverted to previous release` or `REVERT FAILED`. Database changes are never rolled back, which is why schema changes must follow expand/contract.

Every `just deploy` writes `last-result.env` (`SHA`, `OUTCOME`, `STEP`) in the state directory (`DEPLOY_STATE_DIR`, production `/srv/perfume-shop/shared/.deploy`), next to `release.env`; automation reads that file instead of parsing output. The automatic revert runs from `releases/<previous-sha>/` when that directory sits beside the current release directory, so it uses the previous release's own Compose file. `just rollback` adds the SHA it leaves to `attempted-shas` so the poller never redeploys it.

## 7. Not yet verified (do not assume these work)

These can only be proven on the real server and have not been exercised:

- Let's Encrypt issuance and renewal for the three hostnames, and Caddy routing.
- Firewall exposure: only 80/443 reachable externally.
- Pulling from GHCR on the VPS, including package visibility and the read token.
- GlitchTip initialization and DSN wiring.
- Backups: no off-host destination is configured or restore-tested, so no RPO/RTO is claimed.
- The deploy dry-run uses stub images. Seed idempotency and the notification outbox are covered by the PostgreSQL integration tests instead (`seed.test.ts`, `notification-outbox.test.ts`); a real deploy has not been run.
- The least-privilege RustFS application identity is provisioned by `storage-init` (section 5) but has not yet been exercised on the VPS.
