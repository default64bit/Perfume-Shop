# ADR-0019: Runtime, package manager, dependencies

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

Node version drift already caused tooling failures in this project (modern Nuxt and its dependencies require recent Node releases).

## Decision

- Runtime: current Node.js LTS (24.x at time of writing), declared in `package.json` `engines`, `.nvmrc`, CI, and the Dockerfile so all four match. Upgrade LTS minors promptly; move major versions when the next LTS enters its LTS phase.
- Package manager: pnpm, pinned through the `packageManager` field and enabled with Corepack. The lockfile is committed; CI installs with `--frozen-lockfile`.
- Dependency hygiene: Renovate/Dependabot with grouped updates; prefer fewer, well-maintained dependencies; check size, maintenance, and license before adding; remove unused ones (`knip`).
- Pin framework-critical packages (`nuxt`, `drizzle-orm`, `drizzle-kit`) deliberately; upgrade them in dedicated PRs with release notes reviewed.
- Windows development is supported; avoid shell scripts in `package.json` that are not cross-platform (use Node scripts or `cross-env`).

## Consequences

- Positive: reproducible installs, fewer "works on my machine" issues.
- Negative: contributors must install Corepack/pnpm.
