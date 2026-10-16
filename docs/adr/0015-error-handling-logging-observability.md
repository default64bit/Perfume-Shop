# ADR-0015: Error handling, logging, observability

- **Status:** Accepted
- **Date:** 2026-10-16

## Context

The shop needs production exception visibility without sending customer/business data to a third-party SaaS. The owner approved a self-hosted stack that fits the single-VPS Docker Compose deployment.

## Decision

- Use **GlitchTip** as the v1 self-hosted Sentry-compatible exception-monitoring service, deployed with Docker Compose. Pin a reviewed GlitchTip image version; the current handoff baseline is `glitchtip/glitchtip:v6.2.6`, which MUST be validated against the target architecture before production. GlitchTip uses a separate logical PostgreSQL database and credentials from the perfume-shop application.
- Use the official Sentry Nuxt SDK (`@sentry/nuxt`) for compatible client/server exception capture, pointed at the self-hosted GlitchTip DSNs. Runtime DSNs are environment configuration. Missing DSNs in local/test are allowed; core app behavior and CI MUST NOT depend on GlitchTip being available. Exception reporting failures MUST NOT fail business requests.
- GlitchTip's user registration is disabled after an initial authorized monitoring admin has been provisioned. The monitoring UI is reachable only via the configured HTTPS `ERRORS_DOMAIN`, protected by GlitchTip authentication. No public unauthenticated project-management endpoints are exposed. A one-time bootstrap procedure provisions the first monitoring admin.
- Start with structured JSON application logs to stdout, Docker log rotation, correlation IDs, useful health/readiness endpoints, and explicit redaction. No Prometheus/Grafana or centralized log product is required for v1.
- Logs and exception events MUST redact OTPs, session cookies/tokens, phone numbers where unnecessary, payment credentials, full card/IBAN destinations, encryption keys, provider secrets, and unnecessary request/user data. Do not log full request bodies for authentication, payment, profile, or refund operations. Disable default PII collection in the SDK and add event/breadcrumb scrubbing before submission.
- Notification worker failures and terminal/dead-lettered deliveries are visible in an operational health surface and logs; transport failures never roll back domain state.
- Server errors use `createError({ statusCode, statusMessage, data })`. Services throw typed domain errors (`NotFoundError`, `ConflictError`, ...) that a single Nitro error handler maps to HTTP.
- Standard production error bodies are `{ statusCode, statusMessage, data: { code, fieldErrors? } }`. No stack traces or SQL in responses in production.
- Client: `app/error.vue` for fatal errors, `<NuxtErrorBoundary>` around risky widgets, and user-friendly toasts for mutation failures.
- Structured logs are emitted server-side in JSON with a request/correlation ID on every application log line. Log at boundaries and on failures, not on every successful internal operation.
- `/api/health/live` checks process liveness. A separate readiness endpoint checks dependencies required for the app to serve traffic (PostgreSQL and required private-storage access). GlitchTip outages MUST NOT make the application unready; errors can temporarily be buffered/reported as best effort.
- Metrics and distributed tracing via OpenTelemetry are deferred until real traffic or a specific operational need justifies them.

## Consequences

- Positive: owner-controlled exception data, practical production debugging, and one compose-managed observability UI.
- Negative: GlitchTip consumes VPS resources and requires upgrades, database management, access control, and retention policy.

## Validation requirements

Before production, verify GlitchTip event ingestion with a test event; ensure registration is disabled; create the initial admin; verify client/server DSNs; prove redaction for synthetic phone/OTP/IBAN values; and verify application/CI behavior succeeds when DSNs or GlitchTip are unavailable.
