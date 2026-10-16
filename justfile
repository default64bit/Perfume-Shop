set dotenv-load := true
set export := true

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
    docker compose up -d postgres rustfs

services-down:
    docker compose stop app notification-worker postgres rustfs

# Check/create the target DB only if missing; never drops or resets it.
db-ensure:
    corepack pnpm db:ensure

# Generate a reviewable migration from the current Drizzle schema. Review the output; this does not apply it.
db-generate name="schema-change":
    corepack pnpm exec drizzle-kit generate --name {{name}}

# Check migration-chain consistency without changing the schema.
db-check:
    corepack pnpm db:check

# Apply committed pending migrations only. Safe to repeat; not an auto-generation command.
db-migrate:
    corepack pnpm db:migrate

# Apply versioned idempotent seeds only when needed. Deleted FAQ entries are not recreated on later deploys.
db-seed:
    corepack pnpm db:seed

# Drizzle types are inferred from schema. Prepare Nuxt generated types and validate them.
db-types:
    corepack pnpm db:types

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
    corepack pnpm exec drizzle-kit push

# Ensure S3 buckets and the public-read-only media policy (requires RustFS bootstrap credentials).
storage-ensure:
    corepack pnpm storage:ensure-buckets

# Daily development startup.
up: db-prepare storage-ensure
    docker compose up -d app notification-worker

dev: db-prepare storage-ensure
    docker compose up -d notification-worker
    corepack pnpm dev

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
    just db-check
    just lint
    just typecheck
    just test
    just test-integration
    just build
    just test-e2e
    @echo "Pre-deploy checks passed. No production migrations or seeds were run."

# VPS deploy. CI/predeploy checks happen before the release. Require explicit approval and a confirmed backup.
deploy:
    @if [ "${APP_ENV:-}" != "production" ]; then echo "Refusing deploy unless APP_ENV=production is explicitly set"; exit 1; fi
    @if [ "${DEPLOY_APPROVED:-}" != "YES" ]; then echo "Refusing deploy unless DEPLOY_APPROVED=YES is explicitly set after CI checks passed"; exit 1; fi
    @if [ "${BACKUP_CONFIRMED:-}" != "YES" ]; then echo "Refusing deploy unless BACKUP_CONFIRMED=YES is explicitly set after DB + RustFS backup confirmation"; exit 1; fi
    docker compose --profile ops build app notification-worker migrate seed storage-init
    docker compose --profile ops run --rm migrate
    docker compose --profile ops run --rm seed
    docker compose --profile ops run --rm storage-init
    docker compose up -d app notification-worker
    just deploy-verify

deploy-verify:
    docker compose ps
    corepack pnpm exec node scripts/ops/verify-deployment.mjs

# Validate resolved Compose configuration without starting services.
compose-check:
    docker compose config --quiet
