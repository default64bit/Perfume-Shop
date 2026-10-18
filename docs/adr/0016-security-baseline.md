# ADR-0016: Security baseline

- **Status:** Accepted (CSRF bullet amended by ADR-0026; CSP supplemented by ADR-0025)
- **Date:** 2026-10-15

## Decision

- Add `nuxt-security` for security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy), request size limits, rate limiting, and CSRF protection on state-changing requests. Tune the CSP rather than disabling it.
- Validate all input (ADR-0008), authorize on the server (ADR-0010), and use parameterized queries only (Drizzle does this; no string-built SQL).
- Escape by default: no `v-html` with untrusted content; if needed, sanitize with DOMPurify.
- Cookies: HttpOnly, Secure, SameSite. CORS: closed by default, allowlist explicitly.
- Dependencies: Renovate or Dependabot with grouped weekly updates; `pnpm audit` in CI (fail on high/critical with reachable paths; document accepted risks); lockfile committed; install scripts reviewed (approve only what is needed).
- File uploads, if added: size/type limits, storage outside the web root, malware scanning as required.
- Follow the OWASP ASVS L1 checklist before the first public release.

## Consequences

- Positive: strong defaults against common web attacks.
- Negative: a strict CSP needs work with third-party scripts and inline styles.
