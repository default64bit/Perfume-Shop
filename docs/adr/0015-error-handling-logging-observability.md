# ADR-0015: Error handling, logging, observability

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

- Server errors use `createError({ statusCode, statusMessage, data })`. Services throw typed domain errors (`NotFoundError`, `ConflictError`, ...) that a single Nitro error handler maps to HTTP.
- Standard error body: `{ statusCode, statusMessage, data: { code, fieldErrors? } }`. No stack traces or SQL in responses in production.
- Client: `app/error.vue` for fatal errors, `<NuxtErrorBoundary>` around risky widgets, user-friendly toasts for mutation failures.
- Logging: structured JSON logs on the server (consola reporter or pino), with a request id on every line. Log at boundaries and on failures; never log secrets, tokens, or personal data.
- Observability: Sentry (or equivalent) for client and server errors with release tagging; a `/api/health` endpoint (liveness) and `/api/ready` (checks DB) for the platform.
- Metrics and tracing via OpenTelemetry when traffic justifies it.

## Consequences

- Positive: consistent failures, debuggable production, safe error output.
- Negative: an extra service and some setup before it pays off.
