# ADR-0010: Authentication and authorization

- **Status:** Accepted
- **Date:** 2026-10-16

## Context

The shop uses phone-number OTP authentication, needs short user/admin session lifetimes, immediate account-disablement revocation, permission changes effective on the next request, and server-enforced authorization. A secured cookie alone is not sufficient to provide reliable server-side revocation and activity tracking without checking authoritative server state.

## Decision

- Use `nuxt-auth-utils` to manage protected/sealed session cookies and related Nuxt session integration. The package is declared in `package.json`; the generated lockfile and installed module integration must be verified in the complete repository during tooling readiness.
- Authentication is phone + OTP only. Passwords are out of v1 scope; do not add password fields, password hashing, or password-reset flows.
- Persist a server-side session registry in PostgreSQL. The protected cookie contains only minimal session identity/reference data. Store authoritative session creation time, last activity time, revocation status, and user reference in the registry.
- On every authenticated request, validate the server-side session record and current user enabled/disabled state. Enforce both idle and absolute expiry: regular users 30 days idle / 90 days absolute; admins 30 minutes idle / 12 hours absolute. Only extend last activity after a valid authenticated request according to the session policy.
- Logout revokes the current server-side session and clears the cookie. Disabling an account revokes all of that account's sessions. Account deletion is not supported for any account in v1. Changes to role assignments/permissions must be reflected by the next request; current permissions are read from the database or a cache that is correctly invalidated before subsequent authorization checks.
- Session cookies use `httpOnly`, `secure` in production, and `sameSite=lax` at minimum. No OTP, provider secret, full refund destination, wallet balance, or other sensitive values may be placed in client-readable session fields.
- Phone numbers are normalized to canonical `+989XXXXXXXXX` format before storage, uniqueness checks, account lookup, and OTP throttling.
- Enforce authorization in server routes and services, never only in the UI. Use `requireUser(event)` plus explicit permission/ownership checks in service boundaries; route middleware in `app/middleware/` is for UX only.
- Default deny: API routes require auth unless included in an explicit public allowlist. Public OTP send responses must not reveal account existence.
- OTP controls include two-minute code expiry, at most ten attempts per code, 30-second resend interval with same-code resend until expiry, phone/IP rolling rate limits, and no CAPTCHA for v1 initially. Exact numbers are in `.specs/authentication/spec.md`. OTPs are five-digit numeric strings generated with a cryptographically secure generator. The owner explicitly accepts plaintext-at-rest storage for the active OTP challenge in v1 to support same-code resend; the value is cleared on use/expiry/invalidation and excluded from logs, audit, telemetry, outbox, and client-readable state.
- Default-admin bootstrap is idempotent and only creates the configured account if absent. Later environment changes do not silently mutate the existing admin. The default admin receives `super` and cannot be disabled or demoted. Account deletion is not supported for any account in v1.
- Admin permissions are seeded in code; every protected action performs server-side permission checks. The v1 permission catalog and append-only audit requirements live in `.specs/admin-accounts/spec.md` and `.specs/audit-log/spec.md`.

## Consequences

- Positive: server-side session records support per-session logout and immediate account-wide revocation while maintaining secure cookie transport.
- Positive: the database remains authoritative for user status and permissions, so role changes do not wait for cookie renewal.
- Negative: every protected request needs a session/account lookup or a carefully invalidated cache; session activity writes must be designed to avoid excessive database writes.
- Negative: the implementation must secure the session registry and ensure cookie max-age and database expiry remain consistent.

## Verification requirements

- Tests cover OTP success/failure/expiry, same-code resend, phone normalization, per-phone/IP rate limits, enumeration resistance, and disabled account behavior.
- Tests prove logout revokes only the current session, account disablement revokes every session, and permission changes take effect on the next protected request.
- Tests cover regular/admin idle expiry and absolute lifetime.
- Authorization tests prove UI-hidden actions are still denied by the server without the matching permission.
- No password-authentication path is introduced in v1.

## Amendment 2026-10-18 (auth contract, sign-in dialog, rendering)

Recorded by the wayfinder shell effort; the original decision above stays in force except where stated.

- **Own session read.** `GET /api/v1/auth/session` (always 200; `{ loggedIn: false }` or `{ loggedIn: true, user: { givenName, familyName, isAdmin, permissions } }`, no id/phone/wallet/status) plus an own `useAuthSession()` composable replaces the module's `/api/_auth/session`; `auth.loadStrategy` is `'none'`, `sessionHeader` is `false`, and the module routes are neutralised. `nuxt-auth-utils` remains for sealing and cookie helpers. The server stays authoritative; `permissions` are UX gating only.
- **Cookie.** The cookie holds only `{ secure: { token }, user: { id } }`; `cookie.maxAge` is set per issue from `absolute_expires_at`. Because h3/auth-utils mark cookies `Secure` in every environment, `Secure` is made environment-dependent: mandatory on every HTTPS deployment, off only for local `http` development. This refines "secure in production" above.
- **Lifetime.** The policy follows the account's current role (admin 30 min idle / 12 h absolute whenever a role is held, even for older user-policy rows); demotion revokes sessions; activity writes are throttled to once per 60 s per session; verify while signed in revokes the browser's current session and issues a fresh one; the cleanup job nulls `code` on expired challenges.
- **Endpoints and errors.** `otp/request` (also resend), stateless `otp/verify` (registers new phones), `logout` (POST, 204, idempotent), `session`; non-enumerating error codes in `.specs/authentication/spec.md`; `testCode` only for mock + `APP_ENV` in {`local`,`test`}; disabled accounts are indistinguishable from undelivered SMS.
- **Cross-cutting.** CSRF is ADR-0026, CSP is ADR-0025, rendering and `private, no-store` auth responses are ADR-0023.
