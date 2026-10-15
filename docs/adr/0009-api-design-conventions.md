# ADR-0009: API design conventions

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

- REST-style JSON endpoints under `server/api/`, resource-oriented plural nouns: `server/api/products/index.get.ts`, `[id].get.ts`, `index.post.ts`, `[id].patch.ts`, `[id].delete.ts`.
- Use method suffixes in file names; never one handler switching on method.
- Status codes: 200 read/update, 201 create, 204 delete, 400/422 validation, 401 unauthenticated, 403 unauthorized, 404 missing, 409 conflict.
- Lists are paginated by default (cursor-based for large or changing sets, offset only for small admin tables). Response shape: `{ items, nextCursor }`.
- JSON fields are `camelCase`; timestamps are ISO 8601 UTC strings; ids are opaque strings to the client.
- Never return raw DB rows by accident: map to explicit response types in the service layer so that internal columns (password hashes, internal flags) cannot leak.
- Breaking changes: prefer additive changes. If unavoidable, introduce `/api/v2/...` for that resource only. Since the only client is this app, breaking changes ship atomically with the client.
- Public or third-party-facing APIs get an OpenAPI description (Nitro supports generating one) before release.

## Consequences

- Positive: predictable endpoints, simple client code, no data leaks by default.
- Negative: explicit mapping adds boilerplate.
