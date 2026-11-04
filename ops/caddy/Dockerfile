# Custom Caddy release image (`caddy:<sha>`): stock Caddy plus the ArvanCloud DNS-01 provider module.
# Built by .github/workflows/release-images.yml with context ops/caddy. Both base images come from the digest-pinned
# GHCR mirrors listed in base-images.txt, passed as build arguments so each digest is written in one place only.
ARG CADDY_BUILDER_IMAGE
ARG CADDY_IMAGE

FROM ${CADDY_BUILDER_IMAGE} AS build
# Keep CADDY_VERSION equal to the tag in base-images.txt.
ARG CADDY_VERSION=v2.10.2
# libdns/arvancloud: upstream commit c562aa8 (v0.1.0 plus a go-package-reference fix), pinned by full commit. Reviewed once:
# the API key is only ever sent in the Authorization header and never appears in an error message.
ARG LIBDNS_ARVANCLOUD_COMMIT=c562aa8c5cccaed477f9a33f3c7aa0a6fea09282
COPY arvancloud /src/caddy-dns-arvancloud
RUN xcaddy build "${CADDY_VERSION}" \
      --with github.com/caddy-dns/arvancloud=/src/caddy-dns-arvancloud \
      --with github.com/libdns/arvancloud@${LIBDNS_ARVANCLOUD_COMMIT} \
      --output /usr/bin/caddy

FROM ${CADDY_IMAGE}
COPY --from=build /usr/bin/caddy /usr/bin/caddy
