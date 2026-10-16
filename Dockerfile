# Node 24 LTS runtime. Keep the major aligned with package.json, .nvmrc and CI.
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="${PNPM_HOME}:${PATH}"
WORKDIR /app
RUN corepack enable

# Copy source before install: the package postinstall runs `nuxt prepare`, which requires nuxt.config.ts.
FROM base AS build
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm exec nuxt prepare
RUN corepack pnpm build

# Operational image includes source and dev tooling for migrations, versioned seed, bucket initialization and worker.
FROM build AS tools
ENV NODE_ENV=production
CMD ["corepack", "pnpm", "db:migrate"]

# Minimal runtime image contains compiled Nitro output only and runs as a non-root user.
FROM base AS runtime
ENV NODE_ENV=production NITRO_HOST=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
