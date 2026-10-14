# Multi-stage Nuxt 4 build. Prisma ORM pinned to 6.x for `migrate deploy` + `generate`.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# Schema not copied yet — skip postinstall (prisma generate + nuxt prepare)
RUN npm ci --ignore-scripts

FROM deps AS build
WORKDIR /app
COPY . .
ENV NODE_ENV=production
RUN npx prisma generate && npx nuxt prepare
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl ca-certificates postgresql-client \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV NITRO_HOST=0.0.0.0
ENV NITRO_PORT=3000

# Runtime needs: Nitro output, Prisma schema/migrations/CLI, seed/verify scripts.
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.output ./.output
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/scripts ./scripts

RUN chmod +x scripts/*.sh

EXPOSE 3000

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
CMD ["node", ".output/server/index.mjs"]
