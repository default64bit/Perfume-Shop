# Monitoring, HTTPS ingress, and optional off-host backups

## Self-hosted exception monitoring

- GlitchTip is the approved v1 self-hosted exception-tracking UI/backend, deployed in the main Docker Compose project. Use a pinned image tag (initial baseline `glitchtip/glitchtip:v6.2.6`; verify the tag against official release notes before production updates).
- GlitchTip uses its own PostgreSQL logical database and login role within the existing PostgreSQL service. It does not use the perfume-shop application database or application role. The `monitoring-db-init` one-shot job idempotently creates the role/database and refuses to silently take over a database owned by another role.
- V1 uses GlitchTip's embedded worker mode to minimize service count. Valkey/Redis is optional and is not required in the starter deployment. Event retention defaults to 90 days and is configurable.
- GlitchTip's user registration is disabled after the initial monitoring admin has been provisioned. Create the first monitoring admin via the documented one-time CLI bootstrap procedure, then verify sign-in and registration is disabled. The UI is exposed only through the configured `ERRORS_DOMAIN` behind Caddy/TLS; the direct container port is loopback-only for local administration.
- `@sentry/nuxt` is the app-side Sentry-compatible SDK. Browser and server DSNs are runtime config. Missing DSNs or GlitchTip downtime in local/test MUST NOT fail CI or break application requests. The server DSN is secret; the browser DSN is public client configuration by design. Disable default PII capture and scrub sensitive events/breadcrumbs.
- Keep JSON logs, request/correlation IDs, container log rotation, health endpoints, and PII/secret redaction even when GlitchTip is available. GlitchTip MUST NOT become a hard dependency for app readiness, core Compose startup, database preparation, CI, or deployment. Its environment interpolation, database initialization, container start, and Caddy routing must be arranged so a missing/misconfigured GlitchTip does not block core services; the errors hostname may return an operational error until monitoring is repaired.

## Caddy and Let's Encrypt HTTPS

- Caddy is the only internet-facing application ingress. Its `edge` Compose profile publishes ports 80/443 (plus UDP 443 for HTTP/3 if enabled). PostgreSQL, RustFS, GlitchTip's direct port, and Nuxt's direct port are loopback-only or internal-network-only.
- `Caddyfile` contains separate routes for the shop domain, media domain, and GlitchTip errors domain. The media host proxies only `GET`/`HEAD` for paths under the configured public-media bucket; other S3 paths are rejected. The private bucket remains private and accessible to the server-side app identity only.
- Caddy is configured to use the Let's Encrypt production ACME directory and automatically obtain/renew certificates. Persist Caddy `/data` and `/config` volumes across container recreation.
- Before enabling `edge` on a VPS, point A/AAAA DNS records for all configured domains at the host, allow inbound TCP 80/443 (and UDP 443 if used), configure `SITE_DOMAIN`, `MEDIA_DOMAIN`, `ERRORS_DOMAIN`, and `ACME_EMAIL`, and ensure the public media URL matches the media hostname/bucket path. Real domains are deployment configuration, not hardcoded repository constants.
- The app is still started behind the proxy when Caddy is not enabled locally; production `just deploy` validates a non-placeholder `SITE_DOMAIN`. HTTPS certificate issuance cannot be validated until a real domain and public DNS/port reachability are available.

## Optional external backups

- Approved target: pgBackRest with PostgreSQL point-in-time recovery into an S3-compatible destination, plus a separate off-host copy/replication of RustFS objects. Keep endpoint, bucket, region, and credentials in deployment-only environment/secrets.
- The external destination is intentionally not selected/configured yet. It is optional. Missing `BACKUP_S3_*` values emit a clear warning but MUST NOT fail dependency installation, CI, `just predeploy-check`, Compose configuration/startup, application readiness, or deployment. `just backup-status` is advisory and always exits successfully.
- Until a destination and automated job are configured and a restore drill succeeds, do not claim that the one-hour RPO/four-hour RTO or off-host retention targets are being met. Once configured, implement scheduled encrypted backups, 7 daily/4 weekly/12 monthly retention, PITR, and monthly restore tests.
- Backups are not stored only on the production VPS or only in the same RustFS instance they are intended to protect. A backup-target outage does not block normal shop traffic; it creates an operational warning that remains visible until recovered.

## Failure-isolation requirement

GlitchTip is valuable but not a core runtime dependency. GlitchTip environment variables use optional Compose interpolation; monitoring DB creation and service startup are best-effort. The application database preparation flow does not invoke monitoring setup. The Caddy service has no startup dependency on GlitchTip. Core application startup, CI, readiness, and deploy verification must pass when the GlitchTip service or DSNs are unavailable; the errors hostname may temporarily return an error until monitoring is repaired.
