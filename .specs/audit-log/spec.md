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

> **Status: confirmed by the owner on 2026-10-26** (see `.specs/decision-log.md`, "Audit log: denied and failed attempts"). Implementation is tracked by the dependent tickets; until it lands, stored events are all `success`. Rationale and the implementation impact are in `.specs/audit-log/plan.md`.

The application MUST attempt to record the refused and failed attempts listed below as audit events with `outcome = denied` or `outcome = failed`. The success path stays fail-closed (mutation and event in one transaction); this requirement is the best-effort side: a failure to write one of these events MUST NOT change the answer to the request, so it can never turn a denied request into an allowed one.

**What is recorded (`denied`).** Only when the requester holds a valid session of an **admin** (not disabled), and the request is refused with `403` (or `409` for `default_admin_protected`) for one of these reasons:

| `reasonCode` | Refusal | Applies to |
|---|---|---|
| `missing_permission` | The admin lacks the permission key(s) of the endpoint (route guard, or a service's own re-check) | admin mutations (`POST`, `PUT`, `PATCH`, `DELETE`) and the refund-destination reveal routes. Plain `GET` reads are not recorded |
| `forbidden_section` | The admin may not change a product form section they changed | product create/update |
| `own_order`, `own_review`, `own_wallet`, `own_account`, `own_case` | The admin tried to act on their own order, review, wallet, account or payment case | the actions that carry the rule |
| `super_required` | A non-super admin tried to act on, or grant, the super role | account disable/enable/demote, role assignment |
| `default_admin_protected` | The admin tried to disable or demote the default admin (409, recorded as a refusal of a protected account; **question 3**) | account disable/demote, role assignment |

**What is recorded (`failed`).** An admin who held the permission asked to reveal a refund destination that exists but cannot be returned (it cannot be decrypted or no key is configured, `500 refund_destination_unreadable`): `reasonCode = unreadable`, entity as for the reveal, no value (**question 1**). No other failure is recorded in v1: validation (`400`), not found (`404`), state conflicts (`409`, `422`), throttling (`429`) and unexpected server errors (`5xx`, already in the structured log and GlitchTip with the same correlation id) are not audit events (**question 2**).

**What is never recorded.** Requests without a valid session (`401`), requests from a signed-in account that is not an admin (`403` before any permission is considered), and admin page navigation (`404`). These produce only the existing redacted structured log line. A refused request that names an account or record that does not exist is indistinguishable from one that does (see "No account-existence signal").

**Event contents.** One `admin_audit_events` row, written outside any rolled-back transaction:

- `actor_user_id`: the authenticated admin; never null for these events.
- `action`: the key of the **attempted operation**, taken from a static operation registry (`shared/constants/admin-operations.ts`) keyed by `METHOD` plus route pattern, never derived from the URL text. Where the route writes one success key the attempted key is that key (`brand.delete`, `refund_destination.reveal`); where the key depends on the request body (the refund choice, order transitions) it is the family key (`refund.choose`, `order.transition`). The body is never read to choose it. A mutating admin route missing from the registry fails a repository test.
- `entity_type`: from the registry. `entity_id`: the route's `:id` parameter **only if it is a well-formed uuid, taken as sent and never checked against the database**; otherwise null (the singleton `shop_settings` uses `"1"`).
- `outcome`: `denied` or `failed`.
- `change_summary`: only `{ reasonCode, permissions: [required keys], method, route }` plus, for `forbidden_section`, the section names (a closed list). `route` is the registry pattern (`/api/v1/admin/orders/:id/refund`), not the concrete URL.
- `reason` column: unused (it is for admin-entered reasons).
- `correlation_id`: the request id.
- Never stored: request or response bodies, query strings, headers, cookies, IP address, user agent, the permission list the admin does hold, the name or id of a second account, a refund destination or any protected value, and whether the target exists.

**No account-existence signal.** Recording uses the same uuid shape check and no extra lookups: the 403 body, status and timing class are identical whether or not the targeted record exists, and the stored `entity_id` is the caller's own string. The reason `own_*` is recorded only after the service has already refused for that reason. A request from a non-admin account is never written, so the log cannot be filled with, or used to enumerate, non-admin accounts. The unmatched Telegram subscription attempt stays log-only, as the next requirement says.

**Flood control.** The table is append-only, so existing rows are never updated or counted up; control is by not writing:

- *Dedupe:* a denied or failed event is skipped when an event with the same actor, `action`, `entity_id` and `reasonCode` and the same outcome was written in the last 15 minutes. The log therefore shows the first attempt of a burst, not a count.
- *Cap:* at most 20 `denied`/`failed` events per actor in any rolling 24 hours. When the cap is reached one marker event (`action = audit.attempts_suppressed`, `outcome = denied`, `change_summary = { windowHours: 24, cap: 20 }`) is written, at most once per window; further attempts in the window write nothing.
- Every attempt that was deduplicated or capped still writes the redacted structured log line `admin_attempt_not_recorded` with `reasonCode`, `action`, actor id and request id, so nothing is silently dropped.
- The window and cap are named constants, confirmed by the owner on 2026-10-26 (15 minutes, 20 per actor per rolling 24 hours, 2 s write timeout).

**When the audit write fails.** The refusal has already been decided. The write runs after the decision, on its own connection and short transaction, bounded to two seconds, and awaited before the response is sent so the event exists when the client sees the `403`/`500`. If it errors or times out the handler: (1) leaves status, body and headers exactly as they were; (2) writes the structured error line `audit_write_failed` (outcome, action, reasonCode, actor id, request id, error class, no values) and reports it to GlitchTip when configured; (3) does not retry, queue or compensate. There is no outbox for these events in v1; the log line is the fallback record. A write failure never leaves a request in a state where the guarded action ran.

**Readers.** Code that derives business history from audit events (the order timeline's tracking edits) MUST keep filtering `outcome = 'success'`. A denied or failed event is never evidence that something happened to the entity.

**Not changed.** `auditedTransaction` and `AuditEntry` stay success-only: a mutation can never be written as `denied` or `failed` inside its own transaction, because a refusal rolls that transaction back. No migration is needed: the `outcome` enum and `insertAuditEvent` already accept both values.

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
- **THEN** the response is `403 forbidden`, and one event is recorded with `action = refund_destination.reveal`, `outcome = denied`, `reasonCode = missing_permission`, the order id from the route, and no destination value

### Scenario: Admin without the permission tries a mutation

- **GIVEN** an admin who holds `view-products` but not `manage-brands`
- **WHEN** they `DELETE /api/v1/admin/brands/{id}`
- **THEN** the response is `403 forbidden`, the brand is untouched, and one `denied` event records the admin, `brand.delete`, `entity_type = brand`, the id from the route, `reasonCode = missing_permission`, `permissions = ["manage-brands"]` and the request id

### Scenario: Admin acts on their own order

- **GIVEN** an admin holding `issue-refunds` who bought order O
- **WHEN** they choose a refund for O
- **THEN** the response is `403 own_order`, no refund exists, no success event was written, and one `denied` event records `reasonCode = own_order` for order O

### Scenario: Shopper or visitor calls an admin endpoint

- **WHEN** a visitor or a signed-in non-admin calls any admin mutation
- **THEN** the answer is `401`/`403` as before and `admin_audit_events` gains no row

### Scenario: The same refusal repeats

- **WHEN** the same admin repeats the same refused request within 15 minutes
- **THEN** one event exists, every attempt still answers `403`, and each skipped write leaves an `admin_attempt_not_recorded` log line

### Scenario: The audit write fails while denying

- **GIVEN** the audit insert errors or times out
- **WHEN** an admin without the permission calls a mutation
- **THEN** the response is the same `403`, the mutation did not run, and an `audit_write_failed` log line carries the request id

### Scenario: Refund destination cannot be decrypted

- **WHEN** an admin holding `view-refund-destinations` reveals a destination that cannot be decrypted
- **THEN** the response is `500 refund_destination_unreadable`, no value is returned, and one `failed` event with `reasonCode = unreadable` is recorded

### Requirement: Audit Telegram notification subscription changes

Creating, rebinding, stopping, or invalidating an admin Telegram notification subscription MUST produce an audit event containing the admin identity when known, event type, timestamp, outcome, and a safe Telegram identity reference. Audit payloads MUST NOT contain the Telegram bot token, full shared-contact payload, or unnecessary raw phone data. A subscription attempt that fails to match an active admin MUST be logged only in a privacy-preserving way that does not reveal account existence.

## Retention and cleanup

V1 audit events are append-only and have no automatic expiry. The application MUST NOT provide an audit-delete API or run an automatic audit-retention cleanup job. This policy applies to application audit events, not operational/debug logs or notification outbox payloads, which have separate retention behavior. Any future change requires an explicit owner-approved, superseding architecture/product decision and must preserve the integrity of financial/security history.
