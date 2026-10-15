# ADR-0004: Strict TypeScript and end-to-end types

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

Type errors caught in the editor are far cheaper than in production. Nuxt can infer API response types from route handlers, and Drizzle infers types from the schema.

## Decision

- TypeScript `strict` is on (Nuxt default). Additionally enable `noUncheckedIndexedAccess`.
- No `any` without a justifying comment; `@ts-expect-error` over `@ts-ignore`.
- Types flow from a single source: the Drizzle schema → zod schemas in `shared/schemas/` → API handler response types → Vue Query query/mutation functions (using typed same-origin transport). We do not hand-write duplicate interfaces for these.
- `nuxt typecheck` runs in CI and fails the build.
- Use `import type` for type-only imports.

## Consequences

- Positive: refactors are safe; API contract drift becomes a compile error.
- Negative: stricter code takes slightly longer to write; some third-party types need small local shims.
