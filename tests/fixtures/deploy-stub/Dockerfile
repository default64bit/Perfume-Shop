# Stand-in for CI-built release images in the deploy dry-run test. One image serves as app, tools, and infra stub.
FROM node:24-bookworm-slim
ARG SHA=infra
ARG BEHAVIOR=ok
RUN echo "$SHA" > /etc/stub-sha && echo "$BEHAVIOR" > /etc/stub-behavior
COPY server.mjs /srv/server.mjs
# The real ops scripts, as in the tools image, so the smoke check and backup status run for real.
WORKDIR /app
COPY --from=ops verify-deployment.mjs backup-status.mjs scripts/ops/
COPY corepack-stub.sh /usr/local/bin/corepack
RUN chmod +x /usr/local/bin/corepack
CMD ["node", "/srv/server.mjs"]
