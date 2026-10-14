#!/usr/bin/env bash
# Deploy lifecycle: ensure → migrate → seed → verify → exec app.
# Fails fast on any step (non-zero exit; app is not started).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "entrypoint: ensure database"
bash scripts/db-ensure.sh

echo "entrypoint: migrate"
bash scripts/db-migrate.sh

echo "entrypoint: seed"
node scripts/db-seed.mjs

echo "entrypoint: verify"
node scripts/db-verify.mjs

echo "entrypoint: starting app — $*"
exec "$@"
