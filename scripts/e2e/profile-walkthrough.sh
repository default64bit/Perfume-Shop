#!/usr/bin/env bash
# The profile acceptance walkthrough (.specs/profile/plan.md, "Acceptance walkthrough") on a freshly
# created, migrated and seeded throwaway database, served by its own production build on its own port. The
# database and the server are removed afterwards whatever the outcome. Needs the Compose PostgreSQL
# (`just services-up`) and a `.env` with DATABASE_URL and DATABASE_ADMIN_URL. It never touches the
# development database.
set -euo pipefail
cd "$(dirname "$0")/../.."

set -a
# shellcheck disable=SC1091
. ./.env
set +a

PORT="${WALKTHROUGH_PORT:-3410}"
NAME="perfume_walkthrough_$(date +%s)_$RANDOM"
THROWAWAY_URL="$(node -e 'const u = new URL(process.env.DATABASE_URL); u.pathname = "/" + process.argv[1]; process.stdout.write(u.toString())' "$NAME")"
LOG="$(mktemp -t walkthrough-server.XXXXXX.log)"
SERVER_PID=""

cleanup() {
  status=$?
  if [ -n "$SERVER_PID" ]; then
    # The server runs in its own process group, so its workers stop with it before the database goes.
    kill -TERM -- "-$SERVER_PID" 2>/dev/null || true
    for _ in $(seq 1 20); do kill -0 "-$SERVER_PID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -- "-$SERVER_PID" 2>/dev/null || true
  fi
  DROP_NAME="$NAME" node --input-type=module -e '
    import pg from "pg";
    const client = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
    await client.connect();
    await client.query(`DROP DATABASE IF EXISTS "${process.env.DROP_NAME}" WITH (FORCE)`);
    await client.end();
  ' || echo "WARNING: could not drop $NAME"
  rm -rf .nuxt-walkthrough
  [ "$status" -eq 0 ] && rm -f "$LOG" || echo "Server log kept at $LOG"
  exit "$status"
}
trap cleanup EXIT

echo "Throwaway database: $NAME"
export DATABASE_URL="$THROWAWAY_URL" NUXT_DATABASE_URL="$THROWAWAY_URL"
node scripts/db/ensure-database.mjs
corepack pnpm db:migrate
corepack pnpm db:seed

# Its own build directory, so it shares neither the development server's generated files nor its page cache.
export E2E_BUILD_DIR=".nuxt-walkthrough"
export NUXT_SMS_PROVIDER=mock NUXT_APP_ENV=local NUXT_PUBLIC_SITE_URL="http://localhost:$PORT"
export NUXT_PUBLIC_MEDIA_BASE_URL="${NUXT_PUBLIC_MEDIA_BASE_URL:-http://media.e2e.test}"
# A production build, not a dev server: a cold dev server re-optimizes dependencies and reloads the page
# in the middle of a flow, which would make this walkthrough flaky for reasons that are not the app's.
echo "Building the app (E2E_BUILD_DIR=$E2E_BUILD_DIR)"
corepack pnpm exec nuxt build >"$LOG" 2>&1 || { tail -30 "$LOG"; exit 1; }
HOST=127.0.0.1 PORT="$PORT" NITRO_HOST=127.0.0.1 NITRO_PORT="$PORT" setsid node "$E2E_BUILD_DIR/output/server/index.mjs" >>"$LOG" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health/live" >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS "http://127.0.0.1:$PORT/api/health/live" >/dev/null

WALKTHROUGH=1 PLAYWRIGHT_BASE_URL="http://localhost:$PORT" corepack pnpm exec playwright test tests/e2e/profile-walkthrough.spec.ts --project=chromium --workers=1
