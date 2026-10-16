# ADR-0005: Layered server architecture

- **Status:** Accepted
- **Date:** 2026-10-15

## Context

When route handlers contain SQL, validation, business rules, and response shaping, they become untestable and duplicated. We want a structure that stays clear as the backend grows, without enterprise-style overengineering.

## Decision

Server code is split into four layers with one-way dependencies:

```
server/api/*            HTTP only: parse + validate input, call a service, return result
server/services/*       Business logic and authorization rules, no HTTP types
server/repositories/*   All database access (Drizzle queries), no business rules
server/database/*       Drizzle client, schema, migrations
```

Rules:
- `api` → `services` → `repositories` → `database`. Never skip or reverse a layer.
- Route handlers are thin (about 10 to 20 lines) and wrapped in `defineEventHandler`. Use `getValidatedQuery` / `readValidatedBody` with zod schemas.
- Services receive plain arguments (and the authenticated user), not `H3Event`.
- Transactions are opened in services and passed to repositories.
- Explicit imports in `server/` for services and repositories (not auto-import) so dependencies stay visible.

## Consequences

- Positive: services are unit-testable without HTTP; DB changes stay in one place.
- Negative: more files for trivial CRUD. Simple read-only endpoints may call a repository through a one-line service, kept for consistency.
