# VPS runbook: first-time bootstrap and operations

Audience: the operator of the single production VPS. Design background: ADR-0020 and `local-development-deployment.md`. Images are built by CI and pulled from GHCR; nothing is built on the server.

> **Being replaced (2026-11-03):** the GHCR-only image topology, Caddy certificates (HTTP-01 since 2026-11-07, CDN proxy off) and Kavenegar SMS are specified in `.specs/deployment/spec.md` and `.specs/notifications/spec.md`; each build slice under GitHub issue #1 updates this runbook as it lands. Automatic deployment is section 7; the manual flow below stays available as the fallback. For the host's current setup state, follow `vps-bootstrap-checklist.md`.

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

Apply it with `sudo systemctl restart docker`, then check `docker info` for `Registry Mirrors` and `Live Restore Enabled: true`. Production pulls only from `ghcr.io/default64bit/perfume-shop/…` (release images and the `base/<name>` copies of `postgres`, `rustfs`, `glitchtip` and `caddy`, pinned by digest), so the mirror is a fallback for anything else the host pulls.

### TCP MSS clamp (`ops/systemd/mss-clamp.service`)

The uplink `ens192` has MTU 1400 while the Docker bridges use 1500, so containers (Caddy included) advertise MSS 1460. Clients abroad then send full-size packets that are dropped upstream without a usable "fragmentation needed" reply: HTTPS times out from outside Iran (and through VPNs) while small plain-HTTP exchanges work, and container downloads can stall. Clamp the MSS of forwarded connections to the path MTU:

```bash
sudo install -m 644 ops/systemd/mss-clamp.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now mss-clamp.service
```

Check with `sudo iptables -t mangle -S FORWARD`: it lists `-j TCPMSS --clamp-mss-to-pmtu`. From abroad, `https://check-host.net/check-http?host=https://<SITE_DOMAIN>/` should answer from every node. Installed 2026-11-07 by hand; `just release-status` warns while the installed copy differs from the release's file, and the install command above replaces it.

## 2. DNS

Point `SITE_DOMAIN`, `MEDIA_DOMAIN` and `ERRORS_DOMAIN` (plus `www`; A records in the ArvanCloud DNS zone) at the VPS before the first deploy, each with the CDN proxy **off**: certificates are issued by HTTP-01/TLS-ALPN-01, which the CDN would intercept.

Caddy obtains certificates with the HTTP-01 (port 80) and TLS-ALPN-01 (port 443) challenges; no DNS API key is involved, but the CA's validation servers abroad must reach ports 80/443. It runs the stock Caddy 2.10.2 image, pinned by digest in `ops/caddy/base-images.txt` and mirrored to GHCR `base/caddy`. Let's Encrypt is the only issuer (`acme_ca` in the Caddyfile; ZeroSSL was dropped on 2026-11-07 because the VPS cannot reach it).

1. Check that each hostname resolves to the VPS IP, not to Arvan's `185.143.` CDN addresses (`scripts/ops/check-vps-bootstrap.sh`).
2. First issuance against Let's Encrypt staging: set `CADDY_ACME_CA=https://acme-staging-v02.api.letsencrypt.org/directory` in `.env`, deploy, and check `docker compose logs caddy` for a successful issuance. Then empty or remove `CADDY_ACME_CA` and deploy again; Caddy requests the real certificates. `just release-status` warns while the override is set.
3. Renewal is automatic and starts at Caddy's default of one third of the certificate lifetime remaining (about 30 days before expiry for a 90-day certificate); the ACME Renewal Information (ARI) hint from the CA can only make it earlier. `just release-status` prints each hostname's certificate expiry, read through a loopback handshake with SNI, and warns under 14 days. Certificate state lives in the `caddy-data`/`caddy-config` volumes, so do not delete those volumes.

## 3. Checkout and configuration

1. Clone the repository on the server and check out the commit/tag you will deploy (the checkout supplies the justfile, Compose files, Caddyfile and scripts; the application itself comes from the registry image).
2. Create `/srv/perfume-shop/shared/.env` from the committed, placeholder-only template `deploy/production.env.example` (`cp deploy/production.env.example /srv/perfume-shop/shared/.env && chmod 600 /srv/perfume-shop/shared/.env`), then replace every placeholder with a production value. The template's comments say where each value comes from; it lists every variable the deploy guard, production config validation and the production Compose stack need (a unit test enforces this). Never commit the real file; `DEPLOY_APPROVED` is passed per deploy, not stored in it.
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

## 7. Automatic deployment

Merging to `master` queues a GitHub Deployment; a systemd timer on the VPS deploys the newest one and reports the result back (`.specs/deployment/spec.md`, "Automatic deployment"). GitHub never holds a credential to the VPS. Manual `just deploy`/`just rollback` never call GitHub and need no token.

**Install (once, after `.env`, both registry/GitHub tokens and DNS are in place; the timer is the last step).** The checklist `vps-bootstrap-checklist.md`, section 9, has the exact commands. In short:

1. Put `DEPLOY_STATE_DIR=/srv/perfume-shop/shared/.deploy` in `/srv/perfume-shop/shared/.env`.
2. Create the fine-grained token (this repository only; Deployments read and write, plus the mandatory Metadata read) and store it in `/srv/perfume-shop/shared/github-deployments.token`, mode 600, owner `deploy`. It is read from that file only: never in `.env`, never on a command line, never in the journal.
3. Install the poller as `/srv/perfume-shop/bin/autodeploy` (owner `deploy`) and the two unit files from `ops/systemd/` into `/etc/systemd/system/` with sudo, then `sudo systemctl daemon-reload`. All three come from a release's tools image (`/app/scripts/ops/autodeploy.sh`, `/app/ops/systemd/`).
4. `sudo systemctl enable --now perfume-autodeploy.timer`.

After that each successful automatic deploy replaces `bin/autodeploy` with the new release's copy. The unit files are only changed by you: when a release changes them, `just release-status` prints `WARNING: installed ... differs` with the install command.

**What a tick does.** Every 2 minutes (`OnBootSec=2min`, `OnUnitActiveSec=2min`): retry posting a report GitHub has not accepted yet; stop if paused; take the newest `production` Deployment created by `github-actions[bot]` whose latest status is `queued` and whose SHA is not in `attempted-shas`; mark older queued ones `inactive`; pull `tools:<sha>`, extract the deploy bundle to `releases/<sha>/`; post `in_progress`; run `APP_ENV=production DEPLOY_APPROVED=YES just deploy <sha>` there; read `last-result.env`; record the outcome, then post it. On success the `current` symlink moves, `bin/autodeploy` is refreshed and `just prune-images` runs.

| `last-result.env` outcome | Deployment status | Retried? |
| --- | --- | --- |
| `success` | `success`, `environment_url` `https://<SITE_DOMAIN>` | n/a |
| `aborted-before-switch` at `lock`, `pull-images`, `verify-images`, `backup-status` | back to `queued` ("delayed at <step>; will retry") | yes, next tick |
| `aborted-before-switch` at `migrate`, `seed`, `storage-init` | `failure` ("<step> failed; previous release still serving") | never (SHA added to `attempted-shas`) |
| `reverted` | `failure` ("smoke check failed; reverted to <short sha>") | never |
| `revert-failed` | `failure` ("REVERT FAILED, shop may be down") | never |
| `revert-impossible` | `failure` ("failed, no previous release") | never |
| `guard` | `error` ("host configuration invalid: <message>"); fix `.env`, then deploy by hand or ship a new release | not marked attempted |

A failed GitHub, pull or extraction step before `just deploy` starts leaves the Deployment `queued` and is retried on the next tick. If posting the result fails, the report is kept in `pending-report.json` and posted again on the next tick **before anything else**, without redeploying. `just release-status` shows an unposted report.

**Pause and resume (incident switch).** `just autodeploy-pause` creates `autodeploy.paused`; ticks then deploy nothing (the journal says "paused" once). `just autodeploy-resume` removes it. Pausing does not stop a deploy that is already running.

**Reading the journal.** Everything is in journald under `perfume-autodeploy`; a tick with nothing new logs nothing.

```bash
journalctl -u perfume-autodeploy --since today            # events: candidate, superseded, transient, deploy started/finished, report posted/pending
journalctl -u perfume-autodeploy -f                       # follow a running deploy (includes the full `just deploy` output)
systemctl list-timers perfume-autodeploy.timer            # next and last tick
systemctl status perfume-autodeploy.service
```

Lines starting `WARNING` come from the daily checks (once per UTC day): a certificate with under 14 days left and the GitHub token expiring within 30 days (from GitHub's `github-authentication-token-expiration` response header; renew the token and overwrite the token file, no restart needed). A rejected token (HTTP 401) fails the unit. The log never contains the token, `.env` values or personal data.

To retry a SHA the poller gave up on, fix the cause, remove its line from `/srv/perfume-shop/shared/.deploy/attempted-shas` and queue a new Deployment status `queued` for it (or just ship a new release).

## 8. Not yet verified (do not assume these work)

These can only be proven on the real server and have not been exercised:

- Let's Encrypt issuance and renewal for the three hostnames, and Caddy routing.
- Firewall exposure: only 80/443 reachable externally.
- Pulling from GHCR on the VPS, including package visibility and the read token.
- GlitchTip initialization and DSN wiring.
- Backups: no off-host destination is configured or restore-tested, so no RPO/RTO is claimed.
- The automatic deployment poller is tested against a stub GitHub API, `just` and `docker`; it has not talked to the real GitHub Deployments API, the systemd timer has not run on the VPS and the first queued Deployment from the release workflow has not been observed.
- The deploy dry-run uses stub images. Seed idempotency and the notification outbox are covered by the PostgreSQL integration tests instead (`seed.test.ts`, `notification-outbox.test.ts`); a real deploy has not been run.
- The least-privilege RustFS application identity is provisioned by `storage-init` (section 5) but has not yet been exercised on the VPS.
