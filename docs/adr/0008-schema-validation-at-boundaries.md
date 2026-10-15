# ADR-0008: Schema validation at every boundary

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

TypeScript types vanish at runtime. Request bodies, query strings, environment variables, and third-party responses are untrusted.

## Decision

- We will use zod as the single validation library. Schemas live in `shared/schemas/<feature>.ts` so the client form and the server share them.
- Validate on every boundary: request body/query/params (server), forms (client), environment variables at startup (ADR-0014), and external API responses.
- Derive DB insert/select schemas from Drizzle tables where possible (Drizzle ships zod integration) instead of redeclaring columns, then refine for API-specific rules.
- Infer types with `z.infer`; never duplicate them by hand.
- Validation failures return HTTP 422 (or 400) with the standard error shape (ADR-0015).

## Consequences

- Positive: one source of truth for runtime and compile-time contracts.
- Negative: slight bundle cost on the client for shared schemas; keep schemas small and tree-shakeable.
