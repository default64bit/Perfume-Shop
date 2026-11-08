# Notifications

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Deliver customer-facing order SMS notifications and actionable admin notifications through the admin panel, an in-system notification inbox, an opt-in Telegram Bot subscription, and opt-in browser push on each admin's devices. OTP SMS used for authentication remains governed by `.specs/authentication/spec.md` and is not an order notification.

## Requirements

### Requirement: Authoritative state is visible in the application

Order details and admin queues MUST derive from authoritative order/payment/refund/review records. Notifications are supporting signals; delivering or failing to deliver a notification MUST NOT change the business state or substitute for a persisted state transition.

### Requirement: Customer transactional SMS

V1 MUST support customer SMS notifications for these events:

- Payment successfully received / order becomes paid.
- Order marked shipped.
- Order marked delivered.
- Cancellation request approved.
- Cancellation request rejected.
- Full refund recorded as completed (also a recorded reconciliation return).
- Refund details needed (the admin chose a bank transfer, or a reconciliation admin asked for return details).

The catalog (event key, tokens in order, draft English copy; each event has `fa` and `en` templates):

| Event key | Tokens | Draft (en) | Dedupe key |
| --- | --- | --- | --- |
| `order.paid` | number, total | "Order {1} is confirmed. Paid: {2} Toman." | `sms:order.paid:<orderId>` |
| `order.shipped` | number, tracking code | "Order {1} has shipped. Tracking code: {2}." | `sms:order.shipped:<orderId>` |
| `order.shipped_untracked` | number | "Order {1} has shipped." | `sms:order.shipped:<orderId>` (shared) |
| `order.delivered` | number | "Order {1} is marked delivered." | `sms:order.delivered:<orderId>` |
| `order.cancellation_approved` | number | "Your cancellation of order {1} was approved. Your refund follows." | `sms:order.cancellation_approved:<requestId>` |
| `order.cancellation_rejected` | number | "Your cancellation request for order {1} was declined. See the reason in your orders." | `sms:order.cancellation_rejected:<requestId>` |
| `order.refund_details_needed` | number | "Add your card or IBAN in order {1} so the shop can send your money back." | `sms:order.refund_details_needed:refund:<refundId>` or `…:case:<caseId>` |
| `order.refund_completed` | number, amount | "We sent back {2} Toman for order {1}." | `sms:order.refund_completed:refund:<refundId>` or `…:case:<caseId>` |

Two shipped templates exist because providers reject empty tokens. The cancellation-rejection reason is **never** in the SMS. Tokens are formatted for the order's checkout locale when queued (Persian digits and `٬` grouping for `fa`, Western digits and commas for `en`; a tracking code as typed). A top-up credited after review sends no SMS.

OTP messages are authentication-only and MUST use the authentication provider flow. Admin SMS and admin email notifications are explicitly out of scope. Each event MUST be generated at most once logically for its source transition. Notification sending MUST be idempotent so callback duplication or a repeated state-transition request does not send duplicate SMS messages. SMS provider errors MUST NOT roll back a successful order/payment/state transition; the notification attempt/result must be recorded for operational visibility and safe retry under a bounded implementation policy.

All customer order SMS MUST be sent to the purchaser's verified account/sign-in phone snapshotted at order creation. A later change to the user's verified account phone MUST NOT alter the destination for existing orders; new orders snapshot the new verified phone. The purchaser phone is not an order-editable unverified destination. The delivery recipient phone MUST NOT be substituted as the SMS destination, because the recipient may be a gift recipient who did not place the order. The checkout-selected locale MUST be snapshotted on the order and used to select the transactional SMS template language. V1 has no customer-facing opt-out toggle for required transactional order-state SMS; marketing SMS is out of scope. OTP language/behavior remains governed by `.specs/authentication/spec.md`.

### Requirement: SMS uses a provider-agnostic interface and semantic events

The application MUST expose a stable `SmsProvider` interface. Authentication and notification services submit a semantic event key, locale (`fa`/`en`), recipient, and typed variables; application/business services MUST NOT call vendor SDKs directly. The chosen provider implementation is selected through server-only configuration. The production provider is Kavenegar (see "Requirement: Production SMS provider: Kavenegar"); production MUST fail configuration validation until the real adapter and its required event/locale configuration are supplied.

For an external provider that uses provider-managed templates, the adapter maps event+locale to the provider template name/ID and supplies no more than three token values in the provider-required order. Template identifiers and mappings are code/deployment configuration, not editable through the shop admin panel. A future in-house SMS adapter may render approved localized message content itself behind the same interface, using the same event keys and typed variables; switching to it MUST NOT require changes to order/auth domain services or notification events. Required semantic events cover OTP and the eight order templates above for `fa`; each also has an `en` slot, and an empty `en` slot falls back to the `fa` template with a startup warning (decided for Kavenegar, 2026-11-03) (new env mappings `NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_{FA,EN}` and `NUXT_SMS_TEMPLATE_REFUND_DETAILS_NEEDED_{FA,EN}`). OTP codes MUST never be written to the notification outbox, logs, audit records, telemetry, or durable notification records.

#### Scenario: Localized template is selected

- **WHEN** the application sends an OTP or order SMS for a known event and locale
- **THEN** the selected adapter maps the semantic event and locale to the configured provider template with no more than three token values, or renders the approved localized message through the in-house implementation

#### Scenario: Required mapping is missing

- **GIVEN** production SMS is enabled but a required `fa` event template mapping is missing or invalid
- **WHEN** production configuration is validated
- **THEN** validation fails rather than sending an arbitrary body or a different event's template (an empty `en` slot is the one allowed, warned fallback to the same event's `fa` template)

#### Scenario: Provider template transport fails

- **WHEN** the provider's template API returns an error
- **THEN** the notification transport policy records/retries the failure without rolling back the domain transition

#### Scenario: Order becomes paid

- **WHEN** an order transitions to `paid` after verified settlement
- **THEN** one logical customer SMS notification is queued for the purchaser's verified account phone, without affecting settlement if SMS delivery fails

#### Scenario: A payment callback is duplicated

- **WHEN** a duplicate callback repeats an already-processed paid transition
- **THEN** it does not create a duplicate logical SMS notification

#### Scenario: Purchaser changes account phone after ordering

- **GIVEN** an order has a purchaser-phone snapshot and the user later verifies a new account phone
- **WHEN** an SMS event is sent for the existing order
- **THEN** it is sent to the original order-time verified phone snapshot; new orders use the latest verified account phone

#### Scenario: Order recipient is a gift recipient

- **WHEN** the order's delivery recipient phone differs from the purchaser's verified account phone
- **THEN** order SMS notifications go only to the purchaser's verified account phone

### Requirement: Actionable admin queues and in-system notifications

The admin dashboard MUST surface work requiring attention and MUST provide an in-system notification inbox. V1 attention types include:

- Paid orders awaiting processing.
- New cancellation requests requiring review.
- Uncertain or late payment results requiring reconciliation.
- Approved refunds not yet recorded as completed.
- Reviews awaiting moderation.
- Contact messages waiting for a reply.

The attention catalog (one `notifications` row each, created and resolved in the same transaction as the source change; Dashboard counts stay in the deferred Dashboard effort):

| Type | Created when | Permission | Resolved when | Link | Dedupe key |
| --- | --- | --- | --- | --- | --- |
| `order.awaiting_processing` | order → `paid` (settlement or wallet-only creation) | `manage-order-fulfillment` | order leaves `paid` | `/admin/orders/{id}` | `attention:order-paid:<orderId>` |
| `cancellation.requested` | request filed | `review-cancellation-requests` | approved or rejected | `/admin/orders/{orderId}` (request panel) | `attention:cancellation:<requestId>` |
| `refund.awaiting_completion` | paid order → `cancelled` | `issue-refunds` | order → `refunded` | `/admin/orders/{id}` (refund panel) | `attention:refund:<orderId>` |
| `refund.details_added` | shopper first submits refund or return details | `issue-refunds` (refund) / `resolve-payment-reconciliation` (return) | refund or return recorded | refund panel / `?case=<id>` | `attention:details:refund:<refundId>` or `…:case:<caseId>` |
| `reconciliation.needs_review` | an `unknown`, `late_success`, `amount_mismatch` or `duplicate_success` case opens | `resolve-payment-reconciliation` | case resolved | `/admin/payment-reconciliation?case=<id>` | `attention:case:<caseId>` |
| `review.awaiting_moderation` | review submitted (pending) | `moderate-reviews` | verified or rejected | `/admin/reviews?review=<id>` | `attention:review:<reviewId>` |
| `contact.message_waiting` | a contact message is stored (in the same transaction as the message) | `manage-shop-content` | the message is marked handled | `/admin/shop-content?tab=messages&message=<id>` | `attention:contact-message:<messageId>` |

A later change of refund details creates no new item. Reviews already pending when this ships get no backfill. The `contact.message_waiting` item has source type `contact_message` and **no tokens at all**: tokens must be non-personal, so the sender's name, phone and text never appear in the inbox row, the outbox payload or the Telegram alert. Its draft copy is `en` "A contact message is waiting for a reply." with a Persian equivalent, its inbox title is "Contact message waiting", and the external Telegram message uses exactly that generic sentence plus the Open in admin link (all draft and unapproved). Opening the message in the admin does not mark the inbox item read; only clicking the inbox item does, and marking the message handled resolves the item for every admin. A purge of personal details never reopens or deletes the item. Each row carries at most three **non-personal** `tokens` (order number, amount, case type, perfume name) from which the inbox and external channels render text.

Each actionable item MUST link to the relevant admin record and show current status. Read/unread state MUST be per admin: marking a notification read by one admin MUST NOT mark it read for another admin. The unread count in each admin's inbox MUST be calculated independently. Marking read MUST NOT close or resolve the underlying business task. Resolving an underlying task MUST update its source record and remove it from the unresolved dashboard queue. Notifications MUST be linked to a stable source-event/record so repeated delivery does not create duplicate logical entries.

#### Scenario: One admin reads a notification

- **GIVEN** the same actionable notification is visible to two admins
- **WHEN** the first admin marks it read
- **THEN** it becomes read only in that admin's inbox; the second admin's unread state remains unchanged and the underlying task remains open until its source record is resolved

### Requirement: Telegram Bot subscription for admins

V1 MUST provide a Telegram Bot through which an active admin can subscribe to admin notifications. Admins may start the bot and complete a phone verification flow. The service MUST match the verified canonical Iranian phone (`+989XXXXXXXXX`) to an active admin account. A non-admin or disabled account MUST receive a neutral message that the account is not eligible for admin notifications and MUST NOT be subscribed. The bot MUST not disclose which phone numbers belong to admin accounts.

**Security requirement:** a freely typed phone number alone is not sufficient proof of ownership because another person could submit an admin's known phone number. The preferred flow is a Telegram contact-sharing action where the shared contact is the sender's own contact; verify that the Telegram contact's `user_id` matches the sender's Telegram user ID and that its normalized phone matches the active admin record. If contact sharing is unavailable, require a separate verified challenge before linking. Never link a Telegram chat based solely on an unverified typed number.

An active admin whose Telegram binding is active and whose Telegram channel choice is on MUST receive each admin attention notification produced by this system **for which that admin currently holds the notification type's required permission** (for example `resolve-payment-reconciliation` for reconciliation items, `moderate-reviews` for review moderation), while the Telegram channel is operational (see "Admin notification channels"). The same permission scoping applies to the in-system inbox, and an admin's unread count covers only unresolved notifications visible to them. V1 has per-channel choices only, no per-notification preference matrix. The bot itself (polling, commands, verification, rebind, message format and errors) is specified in `.specs/telegram-bot/spec.md`. If an admin has not subscribed, in-system notifications still work normally. Admin notifications MUST omit full refund destinations, OTP values, secrets, payment credentials, and unnecessary customer personal data. Where feasible, a notification may include an authenticated admin-panel deep link; the Telegram message itself MUST NOT grant application authorization.

The bot MUST support a safe stop/unsubscribe command. Unsubscribing disconnects Telegram delivery only and MUST NOT change admin privileges or disable in-system notifications. Admin disablement/demotion or phone changes MUST invalidate a subscription until the user's active-admin status and phone binding are confirmed again. Each admin manages only their own Telegram subscription through the bot; V1 MUST NOT include an admin-panel interface for viewing or revoking other admins' subscriptions. Each admin may have at most one active Telegram identity/chat binding. An authorized rebind requires the admin to repeat the ownership verification flow and invalidates the prior binding.

#### Scenario: Active admin shares a matching Telegram contact

- **WHEN** a Telegram sender shares their own contact and the normalized phone matches an active admin account
- **THEN** the bot stores a subscription bound to that admin and Telegram sender/chat identity and confirms subscription; any previously active binding for that same admin is invalidated

#### Scenario: Non-admin submits a phone

- **WHEN** the shared contact does not match an active admin account or is not the sender's own Telegram contact
- **THEN** the bot refuses the subscription without disclosing admin-account existence

#### Scenario: An admin attention item is created

- **WHEN** a supported admin attention event is committed
- **THEN** an in-system notification is persisted and one Telegram delivery is queued for every admin who holds its permission, has an active binding and has Telegram on, while the channel is operational

#### Scenario: Telegram delivery fails

- **WHEN** Telegram is unavailable or a bot request fails
- **THEN** the underlying business task and in-system notification remain available; Telegram delivery can be retried safely without duplicate logical notifications

### Requirement: Events are written in the source transaction

One server helper, `recordNotificationEvent(tx, …)`, MUST insert the `notifications` row (attention types) and its outbox rows with `ON CONFLICT (dedupe_key) DO NOTHING`, always inside the caller's transaction; `resolveAttention(tx, dedupeKey)` sets `resolved_at` once. A repeated transition, callback or replay therefore writes nothing new. Every external channel keeps the five-attempt backoff (60 s, 5 min, 15 min, 1 h, then terminal). A failed or terminal send never touches business state. OTP keeps bypassing the outbox.

#### Scenario: Business transaction rolls back

- **WHEN** an order settlement fails after `recordNotificationEvent` ran inside it
- **THEN** neither the notification nor its outbox rows exist

### Requirement: Admin notification channels

**In-app is the base record, not a provider:** every attention event always writes its `notifications` row, which is the inbox and the source of truth; admins cannot turn it off. **External channels** implement one `AdminNotificationChannel` contract registered in one typed list: `key` (`telegram` and `push` in v1; `sms` and `email` reserved and **out of scope in v1**), `availability()` → `operational | not_configured | disabled | degraded`, `addressesFor(adminUserId)` → the admin's addresses on that channel, empty when the admin is unreachable (Telegram: zero or one chat; push: one subscription id per **admin push device**), `render(eventKey, tokens, locale, link)`, `send(message)` → the existing `DeliveryResult` (which gains optional `retryAfterSeconds`). The worker dispatches by `channel` through the registry. A later admin SMS is one adapter wrapping `SmsProvider` plus templates and a registry entry; email is an `email` enum value plus an adapter; neither changes domain services or events.

**Preferences:** `admin_notification_channel_preferences (admin_user_id, channel, enabled, updated_at)`, primary key `(admin_user_id, channel)`; a missing row means **on**. Each admin also has one **message language** (`fa` default, `en`) for all external channels. Changes are audited as `admin_notification_preference.update`. The settings page is in `.specs/admin-notifications/spec.md`.

**Availability:** a channel is unavailable when (1) **not configured** (required config missing; never blocks startup or readiness), (2) **disabled** by the per-channel env kill switch (`NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED=false`, `NUXT_ADMIN_CHANNEL_PUSH_ENABLED=false`, on restart), or (3) **degraded**: `notification_channel_health (channel, status, since, consecutive_failures, last_failure_category, next_probe_at)` trips after 10 consecutive transient failures across the channel, or at once on a credential failure; while degraded the worker probes every 5 minutes (Telegram `getMe`; push: a VAPID-signed empty push to a made-up FCM subscription that must answer `404`/`410`), and one success restores `operational`. Each change writes a structured log line and a GlitchTip event.

**Fan-out:** at event commit, for each active admin holding the type's permission and each registered external channel, one outbox row is created only when the channel is operational, the admin's choice is on and the admin is reachable; one row per address, storing `recipient_user_id`, the address snapshot and the admin's message language (dedupe `<channel>:<notificationId>:<address>`). At send time everything is re-checked, plus the item being unresolved and the address still among the admin's `addressesFor`; any miss closes the row as **`skipped`** (`skipped_at`, category `channel_unavailable`, `preference_off`, `recipient_ineligible` or `resolved_before_send`). While a channel is unavailable, new events create no rows for it and rows already queued are closed at once as `skipped`/`channel_unavailable`; after recovery nothing is replayed. External admin messages carry at most three non-personal tokens and never a customer name, phone, address or refund destination; the deep link grants nothing without a session.

**Customer SMS is never subject to channel health or skipping:** rows without `recipient_user_id` keep the five attempts, then terminal `failed`, visible in logs and GlitchTip.

#### Scenario: Telegram goes down

- **GIVEN** Telegram answers ten consecutive requests with a network error
- **WHEN** a new attention event commits
- **THEN** the channel is `degraded`, no Telegram row is created, queued Telegram rows are `skipped`/`channel_unavailable`, the inbox still shows the item, and customer SMS is unaffected

#### Scenario: Admin mutes Telegram

- **GIVEN** an admin with an active binding turned Telegram off
- **WHEN** a paid order arrives
- **THEN** their inbox shows it and no Telegram row is created for them

### Requirement: Browser push channel for admins

Source: wayfinder map GitHub #422. Measured from the production VPS and an admin's Chrome in Iran (#424): FCM, Mozilla and Apple push services are reachable with VAPID, free, with no proxy.

The `push` channel delivers admin attention notifications as **browser Web Push** (RFC 8030/8291/8292, VAPID) to every **admin push device** of an admin, through the `web-push` library (3.6.x). It needs no Google, Firebase or Apple account.

**Configuration:** `NUXT_VAPID_PUBLIC_KEY`, `NUXT_VAPID_PRIVATE_KEY` (secret) and `NUXT_VAPID_SUBJECT` (`mailto:` or `https:`). Missing or invalid values make the channel `not_configured`; they never block startup, readiness or deploys. The private key never reaches the browser, logs, audit payloads or outbox rows. No proxy setting exists.

**Devices:** `admin_push_subscriptions (id uuid, admin_user_id, endpoint unique, p256dh, auth, locale_scope fa|en, device_label, created_at, last_success_at, last_failure_at)`. One row per browser; `device_label` is a short label derived from the user agent ("Chrome on Linux"); the raw user agent is not stored. Subscribing an endpoint that belongs to another admin moves the row to the new admin. A browser holds at most one subscription: subscribing through one locale's service worker first removes the other locale's (`.specs/admin-notifications/spec.md`). The endpoint is a capability URL: the outbox `recipient` is the subscription **id**, never the endpoint.

**Lifecycle:** subscriptions **outlive sessions** (admin sessions end after 30 minutes idle). An explicit sign-out removes that browser's subscription first. Disabling or demoting an admin deletes all their subscriptions in the same transaction that invalidates their Telegram binding; a phone change has no effect. A subscription with no successful delivery for 90 days (from `created_at` when it never had one) is purged by the retention job. Subscribe and remove are audited as `admin_push_subscription.create` / `admin_push_subscription.delete` with the device label and locale scope, never the endpoint or keys.

**Answers:** `201` = sent (updates `last_success_at`); `404`/`410` = `recipient_rejected`, deleting **that device only**; `429` = transient with `retryAfterSeconds`; `5xx`/network = transient; `401`/`403` = credential failure (the breaker trips at once); `400`/`413` = permanent failure of that message, keeping the subscription. One breaker covers the whole channel.

**Payload:** encrypted (`aes128gcm`), rendered on the server from the shared per-type copy in the admin's message language: `{ notificationId, title, body, link, locale, dir, unread, mustShow }`, at most three non-personal tokens. `unread` is the admin's unread count at send time. `mustShow` is `true` for Apple (`web.push.apple.com`) endpoints. Headers: `Urgency: high`, `TTL: 43200` (12 h), `Topic` = the attention type (≤ 32 URL-safe characters) so an offline browser keeps only the newest push per type; when a push service rejects `Topic`, the push is sent without it. Resolving an item sends no push.

#### Scenario: Two devices

- **GIVEN** an admin with push on and two subscribed browsers
- **WHEN** a paid order arrives
- **THEN** two push outbox rows are created, one per subscription id, and each browser receives one notification

#### Scenario: A device is gone

- **GIVEN** an admin with two subscribed browsers
- **WHEN** the push service answers `410` for one of them
- **THEN** only that subscription is deleted and audited, and the other keeps receiving pushes

#### Scenario: Rejected VAPID key

- **WHEN** a push service answers `401`
- **THEN** the push channel is `degraded` at once, queued push rows are `skipped`/`channel_unavailable`, and Telegram and customer SMS are unaffected

#### Scenario: Shared computer

- **GIVEN** a browser subscribed for admin A
- **WHEN** admin A signs out there
- **THEN** that browser's subscription is removed before the session ends, and it receives no further pushes

### Requirement: Testing push without a real push service

Integration tests subscribe with an endpoint pointing at a **local fake push service** (as the Telegram fake does), which decrypts the payload with the test subscription's keys to assert content and headers, and answers `404`/`410`/`429`/`401`/`5xx` on demand. The service worker's decisions (show or skip, `mustShow`, click routing, badge) live in pure modules with unit tests; the worker file stays thin. Playwright stubs `Notification`, `PushManager` and `beforeinstallprompt` with an init script. CI never contacts a real push service; real devices are checked once after deploy.

### Requirement: Telegram Bot configuration and security

Each active admin account MUST have at most one active Telegram identity/chat binding. A rebind MUST require a fresh ownership verification and MUST invalidate the previous binding. Admins manage only their own subscription through Telegram; V1 MUST NOT provide an admin-panel interface to view or revoke other admins' subscriptions.

The Telegram Bot token MUST be stored in server-only secret configuration and MUST never be included in client bundles, URLs, application logs, or audit payloads. Incoming webhook requests, if used, MUST be authenticated using a secret webhook path/header supported by the deployment and Telegram Bot API. The bot MUST accept only expected command/contact/update types, validate payloads, and apply rate limits to subscription attempts. Subscription records MUST use a unique binding that prevents one Telegram identity from being attached to unrelated accounts without an authorized rebind flow.

Bot subscription changes MUST be audited without storing bot tokens or unnecessary raw contact payloads. Full phone numbers are PII and MUST not be copied into ordinary logs or Telegram messages.

### Requirement: Notification observability and privacy

Notification records MUST capture event type, source entity/transition, destination channel, created/sent/failed timestamps, safe provider result, and correlation/idempotency key. OTP content, provider credentials, and full refund destinations MUST not be stored in notification payloads. Customer SMS content MUST not include full addresses or bank details. Notification transport failure MUST not alter the underlying order, payment, refund, or review state.


## Retention and cleanup

- Successfully delivered external channel payload/destination details MUST be retained for 90 days after delivery.
- Terminally failed external delivery payload/destination details MUST be retained for 180 days after the final failure.
- After the relevant period, cleanup MUST remove sensitive payload and destination values while preserving minimal delivery metadata, source-event references, and idempotency records needed to prevent duplicate logical delivery and support operations.
- External transport-attempt retention MUST NOT purge the authoritative order, payment, refund, audit event, or in-system admin notification. The in-system inbox is separate from transport-attempt history and MUST NOT be implicitly purged by this cleanup. In v1, `notifications` and `admin_notification_reads` rows are never purged.
- `skipped` outbox rows are purged like delivered ones (90 days after `skipped_at`). The existing hourly purge in the worker performs the cleanup.
- Cleanup MUST be idempotent, observable, and safe to rerun. A missing optional monitoring/backup destination MUST NOT block cleanup of local operational records or application readiness.

### Requirement: Production SMS provider: Kavenegar

Confirmed by the owner 2026-11-03 (wayfinder map #381, ticket #384). Production uses Kavenegar's `verify/lookup` template API through our own small `fetch` adapter (no SDK dependency).

- **Request:** `POST https://api.kavenegar.com/v1/{API-KEY}/verify/lookup.json`, form-encoded `receptor`, `template`, `token`, `token2`, `token3`. The key sits in the URL path, so the adapter MUST NOT put the request URL in any log, error, or GlitchTip event. The adapter checks both the HTTP status and `return.status`.
- **Templates only:** all nine events (OTP plus the eight order events) go through provider-approved templates; no free text, no sender-line setting, no voice fallback. The 18 `NUXT_SMS_TEMPLATE_<EVENT>_<FA|EN>` slots hold Kavenegar template names (English letters, no spaces or `_`, e.g. `peydaOrderPaidFa`); their texts are `SMS_TEMPLATES` in `shared/constants/notification-catalog.ts` with `{1}`/`{2}` written as `%token`/`%token2`. Production validation requires every `fa` slot; an empty `en` slot sends that event with the `fa` template and logs one startup warning.
- **Configuration:** `NUXT_SMS_PROVIDER=kavenegar`; `NUXT_KAVENEGAR_API_KEY` (secret, required in production, never logged); `NUXT_KAVENEGAR_TIMEOUT_MS` (default 10000, range 1000–60000, no retry inside the call). Values live only in the VPS `.env`, filled from the committed placeholder-only production env template.
- **Sent means accepted:** a message counts as sent when Kavenegar accepts it. No delivery-report polling or webhook in v1.
- **Error classes:** permanent (that message fails): 400, 404, 405, 406, 411, 413, 414, 422, 428, 431, 432. Transient (the worker's existing backoff): network errors, timeouts, 5xx, 402, 409, 451, and the owner-fixable account-level codes 401, 403, 407, 416, 418, 424, 426, 427, 429, 501, which are also logged at error level with the category only so they reach GlitchTip. OTP is never retried: the shopper gets `sms_unavailable` and can resend. Low credit is left to Kavenegar's own panel alert.
- **Tokens:** at most 100 characters, no spaces, `_`, line breaks or separators. The shipped token is the tracking code with whitespace removed; if anything but letters and digits remains, the shipped-without-tracking template is sent instead. Money tokens keep the order locale's digits and grouping unless the VPS smoke test returns 431 (then ungrouped digits, then Western digits in the token).
- **Account:** the advanced (verification) service is enabled and past the demo stage; only the VPS address is allowlisted in Kavenegar's security settings.

#### Scenario: Provider key never leaks
- **WHEN** a Kavenegar call fails with a network error, timeout, or error status
- **THEN** the logged error, the outbox row's safe provider result and any GlitchTip event name the error class and code but never the request URL or API key

#### Scenario: English template missing
- **GIVEN** production with every `fa` slot set and `NUXT_SMS_TEMPLATE_ORDER_PAID_EN` empty
- **WHEN** an `en` order becomes paid
- **THEN** the `order.paid` SMS is sent with the `fa` template, and startup logged one warning naming the empty slot

#### Scenario: Verification
- Contract tests use recorded Kavenegar responses; CI makes no live calls. Before go-live a one-time manual smoke test on the VPS sends the OTP and `order.paid` templates in both locales to the owner's phone, and a call from a non-allowlisted machine fails with 416 or 429.

## Resolved SMS and retention policies

Transactional SMS uses the locale captured at checkout; there is no opt-out toggle for required order-state SMS and no marketing SMS in v1. Audit events have no automatic expiry in v1 and remain append-only. These confirmed policies are recorded in `.specs/decision-log.md`.
