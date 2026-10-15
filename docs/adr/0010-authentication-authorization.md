# ADR-0010: Authentication and authorization

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

Auth is the highest-risk code in the app. We prefer a maintained solution over hand-rolled crypto and session handling.

## Decision

- Authentication: use `nuxt-auth-utils` (sealed, encrypted cookie sessions, OAuth providers, password helpers) for a first-party app. If we later need organizations, 2FA/passkeys, or many providers out of the box, evaluate Better Auth and supersede this ADR.
- Passwords: hashed with the provider's helper (scrypt/argon2); never stored or logged in plain text.
- Sessions: HTTP-only, Secure, SameSite=Lax cookies; short-lived with refresh policy documented.
- Authorization is enforced on the server in services (role/ownership checks), never only in the UI. Route middleware in `app/middleware/` is for UX only.
- Provide `server/utils/auth.ts` with `requireUser(event)` and `requireRole(event, role)` helpers used by handlers; services take the user as a parameter.
- Default deny: new API routes under `server/api/` require auth unless listed in an explicit public allowlist.
- Rate limit login, signup, and password reset endpoints.

## Consequences

- Positive: less custom security code; clear enforcement point.
- Negative: coupled to the chosen library's session model; migration needs a plan.
