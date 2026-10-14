# Perfume Shop — operator recipes (https://just.systems)
#
# Install Just if missing, e.g.:
#   curl --proto '=https' --tlsv1.2 -sSf https://just.systems/install.sh | bash -s -- --to ~/.local/bin
#   # or: cargo install just / brew install just / apt install just
#
# Env: copy .env.example → .env before first deploy.
# Host-side DB URL uses @localhost; Compose app service uses @db (see docker-compose.yml).
#
# Usage:
#   just --list
#   just deploy

set dotenv-load := true
set shell := ["bash", "-euo", "pipefail", "-c"]

compose := "docker compose"

# Local Nuxt dev server (expects Postgres reachable via DATABASE_URL / localhost)
dev:
    npm run dev

# Start Compose stack (db + app) without rebuild
up:
    {{compose}} up -d

# Stop Compose stack (keeps volumes)
down:
    {{compose}} down

# Build app image
build:
    {{compose}} build

# Full deploy: build/up; entrypoint runs ensure → migrate → seed → verify → start
deploy: build
    {{compose}} up -d --force-recreate
    @echo "deploy: stack up — app entrypoint runs ensure/migrate/seed/verify before serving"
    @echo "deploy: check logs with: just logs"

# Follow app + db logs
logs:
    {{compose}} logs -f

# Create POSTGRES_DB if missing (host-side, uses .env / localhost)
db-ensure:
    bash scripts/db-ensure.sh

# Apply Prisma migrations (host-side DATABASE_URL)
db-migrate:
    bash scripts/db-migrate.sh

# Idempotent baseline seed
db-seed:
    node scripts/db-seed.mjs

# Verify connectivity + seed markers (exits non-zero on failure)
db-check:
    node scripts/db-verify.mjs

# Vitest suite
test:
    npm test

# Alias for test
smoke: test
