# Notifications

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Deliver customer-facing order SMS notifications and actionable admin notifications through the admin panel, an in-system notification inbox, and an opt-in Telegram Bot subscription. OTP SMS used for authentication remains governed by `.specs/authentication/spec.md` and is not an order notification.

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
- Full refund recorded as completed.

OTP messages are authentication-only and MUST use the authentication provider flow. Admin SMS and admin email notifications are explicitly out of scope. Each event MUST be generated at most once logically for its source transition. Notification sending MUST be idempotent so callback duplication or a repeated state-transition request does not send duplicate SMS messages. SMS provider errors MUST NOT roll back a successful order/payment/state transition; the notification attempt/result must be recorded for operational visibility and safe retry under a bounded implementation policy.

All customer order SMS MUST be sent to the purchaser's verified account/sign-in phone captured according to the account's verified contact rules. The delivery recipient phone MUST NOT be substituted as the SMS destination, because the recipient may be a gift recipient who did not place the order. The owner has not yet approved the SMS template language-selection or transactional-SMS opt-out policy; until decided, those choices must not be invented by an implementation agent.

#### Scenario: Order becomes paid

- **WHEN** an order transitions to `paid` after verified settlement
- **THEN** one logical customer SMS notification is queued for the purchaser's verified account phone, without affecting settlement if SMS delivery fails

#### Scenario: A payment callback is duplicated

- **WHEN** a duplicate callback repeats an already-processed paid transition
- **THEN** it does not create a duplicate logical SMS notification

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

Each actionable item MUST link to the relevant admin record and show current status. Admins MUST be able to open a notification and mark it read; marking read MUST NOT close or resolve the underlying business task. Resolving an underlying task MUST update its source record and remove it from the unresolved dashboard queue. Notifications MUST be linked to a stable source-event/record so repeated delivery does not create duplicate logical entries.

### Requirement: Telegram Bot subscription for admins

V1 MUST provide a Telegram Bot through which an active admin can subscribe to admin notifications. Admins may start the bot and complete a phone verification flow. The service MUST match the verified canonical Iranian phone (`+989XXXXXXXXX`) to an active admin account. A non-admin or disabled/deleted account MUST receive a neutral message that the account is not eligible for admin notifications and MUST NOT be subscribed. The bot MUST not disclose which phone numbers belong to admin accounts.

**Security requirement:** a freely typed phone number alone is not sufficient proof of ownership because another person could submit an admin's known phone number. The preferred flow is a Telegram contact-sharing action where the shared contact is the sender's own contact; verify that the Telegram contact's `user_id` matches the sender's Telegram user ID and that its normalized phone matches the active admin record. If contact sharing is unavailable, require a separate verified challenge before linking. Never link a Telegram chat based solely on an unverified typed number.

Every active, subscribed admin Telegram chat MUST receive each admin attention notification produced by this system. V1 does not require a per-notification preference matrix. If an admin has not subscribed, in-system notifications still work normally. Admin notifications MUST omit full refund destinations, OTP values, secrets, payment credentials, and unnecessary customer personal data. Where feasible, a notification may include an authenticated admin-panel deep link; the Telegram message itself MUST NOT grant application authorization.

The bot MUST support a safe stop/unsubscribe command. Unsubscribing disconnects Telegram delivery only and MUST NOT change admin privileges or disable in-system notifications. Admin disablement/demotion or phone changes MUST invalidate a subscription until the user's active-admin status and phone binding are confirmed again. Each admin manages only their own Telegram subscription through the bot; V1 MUST NOT include an admin-panel interface for viewing or revoking other admins' subscriptions. Each admin may have at most one active Telegram identity/chat binding. An authorized rebind requires the admin to repeat the ownership verification flow and invalidates the prior binding.

#### Scenario: Active admin shares a matching Telegram contact

- **WHEN** a Telegram sender shares their own contact and the normalized phone matches an active admin account
- **THEN** the bot stores a subscription bound to that admin and Telegram sender/chat identity and confirms subscription; any previously active binding for that same admin is invalidated

#### Scenario: Non-admin submits a phone

- **WHEN** the shared contact does not match an active admin account or is not the sender's own Telegram contact
- **THEN** the bot refuses the subscription without disclosing admin-account existence

#### Scenario: An admin attention item is created

- **WHEN** a supported admin attention event is committed
- **THEN** an in-system notification is persisted and one Telegram delivery is queued for every active subscribed admin chat

#### Scenario: Telegram delivery fails

- **WHEN** Telegram is unavailable or a bot request fails
- **THEN** the underlying business task and in-system notification remain available; Telegram delivery can be retried safely without duplicate logical notifications

### Requirement: Telegram Bot configuration and security

Each active admin account MUST have at most one active Telegram identity/chat binding. A rebind MUST require a fresh ownership verification and MUST invalidate the previous binding. Admins manage only their own subscription through Telegram; V1 MUST NOT provide an admin-panel interface to view or revoke other admins' subscriptions.

The Telegram Bot token MUST be stored in server-only secret configuration and MUST never be included in client bundles, URLs, application logs, or audit payloads. Incoming webhook requests, if used, MUST be authenticated using a secret webhook path/header supported by the deployment and Telegram Bot API. The bot MUST accept only expected command/contact/update types, validate payloads, and apply rate limits to subscription attempts. Subscription records MUST use a unique binding that prevents one Telegram identity from being attached to unrelated accounts without an authorized rebind flow.

Bot subscription changes MUST be audited without storing bot tokens or unnecessary raw contact payloads. Full phone numbers are PII and MUST not be copied into ordinary logs or Telegram messages.

### Requirement: Notification observability and privacy

Notification records MUST capture event type, source entity/transition, destination channel, created/sent/failed timestamps, safe provider result, and correlation/idempotency key. OTP content, provider credentials, and full refund destinations MUST not be stored in notification payloads. Customer SMS content MUST not include full addresses or bank details. Notification transport failure MUST not alter the underlying order, payment, refund, or review state.


## Retention and cleanup

The retention period for completed/failed outbox delivery-attempt records and payload details has not yet been approved. Until the owner confirms a duration, implementations MUST NOT add automated destructive cleanup for outbox or delivery-attempt records. The schema, outbox transaction, worker, retry policy, and delivery visibility may be implemented independently. Retention cleanup must preserve idempotency keys and required audit/source-event references; it must never delete the authoritative order, payment, refund, audit, or in-system notification record. The in-system notification inbox is distinct from transport-attempt history and must not be implicitly purged by outbox cleanup.


## Owner decisions still required

The owner has not yet approved the language-selection/opt-out policy for transactional customer SMS, the retention duration for external outbox/delivery-attempt records, or the retention duration for audit events. These questions are recorded in `.specs/decision-log.md`. Do not implement SMS language preference/opt-out behavior or destructive notification/audit cleanup until the corresponding decision is approved. Provider-agnostic delivery, the transactional outbox, and bounded transport retries can be implemented without those choices.
