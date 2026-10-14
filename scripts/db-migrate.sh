#!/usr/bin/env bash
# Apply Prisma migrations non-interactively (Prisma ORM 6.x: migrate deploy).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

: "${DATABASE_URL:?DATABASE_URL is required}"

echo "db-migrate: generating Prisma client"
npx prisma generate

echo "db-migrate: prisma migrate deploy"
npx prisma migrate deploy

echo "db-migrate: done"
