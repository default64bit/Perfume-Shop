# audit-log

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Provide an append-only, privacy-aware application audit trail for administrative mutations and designated sensitive operations. This is distinct from operational/debug logs and must not contain secrets or unnecessary personal/financial data.

## Requirements

### Requirement: Record admin mutations and sensitive actions

Every administrative mutation MUST create an audit event in the same transaction as the mutation where practical. When the main mutation and audit write cannot share one transaction, the implementation MUST define a durable fail-safe that prevents silently unaudited high-risk actions. Audit events include actor account ID, action key (an `entity.verb` key such as `product.publish`, not a permission key), affected entity type and ID, timestamp (stored in UTC), outcome, safe changed-field summary, mandatory reason where specified, and request/correlation ID where available.

Audit at minimum: product/catalog changes (including brand/scent-note/occasion deletion, which only succeeds while unreferenced); pricing and availability changes; publication/archive actions; order fulfillment and cancellation decisions, including the pre-shipment delivery destination/contact correction defined in `.specs/orders/spec.md`; refund approval/completion; wallet adjustments; discount changes/redemptions where administratively changed (`discount.create|update|enable|disable|delete`, `.specs/admin-discounts/spec.md`); role changes (`role.create|update|delete` with added and removed permissions, `.specs/admin-roles/spec.md`); account changes (`user.create|update|disable|enable|promote|roles|demote`, with the reason for disable, enable and demote and never name values, `.specs/admin-users/spec.md`); review moderation (`review.verify`, `review.reject`, `review.hide`, with the reason; these events are the review's moderation history, see `.specs/admin-reviews/spec.md`); role/permission changes; account disable/promote/demote; shop setting changes (`shop_settings.update_delivery|update_gift_wrap|update_tracking` with old and new values and the revision, `.specs/admin-shop-settings/spec.md`); and changes to FAQ entries/order, About and policy content, and public contact/social settings.

Orders effort action keys (wayfinder map GitHub #213):

- **Fulfillment** (`.specs/admin-orders/spec.md`): `order.start_processing`, `order.ship` (with the tracking code), `order.deliver`, `order.update_tracking`, `order.correct_delivery` (with the reason; no full address in the summary).
- **Cancellation decisions** (`.specs/admin-cancellation-requests/spec.md`): `cancellation_request.approve`, `cancellation_request.reject` (with the rejection reason).
- **Refunds** (`.specs/refunds/spec.md`): `refund.choose_bank_transfer`, `refund.wallet` (amount), `refund.switch_to_wallet`, `refund.record_transfer` (reference and date, never the destination), `refund_destination.reveal` (a sensitive read, see below).
- **Reconciliation** (`.specs/admin-payment-reconciliation/spec.md`): `reconciliation.resolve` (resolution, expected and confirmed amounts, evidence reference, mismatch reason), `reconciliation.request_return_details`.
- **Notification settings** (`.specs/admin-notifications/spec.md`): `admin_notification_preference.update` (channel or language, old → new).
- **Telegram** (`.specs/telegram-bot/spec.md`): `telegram-binding.subscribe`, `telegram-binding.rebind`, `telegram-binding.stop` (the system actor when the bot was blocked), and the existing `telegram-binding.invalidate`.

Shopper actions (placing, cancelling or paying an order, filing a cancellation request, adding refund details) are not admin audit events; they are recorded in the order's own history and timeline. The homepage product slider is automatic in V1, so it has no admin selection/order mutation to audit.

### Requirement: Audit sensitive reads

Reads or exports that reveal a full refund card/IBAN destination MUST be audited with the actor, destination record ID, purpose/context where available, timestamp, and outcome, without copying the full destination into the audit event. `view-audit-log` is required to view audit history and `view-refund-destinations` is required to retrieve full refund destinations.

### Requirement: Audit trail is append-only

Application APIs MUST NOT offer edit/delete operations for audit events. Audit writes MUST be append-only and protected by database permissions/constraints appropriate to the architecture. Audit history MUST preserve events for all retained records. Account records are never deleted in v1; disabled-account history remains available according to permission rules. Only authorized admins may view audit data.

### Requirement: Exclude secrets and sensitive payloads

Audit events, general application logs, error telemetry, and notification outbox payloads MUST NOT contain OTP codes, session tokens, provider credentials, raw gateway authentication data, CVV/PIN/card authentication codes, or full refund destinations. Active OTP challenge storage is the only v1 plaintext-at-rest OTP exception explicitly accepted by the owner; the active code is cleared on use/expiry/invalidation as specified in `.specs/authentication/spec.md`. Field summaries must redact secrets and sensitive destinations. Access to full refund destinations MUST be separately audit logged.

### Requirement: Audit wallet adjustments

Every wallet adjustment MUST include a mandatory reason and record the signed integer-Toman amount, acting admin, target wallet/user, timestamp, outcome, and transaction/ledger reference. The audit event does not replace the immutable wallet ledger entry. The action is `wallet.adjust` with the reason in the event's reason column and a summary of user, signed amount, balance before and after, and ledger entry id (`.specs/admin-wallets/spec.md`).

### Requirement: Failed attempts are recorded safely

Denied admin mutations and failed attempts to access sensitive refund destinations SHOULD be recorded without exposing protected values. Logging failure MUST not turn a denied request into an allowed request.

**Current state (wayfinder map GitHub #252):** the `outcome` column already allows `success`, `denied` and `failed`, but no code writes the last two: `auditedTransaction` records every event as `success`, and permission guards throw before any audit code runs. Until a separate recording change is decided and built, the log holds only `success` events. The Audit log page (`.specs/admin-audit-log/spec.md`) already renders a red dot and an outcome badge on any non-`success` event, so recording them needs no page change; its outcome filter is a Later item.

### Requirement: Audit log page

`view-audit-log` opens the read-only **Audit log** admin page, specified in `.specs/admin-audit-log/spec.md`: a newest-first sentence feed with an action-key registry, filters, cursor paging and a Details panel. Reading the audit log is not itself an audit event, and the page offers no export, edit or delete. This spec still owns what is recorded, redaction, append-only storage and retention.

## Acceptance scenarios

### Scenario: Admin changes a product price

- **WHEN** an authorized admin changes a bottle-size price
- **THEN** an audit event records the actor, perfume/size, timestamp, result, and safe old/new value summary

### Scenario: Admin views a refund destination

- **WHEN** an authorized admin retrieves the encrypted refund destination for a permitted manual transfer
- **THEN** access is logged, but the audit payload contains no full card/IBAN value

### Scenario: Unauthorized admin attempts a sensitive read

- **WHEN** an admin without `view-refund-destinations` requests a full refund destination
- **THEN** access is denied and the attempt may be safely recorded without including the destination

### Requirement: Audit Telegram notification subscription changes

Creating, rebinding, stopping, or invalidating an admin Telegram notification subscription MUST produce an audit event containing the admin identity when known, event type, timestamp, outcome, and a safe Telegram identity reference. Audit payloads MUST NOT contain the Telegram bot token, full shared-contact payload, or unnecessary raw phone data. A subscription attempt that fails to match an active admin MUST be logged only in a privacy-preserving way that does not reveal account existence.

## Retention and cleanup

V1 audit events are append-only and have no automatic expiry. The application MUST NOT provide an audit-delete API or run an automatic audit-retention cleanup job. This policy applies to application audit events, not operational/debug logs or notification outbox payloads, which have separate retention behavior. Any future change requires an explicit owner-approved, superseding architecture/product decision and must preserve the integrity of financial/security history.
