# ADR-0017: Testing strategy

- **Status:** Accepted
- **Date:** 2026-10-15

## Decision

- Test pyramid uses Vitest, `@nuxt/test-utils`, Vue Test Utils, real PostgreSQL integration tests, Playwright end-to-end tests, and `@axe-core/playwright` for automated accessibility assertions on critical user journeys.
- `pnpm test` runs the default Vitest suite; `pnpm test:unit`, `pnpm test:integration`, `pnpm test:e2e`, and `pnpm test:a11y` provide focused commands. `just test`/`just predeploy-check` expose these workflows.
- CI is expected to run lint, Nuxt typecheck, unit/component tests, PostgreSQL-backed integration tests, `drizzle-kit check`, build, dependency/secret checks, and critical Playwright flows on pull requests.
- Integration and payment-related tests MUST exercise idempotency and concurrency with PostgreSQL where the behavior relies on database constraints/transactions; mock-only tests do not replace those checks.

Test pyramid, with the bulk at the cheap levels:

| Level       | Tooling                                                           | Scope                                                                    |
| ----------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Unit        | Vitest                                                            | Pure functions, zod schemas, services (repositories mocked or in-memory) |
| Component   | Vitest + `@nuxt/test-utils` + Vue Test Utils                      | Components and composables in the Nuxt environment                       |
| Integration | Vitest + real PostgreSQL (Testcontainers or CI service container) | Repositories, migrations, API handlers end-to-end through `$fetch`       |
| E2E         | Playwright                                                        | Critical user journeys, plus axe accessibility checks                    |

- All automated tests live under `tests/{unit,integration,e2e}/<feature>/`, mirroring the feature/source layout. Do not colocate test files beside application source. This one convention keeps production source directories free of test-only files and makes test categorization explicit.
- Integration tests use a real database, never SQLite as a stand-in, and run each test in a transaction or against a freshly migrated schema.
- Deterministic data via factories; no shared mutable fixtures.
- Coverage is a signal, not a goal: gate on a modest threshold for `server/services` and `shared`; review untested diffs by hand.
- Flaky tests are fixed or quarantined within a day.
- Bug fixes start with a failing test.

## Consequences

- Positive: confidence in refactors and migrations.
- Negative: integration tests need Docker locally; CI time grows, so run E2E on pull requests but only the critical suite.
