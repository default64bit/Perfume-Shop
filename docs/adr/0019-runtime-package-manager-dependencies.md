# ADR-0019: Runtime, package manager, dependencies

- **Status:** Accepted
- **Date:** 2026-10-15

## Context

Node version drift already caused tooling failures in this project (modern Nuxt and its dependencies require recent Node releases).

## Decision

- Runtime: Node.js 24 LTS. `.nvmrc` and `.node-version` select Node 24 LTS; Docker and CI use Node 24. `package.json` rejects Node majors outside 24, avoiding stale patch pins while keeping the runtime major consistent and, since the Telegram bot's Telegram-only proxy (ADR-0022 amendment) needs the per-agent `proxyEnv` option of `node:https`, minors below 24.5. `engines.node` is `>=24.5.0 <25`; `.npmrc` `engine-strict=true` enforces it at install, and the floating `node:24` Docker tag and `.nvmrc` `24` resolve to a newer minor.
- Package manager: pnpm 12, pinned with `packageManager`; commit `pnpm-lock.yaml` and install with a frozen lockfile in CI and Docker builds.
- A `justfile` is the documented interface for local orchestration, database preparation, checks, pre-deploy, and Compose operations. It invokes the package manager via the repository pin and is backed by npm scripts that can also be run directly.
- Dependencies selected for v1 are declared in `package.json`: Vue Query, Nuxt Auth Utils, Nuxt Image, Nuxt Security, Nuxt ESLint, Playwright, Vue Test Utils, axe Playwright integration, `vue-tsc`, and `tsx` for operations scripts/workers.
- The SMS vendor is intentionally deferred. The app defines a provider-agnostic SMS adapter contract. A disabled/mock adapter may be used locally/tests only, and the mock (dev) adapter is the local/test default when `NUXT_SMS_PROVIDER` is unset; production startup must fail closed when OTP/order SMS is required but no real provider is configured. Choosing a provider is a later explicit decision, not a hidden default. *(Amended 2026-11-03: the owner chose Kavenegar; see `.specs/notifications/spec.md`.)*

- Runtime: current Node.js LTS (24.x at time of writing), declared in `package.json` `engines`, `.nvmrc`, CI, and the Dockerfile so all four match. Upgrade LTS minors promptly; move major versions when the next LTS enters its LTS phase.
- Package manager: pnpm, pinned through the `packageManager` field and enabled with Corepack. The lockfile is committed; CI installs with `--frozen-lockfile`.
- Dependency hygiene: Renovate/Dependabot with grouped updates; prefer fewer, well-maintained dependencies; check size, maintenance, and license before adding; remove unused ones (`knip`).
- Pin framework-critical packages (`nuxt`, `drizzle-orm`, `drizzle-kit`) deliberately; upgrade them in dedicated PRs with release notes reviewed.
- Windows development is supported; avoid shell scripts in `package.json` that are not cross-platform (use Node scripts or `cross-env`).

## Consequences

- Positive: reproducible installs, fewer "works on my machine" issues.
- Negative: contributors must install Corepack/pnpm.


Dependency install scripts are controlled by the reviewed pnpm build allowlist in `pnpm-workspace.yaml`; do not use npm-only `allowScripts` settings as a substitute. Vitest stays on major v4 to match the selected `@nuxt/test-utils` v4 release line.
