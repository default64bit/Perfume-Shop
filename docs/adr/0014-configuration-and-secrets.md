# ADR-0014: Configuration and secrets

- **Status:** Accepted
- **Date:** 2026-10-15

## Decision

- Runtime/deployment secret names are declared in `runtimeConfig` in `nuxt.config.ts`; private values remain server-only. Public site/media base URLs are explicitly under `runtimeConfig.public`.
- `DATABASE_URL` is the host/tooling Drizzle URL; `NUXT_DATABASE_URL` is the Nuxt server runtime URL. Both must target the same intended database for a given environment. Compose overrides these to use the internal `postgres` hostname.
- `NUXT_SESSION_PASSWORD` and `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY` are required high-entropy environment-managed secrets in non-test environments. The latter must decode to a 32-byte key (or use the explicitly documented versioned encoding) for AES-256-GCM field encryption; never check in real values.
- RustFS root/master credentials are only passed to the RustFS service/bootstrap task; the application uses a separately provisioned, least-privilege S3 service identity.
- SMS provider-specific secret names are documented by the selected adapter when chosen. An unset or blank `NUXT_SMS_PROVIDER` resolves to the dev adapter (`mock`) in local/test and to `disabled` elsewhere (an explicit value always wins), and `disabled`/`mock` are permitted only in local/test environments; production validation fails when messaging features lack a selected provider/configuration.
- `.env.example` documents placeholders and is never copied into production as an actual secret file without replacement. Startup validates required environment variables with Zod and fails fast on unsafe/missing production config.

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
