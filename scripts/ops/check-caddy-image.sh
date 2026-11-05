#!/usr/bin/env bash
# Acceptance checks for a built Caddy release image, run by CI before pushing it and by the Caddy image test.
#   check-caddy-image.sh <image>
# 1. `caddy list-modules` shows dns.providers.arvancloud.
# 2. The repository Caddyfile validates with a well-formed (fake) key.
# 3. A malformed key is rejected and its text never appears in the output.
set -uo pipefail
cd "$(dirname "$0")/../.."
image="${1:?usage: check-caddy-image.sh <image>}"

fail() { echo "check-caddy-image: $1" >&2; exit 1; }

# Capture the whole listing first: `grep -q` exits at the first match, and the resulting SIGPIPE ("write /dev/stdout:
# broken pipe") fails the pipeline under pipefail at random even though the module is present.
modules="$(docker run --rm "${image}" caddy list-modules)" || fail "caddy list-modules failed"
grep -qx 'dns.providers.arvancloud' <<< "${modules}" || fail "dns.providers.arvancloud is missing from caddy list-modules"

validate() {
  docker run --rm \
    -e ACME_EMAIL=ops@shop.test -e SITE_DOMAIN=shop.test -e MEDIA_DOMAIN=media.test -e ERRORS_DOMAIN=errors.test \
    -e NUXT_S3_PUBLIC_BUCKET=perfume-public -e CADDY_ACME_CA=https://acme-staging-v02.api.letsencrypt.org/directory \
    -e "ARVAN_API_KEY=$1" -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$PWD/ops/caddy/arvan-ips.txt:/etc/caddy/arvan-ips.txt:ro" "${image}" caddy validate --config /etc/caddy/Caddyfile 2>&1
}

valid_output="$(validate 0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f)" || { echo "${valid_output}" >&2; fail "the Caddyfile does not validate with a well-formed key"; }

bad_key="SECRET-not-a-valid-key-8f3a1c"
if bad_output="$(validate "${bad_key}")"; then fail "a malformed API key was accepted"; fi
case "${bad_output}" in *"${bad_key}"*|*"8f3a1c"*) fail "the error output of an invalid key contains the key" ;; esac
echo "check-caddy-image: ok (${image})"
