#!/usr/bin/env bash
# Create POSTGRES_DB if missing. Idempotent (no-op success when it exists).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"

# Host/port for the Postgres server (maintenance connection uses the default `postgres` DB).
# Prefer POSTGRES_HOST / explicit POSTGRES_PORT; otherwise parse DATABASE_URL.
# Inside Compose, app must use host `db` and port 5432 (container port), not the host publish port.
if [[ -n "${DATABASE_URL:-}" ]]; then
  PARSED_HOST="$(node -e "const u=new URL(process.env.DATABASE_URL); process.stdout.write(u.hostname||'')")"
  PARSED_PORT="$(node -e "const u=new URL(process.env.DATABASE_URL); process.stdout.write(u.port||'5432')")"
fi
POSTGRES_HOST="${POSTGRES_HOST:-${PARSED_HOST:-localhost}}"
# Prefer URL port when connecting (avoids mistaking host-publish POSTGRES_HOST_PORT for container port)
if [[ -n "${PARSED_PORT:-}" ]]; then
  PG_PORT="$PARSED_PORT"
else
  PG_PORT="${POSTGRES_PORT:-5432}"
fi

export PGPASSWORD="$POSTGRES_PASSWORD"

echo "db-ensure: checking database '${POSTGRES_DB}' on ${POSTGRES_HOST}:${PG_PORT}"

exists="$(psql -h "$POSTGRES_HOST" -p "$PG_PORT" -U "$POSTGRES_USER" -d postgres -Atc \
  "SELECT 1 FROM pg_database WHERE datname = '${POSTGRES_DB}'" || true)"

if [[ "$exists" == "1" ]]; then
  echo "db-ensure: database '${POSTGRES_DB}' already exists"
  exit 0
fi

echo "db-ensure: creating database '${POSTGRES_DB}'"
psql -h "$POSTGRES_HOST" -p "$PG_PORT" -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -c \
  "CREATE DATABASE \"${POSTGRES_DB}\""

echo "db-ensure: created '${POSTGRES_DB}'"
