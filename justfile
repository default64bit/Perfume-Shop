set dotenv-load := true
set export := true

# Compose stack: `dev` (default) or `prod`. Selected once here so recipes never pass -f flags.
stack := env("STACK", if env("APP_ENV", "") == "production" { "prod" } else { "dev" })
export COMPOSE_FILE := "compose.yaml:compose." + stack + ".yaml"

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
backup-status:
    corepack pnpm backup:status

# Generate a reviewable migration from the current Drizzle schema. Review the output; this does not apply it.
db-generate name="schema-change":
    docker compose run --rm --no-deps app corepack pnpm exec drizzle-kit generate --name {{name}}

# Check migration-chain consistency without changing the schema.
db-check:
    docker compose run --rm --no-deps app corepack pnpm db:check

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

# Production-like local run: prepared database/storage, then the app and worker from the images of the active stack.
up: db-prepare storage-ensure
    docker compose up -d app notification-worker
    @just monitoring-up

# Whole development stack in Docker: idempotent DB/storage preparation, then the Nuxt dev server (HMR) and worker.
dev: db-prepare storage-ensure
    docker compose up -d app notification-worker
    @just monitoring-up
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

playwright-install:
    corepack pnpm exec playwright install chromium

build:
    corepack pnpm build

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

# VPS deploy. Missing external backup configuration is visible but never blocks deployment.
deploy:
    @if [ "${APP_ENV:-}" != "production" ]; then echo "Refusing deploy unless APP_ENV=production is explicitly set"; exit 1; fi
    @if [ "${DEPLOY_APPROVED:-}" != "YES" ]; then echo "Refusing deploy unless DEPLOY_APPROVED=YES is explicitly set after CI checks passed"; exit 1; fi
    @if [ -z "${SITE_DOMAIN:-}" ] || [ "${SITE_DOMAIN:-}" = "shop.example.com" ]; then echo "Set SITE_DOMAIN to the real production hostname before enabling Caddy/HTTPS"; exit 1; fi
    @if [ -z "${MEDIA_DOMAIN:-}" ] || [ "${MEDIA_DOMAIN:-}" = "media.example.com" ] || [ -z "${ERRORS_DOMAIN:-}" ] || [ "${ERRORS_DOMAIN:-}" = "errors.example.com" ]; then echo "Set real MEDIA_DOMAIN and ERRORS_DOMAIN values before production deploy"; exit 1; fi
    @if [ -z "${ACME_EMAIL:-}" ] || [ "${ACME_EMAIL:-}" = "admin@example.com" ]; then echo "Set ACME_EMAIL for Let's Encrypt certificate notifications"; exit 1; fi
    @if [ "${NUXT_PUBLIC_SITE_URL:-}" != "https://${SITE_DOMAIN}" ]; then echo "Set NUXT_PUBLIC_SITE_URL=https://${SITE_DOMAIN} in production .env"; exit 1; fi
    @if [ "${NUXT_PUBLIC_MEDIA_BASE_URL:-}" != "https://${MEDIA_DOMAIN}/${NUXT_S3_PUBLIC_BUCKET:-perfume-public}" ]; then echo "Set NUXT_PUBLIC_MEDIA_BASE_URL=https://${MEDIA_DOMAIN}/${NUXT_S3_PUBLIC_BUCKET:-perfume-public} in production .env"; exit 1; fi
    just backup-status
    docker compose --profile ops pull app notification-worker migrate seed storage-init
    docker compose --profile ops run --rm migrate
    docker compose --profile ops run --rm seed
    docker compose --profile ops run --rm storage-init
    docker compose --profile edge up -d app notification-worker caddy
    @just monitoring-up
    just deploy-verify

deploy-verify:
    docker compose ps
    corepack pnpm exec node scripts/ops/verify-deployment.mjs

# Validate resolved Compose configuration without starting services.
compose-check:
    corepack pnpm exec node scripts/ops/compose-check.mjs
