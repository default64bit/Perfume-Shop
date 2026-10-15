# ADR-0014: Configuration and secrets

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

- All configuration goes through `runtimeConfig` in `nuxt.config.ts`. Private keys at the top level (server only), browser-safe values under `public`.
- Environment variables map as `NUXT_<KEY>` / `NUXT_PUBLIC_<KEY>`. Use only these names for app config. `DATABASE_URL` is additionally read by `drizzle-kit`.
- `.env.example` is committed with every variable and a safe dummy value; `.env` and `.env.*` are gitignored.
- Environment is validated at startup with a zod schema in a Nitro plugin (`server/plugins/validate-env.ts`); the process fails fast with a readable error.
- Secrets live in the hosting platform's secret store or a manager, never in the repo, the Docker image, logs, or client bundle. Rotate on suspicion of exposure.
- Enable secret scanning (GitHub push protection).
- Do not branch on `NODE_ENV` for feature behavior; use explicit config flags.

## Consequences

- Positive: misconfiguration fails at boot, not at first request; no secret leaks into the client.
- Negative: every new variable needs touching three places (`nuxt.config.ts`, schema, `.env.example`).
