# ADR-0022: Durable notification delivery with Telegram admin alerts

- **Status:** Accepted
- **Date:** 2026-10-16
- **Deciders:** Product owner and engineering owner
- **Related:** `.specs/notifications/spec.md`, `.specs/shop-content/spec.md`, `.specs/audit-log/spec.md`

## Context

V1 needs customer order SMS notifications, a persisted in-system admin notification inbox, and an opt-in Telegram Bot for admin attention alerts. Notification transport failure must not change committed order/payment/refund state. Repeated gateway callbacks or duplicate state-transition requests must not produce duplicate logical notifications. Telegram subscription must verify phone ownership and active admin status.

## Decision

Use a durable, idempotent notification-event/outbox record created transactionally with the business event where feasible. Channel delivery (SMS and Telegram) is performed after the domain transaction commits. Track per-channel delivery attempts/results independently from the source business state. Use an idempotency key derived from the source transition/event and channel. Retry transient channel failures with bounded backoff without duplicating the logical notification. Persist in-system admin notifications as the durable source for dashboard/inbox UX, with read state stored per admin so one admin's read action cannot change another admin's unread count.

The application uses a stable provider-agnostic `SmsProvider` contract accepting semantic event key, locale, recipient, and typed variables. For external vendors with provider-managed templates, the adapter maps event+locale to a provider template name/ID and supplies at most three token values in the configured order. A future in-house SMS adapter may render approved localized content itself without changing application-facing consumers. Business/auth services never call a vendor directly. OTP codes are excluded from outbox payloads, logs, audit records and telemetry; only the active server-side OTP challenge may retain the code as plaintext for at most its two-minute lifetime, an explicitly accepted v1 trade-off. Vendor choice and external template identifiers remain deferred until selection/configuration.

Customer OTP is a separate authentication flow and is not routed through this notification outbox unless a future spec explicitly changes that boundary. Telegram is an additional alert channel; it does not authenticate or authorize admin-panel requests. Messages must minimize personal data and never contain secrets or full refund destinations.

## Amendment (2026-10-24, wayfinder map GitHub #213)

- **Channels behind one interface.** In-app (`notifications`) is the always-on base record. External admin channels implement one `AdminNotificationChannel` contract (Telegram only in v1; admin SMS and email stay out of scope but can be added as adapters without changing domain code). Each admin chooses per channel (default on) and one message language. A channel unavailable by configuration, an env kill switch or an automatic circuit breaker gets no new rows, and its queued rows are closed as `skipped`. Customer SMS is never skipped by channel health.
- **Telegram updates by long polling only**, inside the notification worker in its own loop, with a PostgreSQL advisory lock guaranteeing one consumer per token, behind a `TelegramUpdateSource` interface so a webhook can be added later. An Iran-hosted VPS cannot receive Telegram webhooks without a relay abroad.
- **Telegram-only outbound proxy:** an optional HTTP(S) CONNECT proxy used only for Bot API calls through a per-agent `node:https` proxy (Node ≥ 24.5); no SOCKS and no global proxy variables, so Zarinpal and GlitchTip are never proxied.
- **The bot is optional everywhere**, production included; missing or bad configuration makes the channel "not configured" and never blocks startup or readiness.
- Details: `.specs/notifications/spec.md`, `.specs/telegram-bot/spec.md`, `.specs/admin-notifications/spec.md`.

## Amendment (2026-11-07, wayfinder map GitHub #422)

- **A second external admin channel, browser Web Push (`push`)**, implements the same `AdminNotificationChannel` contract; ADR-0034 records the decision. The contract's `addressFor` becomes `addressesFor` (a list), so a channel can fan out one outbox row per address (one per browser for push; Telegram keeps zero or one). The dedupe key becomes `<channel>:<notificationId>:<address>`. Push is optional everywhere, like Telegram: missing VAPID keys make it "not configured" and never block startup or readiness.

## Consequences

- Payment, order, cancellation, refund, or review mutations are not rolled back because a channel is down.
- Operators can see unsent/failed channel deliveries and diagnose transport problems.
- The implementation needs a durable event identifier, delivery state, retry policy, and safe retention policy.
- Notification payloads need privacy review and must contain references rather than copied sensitive records.

## Alternatives considered

- **Send SMS/Telegram inline before committing a business transaction:** rejected because a transport failure could affect user-visible business operations and duplicate callbacks could send duplicate messages.
- **Fire-and-forget asynchronous calls without persisted state:** rejected because process restarts could lose notifications and failures would be difficult to observe.
- **Use Telegram as the sole admin task tracker:** rejected because not every admin will subscribe and the application needs an authoritative in-system queue.

## Implementation constraints and verification

- Use the dedicated Compose notification-worker process from the same repository; do not send external notifications inline inside the business transaction.
- The PostgreSQL outbox is the durable source. Implement safe row claims/leases, graceful shutdown, recovery after process restarts, per-channel state, and stable idempotency keys.
- Use the approved maximum of five total delivery attempts with bounded exponential backoff for transient SMS/Telegram transport failures. Zarinpal verification is outside this retry policy and MUST NOT be retried automatically.
- Delivery failures must remain visible in structured logs and an operational health/status surface. A failed external delivery must not roll back the source business mutation.
- Retain successful delivery payload/destination details for 90 days and terminal-failure payload/destination details for 180 days; then purge sensitive payload/destination fields while retaining minimum delivery/source/idempotency metadata required for correctness. Do not implicitly purge in-system notifications or authoritative domain/audit records.
- Before release, test duplicate source events, worker crash/restart, provider timeout, exhausted attempts, Telegram unsubscribe/rebind, per-admin read-state isolation, every required locale/event template mapping, the three-token limit, retention cleanup, and sensitive-data redaction.
