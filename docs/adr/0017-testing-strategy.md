# ADR-0017: Testing strategy

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

Test pyramid, with the bulk at the cheap levels:

| Level       | Tooling                                                           | Scope                                                                    |
| ----------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Unit        | Vitest                                                            | Pure functions, zod schemas, services (repositories mocked or in-memory) |
| Component   | Vitest + `@nuxt/test-utils` + Vue Test Utils                      | Components and composables in the Nuxt environment                       |
| Integration | Vitest + real PostgreSQL (Testcontainers or CI service container) | Repositories, migrations, API handlers end-to-end through `$fetch`       |
| E2E         | Playwright                                                        | Critical user journeys, plus axe accessibility checks                    |

- Tests live in `tests/{unit,integration,e2e}/<feature>/`, mirroring source layout. Unit tests may sit next to the file as `*.test.ts` if the team prefers; choose one and stay consistent.
- Integration tests use a real database, never SQLite as a stand-in, and run each test in a transaction or against a freshly migrated schema.
- Deterministic data via factories; no shared mutable fixtures.
- Coverage is a signal, not a goal: gate on a modest threshold for `server/services` and `shared`; review untested diffs by hand.
- Flaky tests are fixed or quarantined within a day.
- Bug fixes start with a failing test.

## Consequences

- Positive: confidence in refactors and migrations.
- Negative: integration tests need Docker locally; CI time grows, so run E2E on pull requests but only the critical suite.
