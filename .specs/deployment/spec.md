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
- **CI:** a GitHub Actions workflow runs the same `just` quality gates, then builds the app and tools images once per commit and pushes them to GitHub Container Registry (GHCR), tagged by commit SHA.
- **Production:** `just deploy <sha>` on the VPS pulls the already-built SHA-tagged images (no build on the VPS), runs migrations, seeds and storage initialization as one-shot jobs, switches app, worker and Caddy to the new tag, verifies the release, and automatically reverts app and worker to the previous tag if verification fails. `just rollback <sha>` does the same manually.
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

## Implementation Decisions

### Environments and Compose layout
- A shared base Compose definition holds service topology common to all environments (`postgres`, `rustfs`, `app`, `notification-worker`, one-shot `migrate`/`seed`/`storage-init`/`monitoring-db-init`, `glitchtip`, `caddy`). Environment-specific differences live in overlay files: a **dev** overlay (app uses the dev build target with bind-mounted source, a named `node_modules` volume, HMR port, loopback published ports, local/dev images) and a **prod** overlay (images referenced by registry name and `APP_IMAGE_TAG` SHA, no bind mounts, no `build:` sections, no published database/S3 ports beyond loopback, Caddy `edge` profile).
- The `justfile` selects overlays through a single variable so that every recipe uses the same file set per environment; users never type `-f` flags.
- Local use of the production overlay (`just up`) omits Caddy and ACME and uses locally built tags.
- Compose images stay pinned to explicit versions (no floating `latest`); version bumps are deliberate edits.

### Dockerfile
- Add a `dev` target (Node 24, pnpm via corepack, runs the Nuxt dev server bound to all interfaces for container access, HMR configured to work through Docker networking). The existing `build`, `tools`, `runtime` targets are retained; `runtime` keeps `.output` only, non-root, built once in CI.
- `tools` target stays the image for migrate, seed, storage-init, monitoring-db-init and the notification worker; in production it is pulled from the registry, not built on the host.

### CI (GitHub Actions)
- On pull requests: install with frozen lockfile, run the same `just` quality gates (`lint`, `typecheck`, `test`, `test-integration` against a Postgres service container including migrate-from-scratch, `db-check`, `build`, `test-e2e` for UI/API changes), `compose-check`, the deployment dry-run test, dependency audit and secret scanning. Missing backup-destination configuration must not fail CI.
- On the release branch (and version tags): after the gates pass, build `runtime` and `tools` images once and push them to GHCR tagged with the full commit SHA; version tags add a `vX.Y.Z` alias to the same digest. Cached layers and a cached pnpm store are used.
- Deployment itself is not triggered by CI in v1; the operator runs `just deploy <sha>` on the VPS (the explicit `DEPLOY_APPROVED=YES` gate is retained as the human approval point).

### Production deploy recipe (`just deploy <sha>`)
Ordered, fail-fast steps; the failing step is named in the error:
1. Guard: `APP_ENV=production`, `DEPLOY_APPROVED=YES`, host deploy lock acquired, required env present, real (non-placeholder) `SITE_DOMAIN`/`MEDIA_DOMAIN`/`ERRORS_DOMAIN`/`ACME_EMAIL`, `NUXT_PUBLIC_SITE_URL` and `NUXT_PUBLIC_MEDIA_BASE_URL` matching HTTPS domains, not run as a context that could build images.
2. Non-blocking `backup-status` warning.
3. Resolve and record previous SHA (from the release-state file); pull the target SHA images for app and tools. Registry or missing-tag failure aborts with nothing changed.
4. Run `migrate`, then `seed`, then `storage-init` as one-shot jobs using the target tools image. Any failure aborts; the previous release keeps running; the DB is never rolled back.
5. Update `app` and `notification-worker` to the target tag; wait for the app health check; then bring up/update Caddy (`edge` profile).
6. Best-effort monitoring DB init and GlitchTip start (warning-only).
7. Run the deployment smoke verification (liveness, readiness with database and private-bucket access, public storefront).
8. On success write the new current/previous SHAs to the release-state file and release the lock. On any failure from step 5 onward, **automatically revert app and worker to the previous SHA**, re-run verification, report the outcome (reverted ok / revert also failed), and exit non-zero. Caddy and data services are not changed by a revert.

### Rollback, status and housekeeping
- `just rollback <sha>`: guarded like deploy (production + approval), switches app and worker to the given SHA without running migrations/seeds, re-verifies, updates the release-state file.
- `just release-status`: current/previous SHA, container health, backup and monitoring warnings.
- `just prune-images`: removes unused images, always retaining the current and previous release SHAs.
- Release state is a small host-local file under the deployment directory; it is not committed and is not a source of truth for schema state.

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

### Assumptions (unconfirmed; owner may change)
- Registry is GHCR (matches the GitHub-hosted repo); one production environment on a single VPS; a separate staging environment is not built in v1 but the overlay structure must not prevent adding one.
- Brief app restart during the container switch is acceptable (no blue/green zero-downtime in v1).
- The release branch is the repository's main branch (`master`); release tags use `vX.Y.Z`.

## Testing Decisions

- A good test exercises observable outcomes of the `just` command surface (which containers are running, which exit code, which image tags are active, what the smoke check reports, what the database contains) and never asserts on the internals or text of a recipe.
- **Single seam: the `justfile` command surface**, tested at the highest level:
  1. `just compose-check` resolves dev and prod configurations and fails on missing required variables, floating `latest` tags, public publishing of PostgreSQL/RustFS ports, or `build:` sections in the prod overlay.
  2. A scripted dry-run of `deploy` and `rollback` against a disposable local Compose project (unique project name, fake domains, no Caddy/ACME, locally built images standing in for registry pulls) asserting: guard failures leave nothing started; a failing migration aborts and the old release keeps serving; a failing smoke check triggers auto-revert to the previous tag and a non-zero exit; a successful deploy updates the release-state file; a second concurrent deploy is refused; seeds do not recreate a deleted FAQ on redeploy; rollback switches tags without running migrations.
  3. The existing deployment smoke script (liveness, readiness, public storefront) remains the verification primitive and is exercised by the dry-run.
- Prior art: the existing deployment smoke script, the real-PostgreSQL integration tests gated by a disposable `TEST_DATABASE_ADMIN_URL`, and the Vitest integration setup. The dry-run lives with integration tests and is skipped (reported as skipped, not passed) when Docker is unavailable.
- CI runs the same `compose-check` and dry-run on every PR. Real-VPS items (DNS, Let's Encrypt issuance/renewal, firewall exposure, registry pull from the VPS) are operational verification tasks, not automated tests, and must be reported as unverified until performed on the target host.

## Out of Scope

- Choosing or configuring an SMS provider (production release remains blocked on that decision per ADR-0020; this spec does not change it).
- Off-host backup implementation (pgBackRest/PITR, restore drills); only the existing non-blocking `backup-status` warning is retained.
- A separate staging environment, per-PR preview environments, blue/green or rolling zero-downtime deploys, Kubernetes, multi-host orchestration.
- Automatic deploy triggered by CI, ChatOps, or self-hosted runners; GitOps tooling.
- Database rollback or down-migrations (rollback is application-image only; schema changes follow expand/contract).
- GlitchTip project/DSN bootstrap inside the automation (remains a documented one-time manual step).
- Changing application business behaviour, payments, or notification logic.
- Terraform/Ansible provisioning of the VPS; the first-time bootstrap is documented, not automated.

## Further Notes

- `gh` (GitHub CLI) was not installed in the authoring environment, so this spec was saved as a file rather than created as a GitHub issue. To publish: `gh issue create --title "Docker dev + production deployment automation with just" --label ready-for-agent --body-file .specs/deployment/spec.md`.
- This spec changes ADR-0020's "build" step (builds happen in CI, not on the VPS) and the `docs/architecture/local-development-deployment.md` "just deploy builds selected commit images" statement; both must be edited as part of the work. Per AGENTS.md precedence, record the change in `.specs/decision-log.md`.
- Existing compose has `app` publishing `127.0.0.1:3000`, loopback `postgres`/`rustfs` ports, and Caddy on 80/443/UDP 443; keep these exposure rules.
- Verification honesty: Compose validation, image builds, registry push/pull, dry-run and VPS steps must only be reported as passed when actually executed.
