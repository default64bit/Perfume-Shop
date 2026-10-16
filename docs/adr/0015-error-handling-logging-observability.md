# ADR-0015: Error handling, logging, observability

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

- Logging/monitoring MUST be self-hosted and deployed through Compose. The exact exception-monitoring UI/service is intentionally pending owner approval; until then, implement structured JSON application logs to stdout, Docker log rotation, correlation IDs, redaction, health/readiness endpoints, and actionable operational error records.
- Logs and exception events MUST redact phone numbers where unnecessary, OTPs, session cookies/tokens, payment credentials, full card/IBAN destinations, encryption keys, and provider request secrets. Do not log full request bodies for auth, payment, profile, or refund operations.
- Notification worker failures and dead-lettered deliveries are visible in an operational health surface and logs; transport failures never roll back domain state.
- Once an exception-monitoring service is selected, its Sentry-compatible SDK/ingest settings must remain server-only where possible and be configured to scrub payloads. Browser-side events may include public storefront errors only after an explicit privacy review.

- Server errors use `createError({ statusCode, statusMessage, data })`. Services throw typed domain errors (`NotFoundError`, `ConflictError`, ...) that a single Nitro error handler maps to HTTP.
- Standard error body: `{ statusCode, statusMessage, data: { code, fieldErrors? } }`. No stack traces or SQL in responses in production.
- Client: `app/error.vue` for fatal errors, `<NuxtErrorBoundary>` around risky widgets, user-friendly toasts for mutation failures.
- Logging: structured JSON logs on the server (consola reporter or pino), with a request id on every line. Log at boundaries and on failures; never log secrets, tokens, or personal data.
- Observability: Sentry (or equivalent) for client and server errors with release tagging; a `/api/health/live` endpoint for process liveness and a separate readiness endpoint that checks the required database/storage dependencies before the deployment is considered ready.
- Metrics and tracing via OpenTelemetry when traffic justifies it.

## Consequences

- Positive: consistent failures, debuggable production, safe error output.
- Negative: an extra service and some setup before it pays off.


The specific self-hosted exception-monitoring stack is still pending an owner choice. Do not add a monitoring product/container until that choice is recorded; the baseline logging, redaction, health and log-rotation requirements remain accepted.
