# Deployment: Docker development + production, automated with `just`

Triage label when published to the issue tracker: `ready-for-agent`.

## Problem Statement

The repository already has a Dockerfile, `compose.yaml`, a Caddyfile and a first `justfile`, but they do not yet form one coherent, automated workflow:

- Development is only half-containerized: Postgres, RustFS and the notification worker run in Docker, but the Nuxt app runs on the host with `pnpm dev`, so a developer still needs a matching host Node/pnpm toolchain.
- `just deploy` builds images on the VPS, which contradicts ADR-0020 ("build once, deploy the same artifact"), and there is no registry, image-tag scheme or CI workflow to produce that artifact.
- There is no automatic or documented way to go back to the previous release if post-deploy verification fails.
- Development and production share a single `compose.yaml` (loopback port publishing, `local` image tags, ops profiles), so the production stack cannot be reasoned about or validated separately from the development stack.
- Pre-deploy and deploy automation has no automated test, so a broken recipe is discovered on the production host.

## Solution

One Docker-based workflow for both environments, driven only by `just` recipes:

- **Development:** `just dev` brings up the whole stack in Docker (Postgres, RustFS, notification worker and an `app` container running the Nuxt dev server with source bind-mounted and HMR), after idempotently preparing the database and storage. No host Node/pnpm is needed beyond `just` and Docker.
- **CI:** a GitHub Actions workflow runs the same `just` quality gates, then builds the app and tools images once per commit and pushes them to GitHub Container Registry (GHCR), tagged by commit SHA; Caddy runs the stock image mirrored to GHCR with the other base images. On `master` it then queues a GitHub Deployment for that SHA.
- **Production:** `just deploy <sha>` on the VPS pulls the already-built SHA-tagged images (no build on the VPS), runs migrations, seeds and storage initialization as one-shot jobs, switches app, worker and Caddy to the new tag, verifies the release, and automatically reverts app and worker to the previous tag if verification fails. `just rollback <sha>` does the same manually.
- **Automatic deployment (pull-based):** a systemd timer on the VPS discovers the newest queued GitHub Deployment, extracts that release's deploy files from its tools image, runs `just deploy <sha>`, and reports the outcome back as a Deployment status. Merging into `master` is the release; GitHub never holds a credential to the VPS.
- Dev and prod are separate Compose definitions layered on a shared base, each validated by `just compose-check`.

## User Stories

1. As a developer, I want `just dev` to start the entire stack in Docker, so that I do not need Node, pnpm, or Postgres installed on my host.
2. As a developer, I want source edits on my host to hot-reload in the dev `app` container, so that the Docker workflow is not slower to iterate with than running Nuxt locally.
3. As a developer, I want `node_modules` held in a Docker volume, so that host and container platform binaries never clash.
4. As a developer, I want `just dev` to prepare the database (create-if-missing, pending migrations, versioned seeds) and storage buckets before the app starts, so that a fresh clone works with one command.
5. As a developer, I want `just dev` to be safe to run repeatedly, so that it never drops, resets, or re-seeds admin-managed data.
6. As a developer, I want `just dev-down` and a separate explicit `just dev-reset` (volume-destroying, local-only, requires `APP_ENV=local` and a typed confirmation), so that stopping is safe and wiping is deliberate.
7. As a developer, I want `just logs [service]` and `just shell <service>`, so that I can debug containers without remembering Compose flags.
8. As a developer, I want the dev stack to use loopback-only published ports, so that PostgreSQL, RustFS and the RustFS console are never reachable from my network.
9. As a developer, I want dev and production Compose files separated, so that dev conveniences (bind mounts, dev ports, dev target) cannot leak into production.
10. As a developer, I want `just compose-check` to validate the fully resolved dev and prod configurations, so that a broken Compose file is caught before it ships.
11. As a developer, I want `just up` to run the production-like image stack locally (without Caddy/ACME), so that I can smoke-test the runtime image before releasing.
12. As a developer, I want missing required environment variables to fail with a message naming the variable, so that misconfiguration is obvious.
13. As a developer, I want `.env.example` to be the single list of variables for both environments, so that I always know what to set.
14. As a reviewer, I want every PR to run lint, typecheck, unit, integration (fresh Postgres, migrate from scratch), build and E2E through the same `just` recipes developers use, so that CI cannot drift from local behaviour.
15. As a reviewer, I want CI to run `compose-check` and the deployment dry-run test, so that deployment automation is verified on every PR.
16. As a release manager, I want CI to build the app (`runtime`) and tools images exactly once per commit on the main release branch and push them to GHCR tagged with the full commit SHA, so that the artifact that passed CI is the artifact that runs in production.
17. As a release manager, I want images tagged immutably by SHA and never deployed by a floating tag such as `latest`, so that every release is traceable and reversible.
18. As a release manager, I want released versions tagged (`vX.Y.Z`) and mapped to the SHA image, so that a human-readable version points to the exact artifact.
19. As an operator, I want `just deploy <sha>` to refuse to run unless `APP_ENV=production`, `DEPLOY_APPROVED=YES`, real domains, ACME email and HTTPS-matching public URLs are set, so that I cannot deploy a half-configured environment.
20. As an operator, I want deploy to refuse if the requested SHA image is not present in the registry, so that I cannot deploy an unbuilt or unreviewed commit.
21. As an operator, I want deploy to refuse to build images on the VPS, so that only CI-built artifacts run in production.
22. As an operator, I want deploy to print a non-blocking warning when the off-host backup destination is not configured, so that I stay informed without being blocked, and never see backup coverage claimed as active.
23. As an operator, I want deploy to pull images first and only then change anything, so that a registry or network failure leaves production untouched.
24. As an operator, I want migrations to run as a one-shot job before any new app container starts, and the deploy to abort with the old release still running if the migration fails, so that a bad migration never takes the shop down.
25. As an operator, I want versioned seeds and storage initialization to run after migration and before the app switch, so that the new release finds the schema, reference data and buckets it needs.
26. As an operator, I want seeds to never recreate deleted FAQs or overwrite admin edits on any redeploy, so that content decisions persist across releases.
27. As an operator, I want the new app and worker containers started only after jobs succeed, and Caddy started or updated last, so that no traffic reaches an unready release.
28. As an operator, I want deploy to wait for the app container health check and then run the smoke verification (liveness, readiness including database and private-bucket access, public storefront), so that "deployed" means "serving".
29. As an operator, I want a failed verification to automatically restart app and worker on the previous SHA tag and re-verify, so that a bad release is reverted within minutes without manual action.
30. As an operator, I want the automatic revert to leave the database untouched, so that rollback never requires a destructive schema change (expand/contract migrations).
31. As an operator, I want `just rollback <sha>` to switch app and worker to any previously deployed SHA still available locally or in the registry, so that I can revert manually later.
32. As an operator, I want the currently deployed and previously deployed SHAs recorded on the host in a small release-state file, so that rollback and status do not depend on memory.
33. As an operator, I want `just release-status` to print the current/previous SHA, container health, and backup/monitoring warnings, so that I can see state at a glance.
34. As an operator, I want a failed deploy to exit non-zero with the failing step named, so that wrapper automation and humans both notice.
35. As an operator, I want two concurrent deploys to be refused via a host lock, so that overlapping releases cannot interleave migrations.
36. As an operator, I want a failed or skipped GlitchTip start to produce only a warning, so that monitoring problems never block the shop.
37. As an operator, I want unused old images pruned by a separate `just prune-images` that always keeps the current and previous release, so that disk usage is managed without breaking rollback.
38. As an operator, I want Caddy to keep its certificate and account data in persistent volumes across redeploys, so that Let's Encrypt rate limits are not hit and renewal is automatic.
39. As an operator, I want PostgreSQL, RustFS S3, the RustFS console and the GlitchTip direct port reachable only on loopback or the internal network in production, so that only Caddy exposes ports 80/443.
40. As an operator, I want production secrets read from a server-provisioned `.env`/secret file that is never baked into an image or committed, so that credentials stay off the registry and repository.
41. As an operator, I want RustFS root credentials confined to the RustFS and storage-init services and never passed to the app, worker or migrate services, so that a compromised app cannot administer storage.
42. As an operator, I want Docker `json-file` log rotation on every service in both environments, so that logs cannot fill the disk.
43. As a security reviewer, I want the production app image to contain only the compiled `.output` and run as a non-root user, so that the runtime attack surface stays minimal.
44. As a security reviewer, I want CI registry credentials scoped to package write on this repository and the VPS credential scoped to package read, so that least privilege applies to both ends.
45. As a security reviewer, I want CI to run dependency audit and secret scanning, so that vulnerable packages and leaked secrets are caught before images are published.
46. As a maintainer, I want deployment documentation to describe the exact first-time VPS bootstrap (Docker install, firewall, DNS, `.env`, registry login, first deploy), so that a new server can be stood up from the repo alone.
47. As a maintainer, I want one automated test that exercises `deploy` and `rollback` against a disposable local Compose project, so that ordering, abort-on-failure and revert behaviour are proven before touching production.
48. As a maintainer, I want existing specs, ADR-0020 and the architecture doc updated to match the new flow, so that documentation does not contradict the automation.
49. As the owner, I want every `master` push whose CI and image publish succeed to be deployed to production without a human step, so that merging is releasing.
50. As the owner, I want the VPS to pull releases rather than GitHub pushing to it, so that no CI system holds a credential to the production server.
51. As the owner, I want each release's outcome (deploying, deployed, failed and reverted, revert failed) shown on its commit in GitHub, so that I can see production state without SSH.
52. As an operator, I want a release that failed from the migration step onward never to be retried automatically, while network or registry hiccups only delay a deploy, so that a bad release cannot loop and an outage cannot lose one.
53. As an operator, I want only the newest waiting release deployed when several land at once, so that intermediate releases are not rolled through one by one.
54. As an operator, I want a manual rollback to stop the automation from redeploying the release I rolled back from, and a pause switch for incidents, so that automation never fights a human.
55. As an operator, I want the deploy files on the server (justfile, Compose files, Caddyfile, scripts) taken from the release's own image, so that infrastructure files always match the image they deploy.
56. As an operator, I want certificates issued and renewed without any DNS-provider API key, so that HTTPS never depends on a third-party API being reachable or correctly permissioned (owner decision 2026-11-07: every hostname points directly at the VPS, ArvanCloud CDN proxy off).
57. As a security reviewer, I want the app to see the real visitor IP and never a client-supplied `X-Forwarded-For`, so that OTP and contact rate limits cannot be bypassed.
58. As an operator, I want certificates renewed early and warnings when one nears expiry, so that renewals survive Iran's international-link outages.

## Implementation Decisions

### Environments and Compose layout
- A shared base Compose definition holds service topology common to all environments (`postgres`, `rustfs`, `app`, `notification-worker`, one-shot `migrate`/`seed`/`storage-init`/`monitoring-db-init`, `glitchtip`, `caddy`). Environment-specific differences live in overlay files: a **dev** overlay (app uses the dev build target with bind-mounted source, a named `node_modules` volume, HMR port, loopback published ports, local/dev images) and a **prod** overlay (images referenced by registry name and `APP_IMAGE_TAG` SHA, no bind mounts, no `build:` sections, no published database/S3 ports beyond loopback, Caddy `edge` profile).
- The `justfile` selects overlays through a single variable so that every recipe uses the same file set per environment; users never type `-f` flags.
- Local use of the production overlay (`just up`) omits Caddy and ACME and uses locally built tags.
- Compose images stay pinned to explicit versions (no floating `latest`); version bumps are deliberate edits.

### Dockerfile
- Add a `dev` target (Node 24, pnpm via corepack, runs the Nuxt dev server bound to all interfaces for container access, HMR configured to work through Docker networking). The existing `build`, `tools`, `runtime` targets are retained; `runtime` keeps `.output` only, non-root, built once in CI.
- `tools` target stays the image for migrate, seed, storage-init, monitoring-db-init and the notification worker; in production it is pulled from the registry, not built on the host.
- The release image build receives the public commit SHA as the `GITHUB_SHA` build arg (not a secret, and not baked into the runtime environment). `nuxt build` then emits client bundles under `/_nuxt/<40-hex-sha>/`. Nitro serves `/_nuxt/**` as `public, max-age=31536000, immutable`, and a chunk filename can be reused with different bytes across commits; a browser holding the old body fails the SRI check and the app shows a 500. A per-commit directory makes that URL change on every release. A build with no full lowercase SHA (local, dev) keeps `/_nuxt/`. The arg is declared after `pnpm install` so the dependency layer stays cached.

### CI (GitHub Actions)
- On pull requests: install with frozen lockfile, run the same `just` quality gates (`lint`, `typecheck`, `test`, `test-integration` against a Postgres service container including migrate-from-scratch, `db-check`, `build`, `test-e2e` for UI/API changes — currently omitted, see decision log "E2E out of CI"), `compose-check`, the deployment dry-run test, dependency audit and secret scanning. Missing backup-destination configuration must not fail CI.
- On the release branch (and version tags): after the gates pass, ensure the pinned base images are present in GHCR (see "Registry and images"), build `runtime` and `tools` images once and push them to GHCR tagged with the full commit SHA; version tags add a `vX.Y.Z` alias to the same digests. Cached layers and a cached pnpm store are used.
- **Manual release (owner exception).** The workflow can also be started by hand (`workflow_dispatch`) with `runner` (`ubuntu-24.04` default, or `self-hosted`) and `skip_ci` (default false). Used when GitHub-hosted Actions minutes are exhausted. Rules: (1) `skip_ci` takes effect only on `master`; on any other ref CI runs. (2) `publish` and `deploy` need `ci` to have succeeded **or been skipped by this input**; a failed or cancelled CI blocks. (3) The base-image mirror checks, the app and tools builds, the SHA-only tags and the existing-image shortcut apply to either runner. (4) A manual `master` run creates the same queued `production` Deployment, from the workflow's own token. (5) A self-hosted run does not write the GitHub Actions layer cache (`cache-to`), so a slow uplink only carries the images themselves; layers already in GHCR are not re-uploaded. (6) A `skip_ci` release is not gated by CI; record why in the run or the decision log. Self-hosted runners are temporary and removed when hosted minutes return.
- As the workflow's last job, and only for `master` pushes or manual `master` runs (never for a `vX.Y.Z` tag run), create the GitHub Deployment that releases the SHA (see "Automatic deployment"). CI never contacts the VPS. The `DEPLOY_APPROVED=YES` guard stays; the automation sets it only for a SHA taken from that Deployment.

### Production deploy recipe (`just deploy <sha>`)
Ordered, fail-fast steps; the failing step is named in the error:
1. Guard: `APP_ENV=production`, `DEPLOY_APPROVED=YES`, host deploy lock acquired, required env present, real (non-placeholder) `SITE_DOMAIN`/`MEDIA_DOMAIN`/`ERRORS_DOMAIN`/`ACME_EMAIL`, `NUXT_PUBLIC_SITE_URL` and `NUXT_PUBLIC_MEDIA_BASE_URL` matching HTTPS domains, not run as a context that could build images.
2. Non-blocking `backup-status` warning.
3. Resolve and record previous SHA (from the release-state file); pull the target SHA images for app and tools. Registry or missing-tag failure aborts with nothing changed. A release image already on the host is not pulled again: every release image is immutable (a commit-SHA tag or a digest pin), and skipping it keeps an intermittent GHCR "not found" for an image it holds (seen on the VPS 2026-11-08/09) from delaying a deploy that needs nothing new from it.
4. Run `migrate`, then `seed`, then `storage-init` as one-shot jobs using the target tools image. Any failure aborts; the previous release keeps running; the DB is never rolled back.
5. Update `app` and `notification-worker` to the target tag; wait for the app health check; then bring up/update Caddy (`edge` profile).
6. Best-effort monitoring DB init and GlitchTip start (warning-only).
7. Run the deployment smoke verification (liveness, readiness with database and private-bucket access, public storefront).
8. On success write the new current/previous SHAs to the release-state file and release the lock. On any failure from step 5 onward, **automatically revert app and worker to the previous SHA**, using the previous release's own directory (`releases/<previous-sha>/`) when it exists and the current files otherwise, re-run verification, report the outcome (reverted ok / revert also failed), and exit non-zero. Caddy and data services are not changed by a revert.
9. Always write a machine-readable result file `<state dir>/last-result.env` with `SHA`, `OUTCOME` (`success` | `guard` | `aborted-before-switch` | `reverted` | `revert-failed` | `revert-impossible`) and `STEP`, so wrapper automation never parses output text.

### Rollback, status and housekeeping
- `just rollback <sha>`: guarded like deploy (production + approval), switches app and worker to the given SHA without running migrations/seeds, re-verifies, updates the release-state file, and adds the SHA it leaves to the automation's attempted list.
- `just release-status`: current/previous SHA, container health, backup and monitoring warnings.
- `just prune-images`: removes unused images and release directories, always retaining the current and previous release SHAs.
- `just release-status` also shows each hostname's certificate expiry (warning under 14 days), a pending/paused automation state, token expiry within 30 days, a staging ACME override, and installed systemd units that differ from the current release's copies.
- Release state is a small host-local file under the deployment directory; it is not committed and is not a source of truth for schema state.

### Registry and images
- Release images `app` and `tools` come straight from `ghcr.io/default64bit/perfume-shop/…:<full-sha>`, pulled by the `deploy` user with a classic `read:packages`-only token (1-year expiry, `/srv/perfume-shop/.docker/config.json`, mode 600). Packages stay private. Contingency, not built: if GHCR becomes unreachable from the VPS, CI also pushes each release to a private Iranian registry and `APP_IMAGE_REPO` switches to it.
- CI mirrors the pinned base images (`postgres`, `rustfs`, `glitchtip`, and stock `caddy`) unchanged to `ghcr.io/default64bit/perfume-shop/base/<name>:<tag>`. The production overlay pulls only from GHCR, using the same digests as the upstream pins.
- GIVEN a GHCR mirror tag resolves to the pinned digest, WHEN a release runs, THEN CI reuses it without accessing the upstream image. If CI cannot confirm a match, it attempts to copy the pinned upstream image and requires the destination digest to match before publishing the release. An upstream read denial fails the copy without a GHCR push retry.
- The VPS Docker daemon sets `"registry-mirrors": ["https://docker.arvancloud.ir"]` and `"live-restore": true`. Docker Engine and Compose come from Ubuntu's `docker.io` and `docker-compose-v2` packages, patched by unattended-upgrades.
- The VPS clamps the TCP MSS of forwarded (Docker) connections to the path MTU (`ops/systemd/mss-clamp.service`; uplink MTU 1400, Docker bridges 1500). Acceptance: HTTPS to every hostname answers from outside Iran (owner report and check-host.net, 2026-11-07).
- The host needs Docker + Compose, `flock`, `curl`, `jq` and `just` 1.43.0 (release binary, SHA-256 verified). No Node and no git: `verify-deployment.mjs` and `backup-status.mjs` run in the tools image via `docker compose run --rm`.
- Acceptance: on the VPS, `deploy` pulls `app:<sha>`, `tools:<sha>` and the pinned `base/caddy` image from GHCR with the read token (proven by the first real release).

### Automatic deployment
- **Release pointer.** The release workflow's last job (after CI, the base-image copy and all three pushes succeed; `deployments: write`) creates a GitHub Deployment: environment `production`, `ref` = full SHA, `required_contexts: []`, `auto_merge: false`, first status `queued`. Only `master` push runs and manual (`workflow_dispatch`) runs on `master` do this.
- **Poller.** `scripts/ops/autodeploy.sh` (bash, `curl`, `jq`), installed as `/srv/perfume-shop/bin/autodeploy` (owned by `deploy`), run by `perfume-autodeploy.service` (`Type=oneshot`, `User=deploy`, `TimeoutStartSec=30min`, `SyslogIdentifier=perfume-autodeploy`) from `perfume-autodeploy.timer` (`OnBootSec=2min`, `OnUnitActiveSec=2min`). The unit files live in `ops/systemd/` and are installed with sudo by the admin account; after each successful deploy the poller replaces its own installed copy with the new release's. Each tick:
  1. Exit quietly if the pause flag is set (log "paused" once) or nothing is new. Retry posting any recorded outcome GitHub has not yet accepted.
  2. List `production` Deployments newest first. A candidate has `queued` as its latest status, was created by `github-actions[bot]`, and is not on the local attempted list. Take the newest; mark older queued ones `inactive` ("superseded by <short sha>").
  3. Pull `tools:<sha>` and extract the deploy bundle (`justfile`, `compose*.yaml`, `Caddyfile`, `scripts/`, `ops/`) with `docker create`/`docker cp` into `/srv/perfume-shop/releases/<sha>/`; link `.env` to `/srv/perfume-shop/shared/.env`; use `DEPLOY_STATE_DIR=/srv/perfume-shop/shared/.deploy`. Compose's project name is pinned (`perfume-shop`), so volumes do not depend on the directory.
  4. Post `in_progress`, then run `APP_ENV=production DEPLOY_APPROVED=YES just deploy <sha>` from the release directory.
  5. Read `last-result.env`, record the outcome locally first, then post it. On success move the `current` symlink, refresh the installed poller, and run `just prune-images`.
- **Outcome mapping.**
  - Transient, retried next tick, nothing marked: GitHub unreachable, pull or image verification failed, deploy lock busy, bundle extraction failed (`aborted-before-switch` before `migrate`).
  - `failure`, SHA added to the attempted list and never retried: any failure from `migrate` onward (`aborted-before-switch` at migrate/seed/storage-init, `reverted`, `revert-failed`, `revert-impossible`). Descriptions such as "migrate failed; previous release still serving", "smoke check failed; reverted to <short sha>", "REVERT FAILED, shop may be down", "failed, no previous release".
  - `error`, not marked attempted: `guard` ("host configuration invalid: <guard message>").
  - `success`: `environment_url` is `https://<SITE_DOMAIN>`.
  - Descriptions are at most 140 characters and never contain secrets.
- **Manual paths.** `just deploy` and `just rollback` run by hand never call GitHub and need no token; `just release-status` on the host is the source of truth for what is live. `just autodeploy-pause` and `just autodeploy-resume` toggle the pause flag.
- **Credential.** One fine-grained personal access token restricted to this repository with Deployments read/write (plus the mandatory Metadata read), in `/srv/perfume-shop/shared/github-deployments.token` (mode 600, owner `deploy`), never in `.env` and never on a command line. The poller and `release-status` warn within 30 days of its expiry (GitHub's `github-authentication-token-expiration` response header).
- **First deploy and readiness.** The first release deploys automatically; a failure reports "failed, no previous release". Enabling the timer is the last bootstrap step, after `.env`, both tokens and DNS are in place.
- **Daily checks.** Once a day the poller logs warnings for: a certificate with less than 14 days left and token expiry.
- **Logging.** journald only. A tick with nothing new logs nothing; otherwise one line per event (candidate, superseded, transient failure and step, deploy start and result, report posted or pending), plus the full `just deploy` output. Deploy output contains no secrets or personal data: no token, no `.env` values, no admin phone from the seed.

### Edge: Caddy, certificates and the CDN
- Hostnames: `SITE_DOMAIN` (`peydaperfume.com`), `www.{$SITE_DOMAIN}` (derived; its own certificate; `redir ... 308`, not `permanent`, which is 301, to `https://{$SITE_DOMAIN}{uri}`; `SITE_DOMAIN` must not itself start with `www.`), `MEDIA_DOMAIN`, `ERRORS_DOMAIN`. DNS is on ArvanCloud. Every hostname MUST resolve directly to the VPS with the Arvan CDN proxy off (owner decision 2026-11-07); proxying a hostname again is a spec change.
- **Certificates.** Caddy's own ACME challenges, HTTP-01 (port 80) and TLS-ALPN-01 (port 443), for every hostname; no DNS provider module or API key is used, so ports 80/443 MUST be reachable from the CA's validation servers. Caddy is the stock 2.10.2 image with no plugins, pinned by digest in `ops/caddy/base-images.txt` and mirrored to `ghcr.io/default64bit/perfume-shop/base/caddy` (no CI-built Caddy image). Let's Encrypt is the only issuer: the global `acme_ca {$CADDY_ACME_CA}` (Compose default: the production directory) replaces Caddy's default Let's Encrypt + ZeroSSL pair, and an empty value fails to parse rather than falling back to them. Renewal timing: the Caddyfile in Caddy 2.10.2 has no `renewal_window_ratio` option (verified: it is JSON-only), so Caddy's default of one third of the lifetime remaining applies (about day 60 of 90) and ARI cannot postpone it (certmagic 0.24.0 renews when either the ARI-selected time or the ratio window is reached); renewing at half of the lifetime would need a JSON config or a small adapter wrapper and is an open owner question in the decision log. `CADDY_ACME_CA` in `.env` selects Let's Encrypt staging (and only it) for the first issuance; it is removed once staging succeeds.
- **Client IP.** No proxy is trusted (no `trusted_proxies`, no `client_ip_headers`): `{client_ip}` is the TCP peer, and every `reverse_proxy` sets `header_up X-Forwarded-For {client_ip}`, replacing any client-supplied value. The app's leftmost-`X-Forwarded-For` read is then the real visitor.
- **CDN proxy.** Not used: every hostname is DNS-only. Reintroducing the proxy needs a spec change that settles the certificate challenge behind the CDN, origin-certificate verification, which proxy ranges to trust for the client IP, HTML caching and the WAF body limit.

### Development recipes
- `just dev`: idempotent `db-prepare`, `storage-ensure`, then start the dev stack including the containerized `app`, with best-effort monitoring start. `just dev-down` stops; `just dev-reset` is the only volume-destroying command, local-only with confirmation. `just logs`, `just shell` are convenience wrappers.
- `just db-prepare` retains its contract: idempotent, stops on first failure, never drops/resets, never generates unreviewed migrations. Where it needs Node it runs the tools container so no host toolchain is required.
- `just predeploy-check` stays non-mutating and refuses `APP_ENV=production`; it is the same set of gates CI runs.
- The current `package.json` scripts that start Docker (`db:up`, `db:setup`) are removed or redirected so Compose is orchestrated only from `justfile` ("package scripts perform atomic commands, `justfile` sequences them").

### Configuration and secrets
- `.env.example` remains the only variable catalogue and contains placeholders only. Production values live in a server-provisioned env file; nothing secret enters images, the repository, or CI logs. The registry pull credential on the VPS is a read-only token.
- Compose interpolation uses `:?` required-variable errors with the variable name for anything with no safe default.

### Documentation and decision records
- Update ADR-0020 (deployment order: images come from CI/GHCR, not built on the VPS; automatic revert of app/worker), `docs/architecture/local-development-deployment.md` (dev container, overlay layout, release-state file), and add deployment bootstrap documentation covering first-time VPS setup. Record the decisions below in the decision log.

### Confirmed decisions from the product owner (this spec)
- Development runs the app inside Docker with HMR (no host-pnpm path required).
- Production images are built in CI and pulled from a registry; no builds on the VPS.
- A failed post-deploy verification triggers an automatic revert of app and worker images, plus a manual `just rollback`.
- Deployment is automatic and pull-based, every hostname works in either CDN proxy mode, and the SMS vendor is Kavenegar (wayfinder map #381, confirmed 2026-11-02 to 2026-11-03; see the decision log).

### Assumptions (unconfirmed; owner may change)
- Registry is GHCR (now confirmed); one production environment on a single VPS (Hostiran, Mashhad); a separate staging environment is not built in v1 but the overlay structure must not prevent adding one.
- Brief app restart during the container switch is acceptable (no blue/green zero-downtime in v1).
- The release branch is the repository's main branch (`master`); release tags use `vX.Y.Z`.

## Testing Decisions

- A good test exercises observable outcomes of the `just` command surface (which containers are running, which exit code, which image tags are active, what the smoke check reports, what the database contains) and never asserts on the internals or text of a recipe.
- **Single seam: the `justfile` command surface**, tested at the highest level:
  1. `just compose-check` resolves dev and prod configurations and fails on missing required variables, floating `latest` tags, public publishing of PostgreSQL/RustFS ports, or `build:` sections in the prod overlay.
  2. A scripted dry-run of `deploy` and `rollback` against a disposable local Compose project (unique project name, fake domains, no Caddy/ACME, locally built images standing in for registry pulls) asserting: guard failures leave nothing started; a failing migration aborts and the old release keeps serving; a failing smoke check triggers auto-revert to the previous tag and a non-zero exit; a successful deploy updates the release-state file; a second concurrent deploy is refused; seeds do not recreate a deleted FAQ on redeploy; rollback switches tags without running migrations.
  3. The existing deployment smoke script (liveness, readiness, public storefront) remains the verification primitive and is exercised by the dry-run.
  4. The dry-run asserts the `last-result.env` outcome for each path (guard, aborted before switch, reverted, revert impossible, success) and that the revert uses the previous release directory.
  5. The poller is tested against a stub GitHub API and a stub `just deploy`: candidate selection (newest queued, creator check, attempted list, superseded marked inactive), the outcome-to-status mapping, the transient/permanent split, report retry after a GitHub outage, pause, and that the token never appears in output.
  6. A Caddy test proves a client-supplied `X-Forwarded-For` never reaches the app, with and without a trusted proxy in front.
- Prior art: the existing deployment smoke script, the real-PostgreSQL integration tests gated by a disposable `TEST_DATABASE_ADMIN_URL`, and the Vitest integration setup. The dry-run lives with integration tests and is skipped (reported as skipped, not passed) when Docker is unavailable.
- CI runs the same `compose-check` and dry-run on every PR. Real-VPS items (DNS, Let's Encrypt issuance/renewal, firewall exposure, registry pull from the VPS) are operational verification tasks, not automated tests, and must be reported as unverified until performed on the target host.

## Out of Scope

- SMS behaviour (the Kavenegar adapter is specified in `.specs/notifications/spec.md`; its env slots and VPS smoke test are part of the production bootstrap).
- Off-host backup implementation (pgBackRest/PITR, restore drills); only the existing non-blocking `backup-status` warning is retained.
- A separate staging environment, per-PR preview environments, blue/green or rolling zero-downtime deploys, Kubernetes, multi-host orchestration.
- Push-based deploys (CI or a self-hosted runner reaching the VPS), ChatOps, GitOps tooling; Telegram on the deploy path.
- Database rollback or down-migrations (rollback is application-image only; schema changes follow expand/contract).
- GlitchTip project/DSN bootstrap inside the automation (remains a documented one-time manual step).
- Changing application business behaviour, payments, or notification logic.
- Terraform/Ansible provisioning of the VPS; the first-time bootstrap is documented, not automated.

## Further Notes

- Published as GitHub issue #1; its build slices are its sub-issues. The 2026-11-03 additions (automatic deployment, registry and images, edge) come from wayfinder map #381.
- This spec changes ADR-0020's "build" step (builds happen in CI, not on the VPS) and the `docs/architecture/local-development-deployment.md` "just deploy builds selected commit images" statement; both must be edited as part of the work. Per AGENTS.md precedence, record the change in `.specs/decision-log.md`.
- Existing compose has `app` publishing `127.0.0.1:3000`, loopback `postgres`/`rustfs` ports, and Caddy on 80/443/UDP 443; keep these exposure rules.
- Verification honesty: Compose validation, image builds, registry push/pull, dry-run and VPS steps must only be reported as passed when actually executed.

## Payment gateway switches

Changing `NUXT_PAYMENT_PROVIDER` (`zarinpal` or `zibal`) affects only payments with no recorded attempt. Keep the original gateway credentials available server-side through settlement or expiry, completion of in-flight verification, and accounting for outstanding links. Apply the same rule during rollback. Missing credentials block a continuation and uncertain receipts require individual reconciliation.

When `NUXT_PAYMENT_PROVIDER=zibal` in production, runtime config validation MUST require a non-blank opaque `NUXT_ZIBAL_MERCHANT_ID`, refuse the public test merchant id (`zibal`), validate optional `NUXT_ZIBAL_MAX_AMOUNT_TOMAN` (integer Toman within `1,000–100,000,000`; blank defaults to `100,000,000`) and `NUXT_ZIBAL_TIMEOUT_MS` (`1,000–60,000`), and MUST NOT require unused Zarinpal credentials solely to start Zibal. Before enabling live Zibal traffic, operators verify merchant activation, actual terminal ceiling, registered HTTPS callback domain (`/api/v1/payments/callback/zibal`), any egress IP restrictions, registered-domain `Referer` behavior, and a separate non-production walkthrough with the public test merchant.
