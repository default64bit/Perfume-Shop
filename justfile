set dotenv-load := true
set export := true

# Compose stack: `dev` (default) or `prod`. Selected once here so recipes never pass -f flags.
stack := env("STACK", if env("APP_ENV", "") == "production" { "prod" } else { "dev" })
export COMPOSE_FILE := env("DEPLOY_COMPOSE_FILE", "compose.yaml:compose." + stack + ".yaml")

# Show every command and its help text.
default:
    @just --list

# Install dependencies and create/update pnpm-lock.yaml. Commit the lockfile afterward.
install:
    corepack pnpm install

# CI / Docker: reproducible install only; fails if the lockfile is stale or absent.
ci-install:
    corepack pnpm install --frozen-lockfile

# Start local stateful dependencies. App containers can be started separately.
services-up:
    docker compose up -d --wait postgres rustfs

services-down:
    docker compose stop app notification-worker glitchtip caddy postgres rustfs

# Check/create the target DB only if missing; never drops or resets it.
db-ensure:
    docker compose --profile ops run --rm db-ensure

# Explicit setup/repair for self-hosted monitoring; this is not a core-app prerequisite.
monitoring-db-ensure:
    corepack pnpm monitoring:db:ensure

# Monitoring is optional to shop operation. Failure to initialize/start GlitchTip is warning-only.
monitoring-up:
    @docker compose --profile ops run --rm monitoring-db-init && docker compose up -d glitchtip || echo "WARNING: Self-hosted GlitchTip could not be initialized or started; shop operation continues. Check monitoring configuration/logs."

# Report backup-destination readiness without blocking development/CI/deploy.
# In production this runs in the tools image of the current release (the VPS has no Node); elsewhere on the host.
# `tag` selects the release whose tools image runs it (deploy passes the release being deployed); default is the recorded current release.
backup-status tag="":
    #!/usr/bin/env bash
    set -euo pipefail
    if [ "{{stack}}" = "prod" ]; then
      source scripts/ops/release-lib.sh
      export APP_IMAGE_TAG="{{tag}}"
      [ -n "${APP_IMAGE_TAG}" ] || APP_IMAGE_TAG="$(rl_current_sha)"
      if [ -z "${APP_IMAGE_TAG}" ]; then
        echo "WARNING: backup status unavailable: no release is recorded yet, so there is no tools image to run it in. Run it again after the first deploy."
        exit 0
      fi
      docker compose --profile ops run --rm --no-deps -T backup-status
    else
      corepack pnpm backup:status
    fi

# Generate a reviewable migration from the current Drizzle schema. Review the output; this does not apply it.
db-generate name="schema-change":
    docker compose run --rm --no-deps app corepack pnpm exec drizzle-kit generate --name {{name}}

# Check migration-chain consistency without changing the schema.
db-check:
    DATABASE_URL="${DATABASE_URL:-postgres://check:check@localhost:5432/check}" corepack pnpm db:check

# Apply committed pending migrations only. Safe to repeat; not an auto-generation command.
db-migrate:
    docker compose --profile ops run --rm migrate

# Apply versioned idempotent seeds only when needed. Deleted FAQ entries are not recreated on later deploys.
db-seed:
    docker compose --profile ops run --rm seed

# Drizzle types are inferred from schema. Prepare Nuxt generated types and validate them.
db-types:
    docker compose run --rm --no-deps app corepack pnpm db:types

# Idempotent local bootstrap: start services, ensure DB, apply migrations, seed once, and typecheck.
db-prepare:
    just services-up
    just db-ensure
    just db-migrate
    just db-seed
    just db-types
    @echo "Database preparation complete."

# Explicitly local-only. Never run this for staging or production.
db-push-local:
    @if [ "${APP_ENV:-}" != "local" ]; then echo "Refusing db:push unless APP_ENV=local is explicitly set in .env or the environment"; exit 1; fi
    docker compose run --rm --no-deps app corepack pnpm exec drizzle-kit push

# Ensure S3 buckets and the public-read-only media policy (requires RustFS bootstrap credentials).
storage-ensure:
    docker compose --profile ops run --rm storage-init

# One-shot media cleanup: removes uploads nobody attached (older than 24 h) and replaced or removed images; never an
# image that a brand, scent note, perfume image or order line references. Safe to repeat. Scheduling is up to the operator.
# Pass flags through, e.g. `just media-gc --dry-run` or `just media-gc --older-than-hours=48`.
media-gc *args:
    docker compose --profile ops run --rm media-gc corepack pnpm media:gc {{args}}

# Production-like local run: prepared database/storage, then the app and worker from the images of the active stack.
up: db-prepare storage-ensure
    docker compose up -d app notification-worker
    @if [ "${DEV_MONITORING:-}" = "1" ]; then just monitoring-up; else echo "GlitchTip skipped (set DEV_MONITORING=1 in .env to start it)."; fi

# Whole development stack in Docker: idempotent DB/storage preparation, then the Nuxt dev server (HMR) and worker.
dev: db-prepare storage-ensure
    docker compose up -d app notification-worker
    @if [ "${DEV_MONITORING:-}" = "1" ]; then just monitoring-up; else echo "GlitchTip skipped in development (set DEV_MONITORING=1 in .env to start it)."; fi
    @echo "Development app: http://127.0.0.1:${APP_HOST_PORT:-3000}  (just logs app | just shell app | just dev-down)"

# Stop and remove containers; volumes (database, storage, node_modules) are kept.
dev-down:
    docker compose --profile ops --profile edge down

# Follow container logs, optionally for one service.
logs *service:
    docker compose logs -f --tail=200 {{service}}

# Open a shell in a running service container.
shell service="app":
    docker compose exec {{service}} sh

# DESTRUCTIVE, local only: remove containers AND all volumes (database, storage, node_modules).
dev-reset:
    @if [ "${APP_ENV:-}" != "local" ] || [ "{{stack}}" != "dev" ]; then echo "Refusing dev-reset unless APP_ENV=local is set explicitly and the dev stack is selected"; exit 1; fi
    @confirm="${DEV_RESET_CONFIRM:-}"; if [ -z "$confirm" ]; then printf "This deletes ALL local volumes. Type 'perfume-shop' to continue: "; read -r confirm; fi; if [ "$confirm" != "perfume-shop" ]; then echo "Aborted; nothing was removed."; exit 1; fi
    docker compose --profile ops --profile edge down --volumes --remove-orphans

# Quality gates. `predeploy-check` is non-mutating and must never migrate/seed a production DB.
lint:
    corepack pnpm lint

typecheck:
    corepack pnpm typecheck

test:
    corepack pnpm test

test-integration:
    corepack pnpm test:integration

test-e2e:
    corepack pnpm test:e2e

# Throwaway stack for E2E in CI: PostgreSQL and RustFS in Compose, then the database, seed and buckets prepared
# with host Node, so no dev image is built. Reads the environment, e.g. a copy of .env.example.
e2e-prepare:
    just services-up
    corepack pnpm db:ensure
    corepack pnpm db:migrate
    corepack pnpm db:seed
    corepack pnpm storage:init

playwright-install:
    corepack pnpm exec playwright install chromium

# The profile acceptance walkthrough on a freshly created, migrated and seeded throwaway database with its own production build (needs `just services-up`).
# The whole Playwright suite as N isolated shards in parallel (each with its own database and server). Extra
# arguments go to Playwright, e.g. `just test-e2e-sharded 4 -- tests/e2e/admin-*.spec.ts`. Set E2E_POLLING=1 on a
# machine near its inotify limit, and E2E_SERVER=dev to run dev servers instead of production builds.
test-e2e-sharded shards="3" *args:
    corepack pnpm test:e2e:sharded --shards {{shards}} {{ if args == "" { "" } else { "-- " + args } }}

test-e2e-walkthrough:
    bash scripts/e2e/profile-walkthrough.sh

# The `@cross-browser` subset (product dialog open/close, focus return, Back/Forward, the profile navigation, dialogs and drawers, the pill row and a top-up through the mock gateway) in Firefox and WebKit.
test-e2e-cross-browser:
    corepack pnpm exec playwright install firefox webkit
    CROSS_BROWSER=1 corepack pnpm exec playwright test --grep @cross-browser

build:
    corepack pnpm build

# Compose validation tests and the deploy/rollback dry-run (needs Docker).
test-compose:
    corepack pnpm exec vitest run tests/integration/compose-check.test.ts

# Go unit tests of the patched ArvanCloud Caddy module (ops/caddy/arvancloud) in the pinned xcaddy builder image.
test-caddy-module:
    #!/usr/bin/env bash
    set -euo pipefail
    builder="$(grep -E '^caddy:[^@]+-builder@sha256:' ops/caddy/base-images.txt)"
    docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e GOCACHE=/tmp/gocache -e GOPATH=/tmp/gopath \
      -v "$PWD/ops/caddy/arvancloud:/src" -w /src "${builder}" go test ./...

test-deploy-dry-run:
    corepack pnpm exec vitest run tests/integration/deploy-dry-run.test.ts

# Dependency vulnerability audit: fails on any high/critical advisory except the reviewed, currently unfixable ones
# listed under auditConfig in pnpm-workspace.yaml.
audit:
    corepack pnpm audit --audit-level high

# Scan the working tree and git history for committed secrets (runs gitleaks in Docker).
secret-scan:
    docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.28.0 git /repo --config /repo/.gitleaks.toml --redact --no-banner

predeploy-check:
    @if [ "${APP_ENV:-}" = "production" ]; then echo "Run predeploy-check in CI or a non-production checkout, never on the production host"; exit 1; fi
    just backup-status
    just db-check
    just lint
    just typecheck
    just test
    just test-integration
    just build
    just test-e2e
    @echo "Pre-deploy checks passed. No production migrations or seeds were run."

# VPS deploy of a CI-built release: `just deploy <40-char-commit-sha>`. Never builds images on the host.
# Jobs (migrate, seed, storage-init) run before any container is switched; a failure there aborts with the old
# release still running. A failure after the switch reverts app and worker to the previous release. The database
# is never rolled back. Missing external backup configuration is visible but never blocks deployment.
deploy sha:
    #!/usr/bin/env bash
    set -Eeuo pipefail
    source scripts/ops/release-lib.sh
    step="guard"; outcome="guard"
    trap 'echo "DEPLOY FAILED at step: ${step}" >&2' ERR
    trap 'rl_write_result "{{sha}}" "${outcome}" "${step}"' EXIT
    rl_guards "{{sha}}"
    outcome="aborted-before-switch"
    step="lock"; rl_lock
    previous_sha="$(rl_current_sha)"
    export APP_IMAGE_TAG="{{sha}}"
    step="pull images"; docker compose --profile ops ${compose_profiles} pull ${release_image_services}
    step="verify images"; rl_verify_images
    step="backup-status"; just backup-status "{{sha}}"
    step="migrate"; docker compose --profile ops run --rm migrate
    step="seed"; docker compose --profile ops run --rm seed
    step="storage-init"; docker compose --profile ops run --rm storage-init
    step="start release and verify"
    trap - ERR
    if rl_switch "{{sha}}" "${release_services}" \
      && { [ "${DEPLOY_SKIP_MONITORING:-}" = "1" ] || just monitoring-up; } \
      && rl_verify; then
      rl_write_state "{{sha}}" "${previous_sha}"
      outcome="success"; step="done"
      echo "Deployed {{sha}} (previous: ${previous_sha:-none})."
    else
      echo "DEPLOY FAILED at step: ${step}" >&2
      rl_revert "${previous_sha}" && outcome="reverted" || { [ "$?" = 2 ] && outcome="revert-impossible" || outcome="revert-failed"; }
      exit 1
    fi

# Switch app and worker to an already-built release without running migrations or seeds.
rollback sha:
    #!/usr/bin/env bash
    set -Eeuo pipefail
    source scripts/ops/release-lib.sh
    step="guard"
    trap 'echo "ROLLBACK FAILED at step: ${step}" >&2' ERR
    rl_guards "{{sha}}"
    step="lock"; rl_lock
    # Rollback leaves Caddy as it is, so an older release without a caddy image can still be restored.
    release_image_services="${release_image_services% caddy}"
    live_sha="$(rl_current_sha)"
    export APP_IMAGE_TAG="{{sha}}"
    step="pull images"; docker compose --profile ops ${compose_profiles} pull ${release_image_services}
    step="verify images"; rl_verify_images
    step="switch and verify"
    trap - ERR
    if rl_switch "{{sha}}" "${revert_services}" && rl_verify; then
      rl_write_state "{{sha}}" "${live_sha}"
      if [ -n "${live_sha}" ] && [ "${live_sha}" != "{{sha}}" ]; then rl_mark_attempted "${live_sha}"; fi
      echo "Rolled back to {{sha}} (was: ${live_sha:-none}). No migrations or seeds were run."
    else
      echo "ROLLBACK FAILED at step: ${step}" >&2
      rl_revert "${live_sha}" || true
      exit 1
    fi

# Current/previous release, container health, and backup/monitoring warnings.
release-status:
    #!/usr/bin/env bash
    set -uo pipefail
    source scripts/ops/release-lib.sh
    if [ -f "${state_file}" ]; then
      echo "Release state (${state_file}):"; cat "${state_file}"
    else
      echo "No release recorded yet (${state_file} does not exist)."
    fi
    if [ -f "${pause_file}" ]; then echo "Automatic deployment is PAUSED (${pause_file}); run just autodeploy-resume to re-enable it."; fi
    bash scripts/ops/autodeploy-status.sh || true
    docker compose ps || true
    bash scripts/ops/cert-status.sh || true
    just backup-status || true
    if ! docker compose ps --status running --services | grep -qx glitchtip; then
      echo "WARNING: GlitchTip is not running; error tracking is unavailable (the shop is unaffected)."
    fi

# Stop the automatic deployment poller from deploying (an incident switch). Manual deploys still work.
autodeploy-pause:
    #!/usr/bin/env bash
    set -euo pipefail
    source scripts/ops/release-lib.sh
    mkdir -p "${state_dir}" && touch "${pause_file}"
    echo "Automatic deployment paused (${pause_file})."

# Let the automatic deployment poller deploy again.
autodeploy-resume:
    #!/usr/bin/env bash
    set -euo pipefail
    source scripts/ops/release-lib.sh
    rm -f "${pause_file}"
    echo "Automatic deployment resumed."

# Remove release images and release directories that are neither the current nor the previous release. In-use images are never removed.
prune-images:
    #!/usr/bin/env bash
    set -euo pipefail
    source scripts/ops/release-lib.sh
    [ -f "${state_file}" ] || rl_fail "No release recorded in ${state_file}; refusing to prune without knowing which releases to keep"
    keep_current="$(. "${state_file}"; echo "${CURRENT_SHA:-}")"
    keep_previous="$(. "${state_file}"; echo "${PREVIOUS_SHA:-}")"
    [ -n "${keep_current}" ] || rl_fail "State file has no current release; refusing to prune"
    repo="${APP_IMAGE_REPO:-ghcr.io/default64bit/perfume-shop}"
    for image_repo in ${PRUNE_IMAGE_REPOS:-${repo}/app ${repo}/tools}; do
      docker image ls "${image_repo}" --format '{{"{{"}}.Repository}}:{{"{{"}}.Tag}}' | while read -r ref; do
        tag="${ref##*:}"
        if [ "${tag}" = "${keep_current}" ] || [ "${tag}" = "${keep_previous}" ]; then continue; fi
        docker rmi "${ref}" || echo "Skipped ${ref} (in use)"
      done
    done
    # Release directories live as releases/<full-sha>/ next to this one; only that layout is ever touched.
    releases_dir="$(dirname "$(pwd -P)")"
    if [ "$(basename "${releases_dir}")" = "releases" ]; then
      for dir in "${releases_dir}"/*/; do
        name="$(basename "${dir}")"
        [[ "${name}" =~ ^[0-9a-f]{40}$ ]] || continue
        if [ "${name}" = "${keep_current}" ] || [ "${name}" = "${keep_previous}" ] || [ "${dir%/}" = "$(pwd -P)" ]; then continue; fi
        rm -rf -- "${dir}" && echo "Removed release directory ${name}"
      done
    fi

# Validate resolved Compose configuration without starting services.
compose-check:
    corepack pnpm exec node scripts/ops/compose-check.mjs
