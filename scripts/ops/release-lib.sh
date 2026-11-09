#!/usr/bin/env bash
# Shared release helpers sourced by the `deploy`, `rollback`, `release-status` and `prune-images` just recipes.
# Expects the environment exported by the justfile (COMPOSE_FILE etc.). Requires util-linux `flock`.
# Test seams (dry-run test only): DEPLOY_SERVICES, DEPLOY_PROFILE_ARGS, DEPLOY_STATE_DIR.

state_dir="${DEPLOY_STATE_DIR:-.deploy}"
state_file="${state_dir}/release.env"
result_file="${state_dir}/last-result.env"
attempted_file="${state_dir}/attempted-shas"
pause_file="${state_dir}/autodeploy.paused"
# Caddy is part of a release switch; revert only touches the application containers.
release_services="${DEPLOY_SERVICES:-app notification-worker caddy}"
revert_services="app notification-worker"
compose_profiles="--profile edge"
if [ "${DEPLOY_PROFILE_ARGS+set}" = "set" ]; then compose_profiles="${DEPLOY_PROFILE_ARGS}"; fi
release_image_services="app notification-worker migrate seed storage-init"
# The pinned Caddy base image is pulled and verified whenever Caddy is switched with the release (not in the local dry run).
case " ${release_services} " in *" caddy "*) release_image_services="${release_image_services} caddy" ;; esac

rl_fail() { echo "$1" >&2; exit 1; }

# Production-only, approved, correctly configured. $1 = full commit SHA.
rl_guards() {
  [[ "$1" =~ ^[0-9a-f]{40}$ ]] || rl_fail "Requires the full 40-character lowercase commit SHA of a CI-built release"
  [ "${APP_ENV:-}" = "production" ] || rl_fail "Refusing unless APP_ENV=production is explicitly set"
  [ "${DEPLOY_APPROVED:-}" = "YES" ] || rl_fail "Refusing unless DEPLOY_APPROVED=YES is explicitly set after CI checks passed"
  { [ -n "${SITE_DOMAIN:-}" ] && [ "${SITE_DOMAIN}" != "shop.example.com" ]; } || rl_fail "Set SITE_DOMAIN to the real production hostname before enabling Caddy/HTTPS"
  case "${SITE_DOMAIN}" in www.*) rl_fail "SITE_DOMAIN must be the apex hostname without a www. prefix: Caddy serves www.\${SITE_DOMAIN} as a redirect to it" ;; esac
  { [ -n "${MEDIA_DOMAIN:-}" ] && [ "${MEDIA_DOMAIN}" != "media.example.com" ] && [ -n "${ERRORS_DOMAIN:-}" ] && [ "${ERRORS_DOMAIN}" != "errors.example.com" ]; } || rl_fail "Set real MEDIA_DOMAIN and ERRORS_DOMAIN values before production deploy"
  { [ -n "${ACME_EMAIL:-}" ] && [ "${ACME_EMAIL}" != "admin@example.com" ]; } || rl_fail "Set ACME_EMAIL for Let's Encrypt certificate notifications"
  [ "${NUXT_PUBLIC_SITE_URL:-}" = "https://${SITE_DOMAIN}" ] || rl_fail "Set NUXT_PUBLIC_SITE_URL=https://${SITE_DOMAIN} in production .env"
  [ "${NUXT_PUBLIC_MEDIA_BASE_URL:-}" = "https://${MEDIA_DOMAIN}/${NUXT_S3_PUBLIC_BUCKET:-perfume-public}" ] || rl_fail "Set NUXT_PUBLIC_MEDIA_BASE_URL=https://${MEDIA_DOMAIN}/${NUXT_S3_PUBLIC_BUCKET:-perfume-public} in production .env"
}

# Refuse to run concurrently with another deploy/rollback. The lock is held until this process exits.
rl_lock() {
  mkdir -p "${state_dir}"
  exec 9> "${state_dir}/deploy.lock"
  flock -n 9 || rl_fail "Another deploy or rollback is already in progress (lock: ${state_dir}/deploy.lock); refusing to run concurrently"
}

# Prints the SHA of the release that is currently recorded as live (empty when none).
rl_current_sha() {
  if [ -f "${state_file}" ]; then (. "${state_file}"; echo "${CURRENT_SHA:-}"); fi
}

# $1 = new current SHA, $2 = previous SHA (may be empty).
rl_write_state() {
  mkdir -p "${state_dir}"
  printf 'CURRENT_SHA=%s\nPREVIOUS_SHA=%s\n' "$1" "$2" > "${state_file}.tmp" && mv "${state_file}.tmp" "${state_file}"
}

# Keeps only characters that are safe in a sourceable KEY=value file.
rl_token() { printf '%s' "$1" | tr -c 'A-Za-z0-9._-' '-'; }

# Machine-readable outcome of the last deploy, so automation never parses output text.
# $1 = SHA, $2 = OUTCOME (success|guard|aborted-before-switch|reverted|revert-failed|revert-impossible), $3 = STEP.
rl_write_result() {
  mkdir -p "${state_dir}" || return 0
  printf 'SHA=%s\nOUTCOME=%s\nSTEP=%s\n' "$(rl_token "$1")" "$2" "$(rl_token "$3")" > "${result_file}.tmp" && mv "${result_file}.tmp" "${result_file}"
}

# Adds a SHA to the automation's attempted list (one per line, no duplicates). $1 = SHA.
rl_mark_attempted() {
  mkdir -p "${state_dir}"
  grep -qxF "$1" "${attempted_file}" 2> /dev/null || printf '%s\n' "$1" >> "${attempted_file}"
}

# Directory that holds release $1's own files: its sibling of the current release directory when it exists
# (releases/<sha>/), otherwise the current directory.
rl_release_dir() {
  local here parent
  here="$(pwd -P)"
  parent="$(dirname "${here}")"
  if [[ "$1" =~ ^[0-9a-f]{40}$ ]] && [ -d "${parent}/$1" ]; then echo "${parent}/$1"; else echo "${here}"; fi
}

# Pulls only the release images the host does not have yet. Every release image is immutable (a commit-SHA tag or
# a digest pin), so one already present is the right one. Skipping it keeps a flaky registry answer (GHCR has
# answered "not found" for a pinned image it holds) from delaying a deploy that needs nothing new from it.
rl_pull_missing() {
  local service image missing=()
  for service in ${release_image_services}; do
    image="$(docker compose --profile ops ${compose_profiles} config --images "${service}")"
    if docker image inspect "${image}" > /dev/null 2>&1; then
      echo "Already present, not pulled: ${image}"
    else
      missing+=("${service}")
    fi
  done
  [ "${#missing[@]}" -gt 0 ] || return 0
  docker compose --profile ops ${compose_profiles} pull "${missing[@]}"
}

# Every image of the release must exist locally (pull happens first; compose `pull` can skip some images).
rl_verify_images() {
  docker compose --profile ops ${compose_profiles} config --images ${release_image_services} | sort -u | xargs -r -n1 docker image inspect > /dev/null
}

# $1 = release SHA, $2 = services to (re)create. Waits for container health.
rl_switch() {
  APP_IMAGE_TAG="$1" docker compose ${compose_profiles} up -d --no-build --wait --wait-timeout 180 $2
}

rl_verify() {
  docker compose ps
  # Runs in the tools image of the release being verified (APP_IMAGE_TAG): the VPS has no Node.
  APP_IMAGE_TAG="${APP_IMAGE_TAG:?}" docker compose --profile ops run --rm --no-deps -T smoke
}

# Restore app and worker to the release that was live before the switch, using that release's own files.
# $1 = that SHA (may be empty). Returns 2 when there is nothing to restore, 1 when the restore failed.
rl_revert() {
  if [ -z "$1" ]; then
    echo "REVERT IMPOSSIBLE: no previous release is recorded, so nothing was restored. Investigate immediately." >&2
    return 2
  fi
  local dir
  dir="$(rl_release_dir "$1")"
  echo "Reverting app and worker to previous release $1 (files from ${dir}) ..." >&2
  if (cd "${dir}" && APP_IMAGE_TAG="$1" rl_switch "$1" "${revert_services}" && APP_IMAGE_TAG="$1" rl_verify); then
    echo "Reverted to previous release $1; it is serving and verified." >&2
  else
    echo "REVERT FAILED: previous release $1 could not be restored and verified. The shop may be down; investigate immediately." >&2
    return 1
  fi
}
