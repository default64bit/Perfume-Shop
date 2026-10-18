# ADR-0026: CSRF protection by request-origin checks

- **Status:** Accepted
- **Date:** 2026-10-18
- **Deciders:** Product owner (wayfinder auth API contract ticket)
- **Amends:** ADR-0016 (its CSRF bullet is replaced by this mechanism; the rest of ADR-0016 stands)

## Context

ADR-0016 says `nuxt-security` provides CSRF protection. Research found that `nuxt-csurf` is off by default, skips `DELETE`, is unsupported on prerendered/cached pages (the token lives in per-request DOM) and would replay one cookie/token from a cached `swr` entry. The sign-in dialog and sign-out live on shared-cached pages.

## Decision

- `nuxt-security` CSRF stays off. One Nitro middleware protects every `POST`/`PUT`/`PATCH`/`DELETE` under `/api/v1/**`: allow `Sec-Fetch-Site` of `same-origin` or `none`; if absent require `Origin` to match the configured site origin; if both are absent respond 403 `csrf_rejected`.
- Any request with a body, and logout (which sends `{}`), must send `Content-Type: application/json`.
- The session cookie is `HttpOnly` and `SameSite=Lax`; sign-out is `POST`, never `DELETE`. Provider POST callbacks that must accept cross-site calls are on an explicit allowlist owned by the payment spec.

## Alternatives considered

- Per-request token endpoint: adds a round trip and a cache-sensitive secret.
- Make every page uncached SSR: contradicts ADR-0023 and Constitution VIII.

## Consequences

- Positive: works from cached HTML; covers `DELETE` by forbidding it for sign-out; uniform across the API.
- Negative: relies on browsers sending Fetch-Metadata or `Origin`; tests must set `Origin`.
