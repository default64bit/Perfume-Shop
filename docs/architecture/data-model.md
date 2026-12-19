# Domain data model — v1 contract

## Status

Architecture contract for ticket decomposition. Entity shapes and the list below are the baseline derived from accepted specs; implementers must update this document in the same PR if a materially required invariant changes. Use PostgreSQL constraints as well as application validation.

## General rules

- Internal IDs are UUIDs unless a specific entity has a documented reason otherwise.
- Table/column names are `snake_case`; TypeScript properties are `camelCase`; timestamps use `timestamptz` and are persisted in UTC.
- Fixed-locale fields use explicit `fa` and `en` columns (`name_fa`, `name_en`, etc.) rather than a generic translation table/JSONB framework for v1.
- Money is an integer number of Toman. Prices/fees/discount results are copied to immutable order snapshots at order creation.
- Hard-delete is forbidden for financial/order/audit records. Prefer archive/soft-delete where history or references must survive. Foreign-key deletion behavior is explicit per relationship.
- The browser cart is local-only for seven days; there is no cart table, account cart, merge, or synchronization endpoint.
- All domain table writes go through server/services/repositories and validated request contracts. DB constraints enforce required uniqueness and referential integrity.

## Implemented schema decisions (Drizzle pass, 2026-10-17)

The schema lives in `server/database/schema/` (one module per feature, re-exported from `index.ts`) and is created by three migrations: `0000_extensions` (`pg_trgm`), `0001_initial-schema` (generated), and `0002_immutability-and-singletons` (append-only triggers and structural singleton rows). Where this section and a later paragraph disagree, **this section wins**. Constraint behavior is verified by `tests/integration/database/schema.test.ts` against a real PostgreSQL 18 (`TEST_DATABASE_ADMIN_URL`).

- **Conventions.** UUID primary keys default to PostgreSQL 18 `uuidv7()`; `permissions` uses its stable text `key` as primary key and join tables use composite keys. All Toman columns are `bigint` (JS `number`) so prices, totals and balances are not capped at 2.1 billion. Closed value sets are native `pgEnum`s built from the tuples in `shared/constants/database-enums.ts`. Drizzle `casing: "snake_case"` is set in `drizzle.config.ts` and both client constructors; `phone_e164` has an explicit column name because snake-casing would split the digits.
- **Admin identity.** There is no `is_admin` column. A user is an admin when they hold at least one `user_roles` row. `users.status` is `active|disabled`; `users.is_default_admin` has a partial unique index (only one row) and a CHECK that the default admin is never disabled.
- **Order number.** `orders.order_number` is a database identity (`GENERATED ALWAYS`, starting at 100001), shown as plain digits (Persian digits in `fa`).
- **Slugs.** `perfume_slugs` holds every slug a perfume has ever had (`slug` globally unique; at most one `is_current` per perfume), so the database rejects reuse of any current or historical slug. `perfumes.slug` is the denormalized current slug, tied to its owner by the composite FK `(id, slug) -> perfume_slugs(perfume_id, slug)`. Creating or changing a slug is, in one transaction: flip the old row's `is_current` to false, insert the new row, then update `perfumes.slug`. The order matters because the "one current slug per perfume" partial unique index is not deferrable, so inserting the new current row first would fail. The same rule applies when swapping `is_primary` on images, `is_current` on payment attempts and `is_default` on addresses: clear the old flag first.
- **Media.** `media_objects` registers every stored object (bucket, key, MIME, bytes, size). Perfume images, brand/note images and `order_items.image_media_object_id` reference it; the order-item FK is `ON DELETE RESTRICT`, so an object shown by any historical order line cannot be removed from the registry. Storage cleanup must delete from the registry first and from RustFS only afterwards.
- **Payment intent.** `payment_intents` is the parent of `payment_attempts` for both order payments and wallet top-ups. It owns `deadline_at` (created + 15 min, +10 min per shopper-initiated redirect), `redirect_count` (CHECK 0..3) and the gateway amount. `orders` does **not** carry a deadline or redirect count; a pending order's deadline is its intent's. A wallet-only order has no intent. A partial unique index allows one current attempt per intent, and `verification_started_at` is set by a conditional update so at most one verification request is made per attempt.
- **Concurrency guarantees as constraints.** `wallet_accounts` keeps cached `posted_balance_toman` and `held_total_toman` with `posted >= held >= 0`, updated in the same transaction as each ledger/hold write (the ledger remains the source of truth and each entry stores `balance_after_toman`). `discount_codes.used_count` counts reserved + consumed reservations with `used_count <= max_redemptions`; increments must be atomic `UPDATE ... SET used_count = used_count + 1`.
- **Ledger uniqueness.** At most one `order_debit` and one `refund_credit` per order, and at most one `topup_credit`/`late_topup_credit` per top-up intent; idempotency keys are unique.
- **Immutability.** `admin_audit_events`, `wallet_ledger_entries` and `order_state_history` reject UPDATE, DELETE and TRUNCATE through triggers (`forbid_row_mutation`).
- **Search.** `perfumes`, `brands`, `scent_notes` and `occasions` have a `search_text` column holding app-normalized text (Yeh/Kaf variants, diacritics, whitespace, case via a shared normalizer) with a `pg_trgm` GIN index. A perfume's `search_text` includes its brand, note and occasion labels and is rebuilt transactionally when any of them change.
- **Rankings** are computed live from indexed source data (`catalog_events`, `order_items` + `orders.paid_at`/state, `favorites`); there are no rollup tables in v1. `orders.paid_at` is set exactly when payment is verified, so "paid and still a sale" is `paid_at IS NOT NULL AND state NOT IN ('cancelled', 'refunded')` (Best seller and the Buyer badge stop counting at cancellation, Orders effort 2026-10-24).
- **Refund records.** `refund_destinations` stores a card/IBAN only as a versioned AES-256-GCM envelope (`bytea`); it has no last-4 or masked column. `order_refunds` has one row per order (full refunds only) with `method` (`wallet|bank_transfer`); "pending" is `completed_at IS NULL`, and completion requires a ledger entry (wallet) or a destination plus external reference (bank). `payment_reconciliation_cases` has one case per payment attempt and records reason, resolution (`wallet_credit|manual_return|no_funds_received`), evidence, actor, confirmed amount, mismatch reason, and the linked ledger entry or return destination/reference. Composite foreign keys tie a case to an attempt of the same intent (copying the intent's kind and the attempt's amount as `intent_kind` / `expected_amount_toman`) and tie a wallet-credit resolution to a ledger entry for the same intent and exactly the confirmed amount. CHECKs allow `wallet_credit` only for `wallet_topup` intents and require `amount_mismatch_reason` whenever the confirmed amount differs from the expected amount.
- **Checkout quotes.** `checkout_quotes` stores only a token hash, a fingerprint of the bound inputs, the total, the `shop_settings.revision` at issue time, and a unique nullable `order_id` that makes a quote single-use.
- **Settings and content.** Singleton rows (`shop_settings`, `shop_contact`, `shop_about`, plus one `policy_pages` row per fixed key) are created by migration with no business values: fees are `NULL` (unconfigured, never `0`), policy pages are unpublished. `shop_settings.revision` is bumped on every delivery fee / threshold / gift-wrap change. Messaging and social links are rows in `shop_contact_links`, so no platform list is hard-coded. The Shop content effort adds: a nullable maps URL on `shop_contact`; a hero media reference with both alts on `shop_about` and a `shop_about_cards` child table (position 1 to 3, unique; titles and lines in both languages); the `about` value of the media purpose; and a `contact_messages` table (nullable user reference, names, canonical phone, body, language, HMAC IP hash, a unique single-use form-token id, status `new`/`handled`, handler and handled time, and a personal-purged time) that is never hard-deleted and is purged only of personal fields by the retention job (`.specs/shop-content/spec.md`). Rich-text bodies are server-sanitized HTML in `text` columns. FAQ rows are never created by migrations or seeds.
- **Ordering columns** (`faqs.position`, `perfume_images.position`, `perfume_detail_rows.position`) are non-unique; a reorder rewrites positions in one transaction and ties break by `id`. This replaces the earlier "unique order position" wording because Drizzle cannot declare deferrable constraints. "At most one primary image" is a partial unique index.
- **Reviews, favorites, cancellation requests.** One partial unique index allows a single `pending`/`verified` review per user and perfume. A single `pending` cancellation request per order is allowed (a new request after a rejection is permitted). The active delivery destination of an order is its latest `order_delivery_corrections` row, otherwise the immutable snapshot on `orders`.
- **No hard deletes of core records.** Perfumes are archived, never deleted; users are disabled, never deleted. Foreign keys to them are `RESTRICT`. Brands, notes and occasions can be deleted only while unreferenced (`RESTRICT` from `perfumes`, `perfume_scent_notes`, `perfume_occasions`).
- **Notifications.** `notifications` records `required_permission`; the inbox and Telegram fan-out include only admins who currently hold it. `resolved_at` is set when the underlying task is resolved; a missing `admin_notification_reads` row means unread, and unread counts cover unresolved notifications only. `notification_outbox` has one row per (event, channel, recipient) with a unique `dedupe_key`, at most three token values, and a nullable `recipient`/`tokens` that the retention job clears (setting `payload_purged_at`).
- **OTP.** `otp_challenges` allows one active challenge per phone and purpose; the plaintext `code` must be NULL once consumed or invalidated (CHECK). `otp_send_events` records one row per actual SMS send with an HMAC of the client IP (`NUXT_IP_HASH_SECRET`) and is pruned after 24 hours. `otp_send_events.user_id` (nullable, `RESTRICT`, indexed with `sent_at`) is set only for authenticated sends, i.e. a phone change, so the per-user cap of 5 phone-change sends per hour can be counted; sign-in sends leave it NULL (migration `0008_otp-send-events-user`, profile slice 7). A `phone_change` challenge carries the requesting `user_id`.
- **Known gap.** Neither saved addresses nor order snapshots store a recipient name (only the purchaser's name and the recipient phone), exactly as the specs enumerate. A recipient-name column can be added later without a destructive migration.

### Profile and top-up schema changes (wayfinder map "User profile", 2026-10-21)

- **Province keys.** `addresses.province`, `orders.delivery_province` and `order_delivery_corrections.delivery_province` stay `text` and hold one of the 31 keys of `shared/constants/provinces.ts`, enforced by a `CHECK` (confirmed 2026-11-01). The migration maps existing free-text values to keys by matching either name in either language after normalizing spaces, ZWNJ and letter variants; if any row stays unmatched it stops and lists them. Adding a province later is a small migration.
- **`admin_dashboard_preferences`** (one row per admin; `.specs/admin-dashboard/spec.md`): nullable `arrangement` jsonb (null = the computed default), `ranges` jsonb, `chart_style` text with a `CHECK` in (`soft`, `glow`, `pro`), `arrangement_updated_at` for the Save conflict check. Analytics add two indexes: `order_state_history (to_state, created_at)` and `payment_attempts (redirected_at)` (ADR-0030).
- **`addresses.recipient_phone`** gains a `CHECK` that it matches `^\+989[0-9]{9}$` (Iranian mobile, canonical). The per-user cap of 10 addresses is enforced by the service in the creating transaction (per-user lock or equivalent), not by a constraint. Orders store their own address and recipient-phone snapshot and never reference `addresses`, so a saved address may be hard-deleted.
- **`payment_intents.locale`** (`fa` or `en`, `NOT NULL`, no default) records the locale at creation so the gateway callback can redirect to the shopper's locale. Added by migration `0010_payment-intents-locale` (`just db-generate`, SQL inspected; it adds the column with a one-time `'fa'` default so any existing row is backfilled, then drops the default); no other column is needed for top-ups. Every creator of an intent, order or top-up, must pass the locale.
- **Deadline arithmetic** is `created_at + 15 minutes + 10 minutes x redirect_count` (`redirect_count` 0 to 3, so at most 45 minutes); the first redirect also adds 10. The service computes and writes `deadline_at` in the same transaction that increments `redirect_count`.
- **Lazy wallet account:** `wallet_accounts` has no row until the first credit or hold; reads treat a missing row as zeros.
- **Top-up credit idempotency:** one `topup_credit` ledger entry per intent, idempotency key `topup:<intentId>`, protected by the existing unique indexes on the key and on `(payment_intent_id)` for credit types.

## Identity and authentication

### `users`

- `id`, canonical `phone_e164` (unique), `phone_verified_at`, optional `given_name`/`family_name`, account status (`active` or `disabled`; account deletion is out of scope for v1), created/updated timestamps.
- Public OTP request responses never reveal account existence.
- Phone is unique by canonical E.164-normalized value; normalized variants cannot create duplicate accounts.
- An admin-created account has `phone_verified_at` null until the person's first sign-in. The admin Users list orders by `users_created_idx` on `(created_at DESC, id DESC)`; names have no index in v1 (`.specs/admin-users/spec.md`).

### OTP challenges/rate limits

- A challenge records canonical phone, purpose/intent, five-character numeric OTP string, issue/expiry timestamps, attempt count, last-sent time, consumed/invalidated state, and request context needed for abuse limits. The owner explicitly accepts plaintext-at-rest storage for the active challenge in v1 because the same code is resent until expiry; leading zeroes are preserved by storing it as text. Clear the code on successful consumption, expiry, or invalidation. Never log it or put it in audit, error telemetry, outbox, or client-readable/session data.
- Rolling per-phone and per-IP rate limits must be enforced server-side. Full IP values should not be retained longer than the security policy requires; do not put them into application logs.

### `auth_sessions`

- Server-side revocation registry associated with `users`, containing a random session identifier/hash, created/last-seen times, idle/absolute expiry, revoked-at/reason and safe client metadata if required.
- Protected/sealed cookie authenticates the client, but the session registry is checked on authenticated requests so logout, disablement, role demotion, and privilege changes take effect promptly.

### Roles and permissions

- Seeded roles and granular permission definitions use stable code-defined keys. Role-permission and user-role join tables have unique composite constraints.
- `super` receives every seeded permission; the seed must not erase admin-managed role assignments. No account may be deleted in v1. The bootstrap super admin cannot be disabled or demoted through normal admin APIs. Only an actor who already holds `super`, and also passes normal account-promotion and `manage-roles` checks, may assign `super` to another account.
- Role names are unique case-insensitively after trimming (`roles_name_normalized_unique` on `lower(btrim(name))`). A trigger refuses deleting the `is_super` role, renaming it, and deleting any `role_permissions` row of it; the seed only inserts, so it keeps working. `user_roles.role_id` is `ON DELETE RESTRICT`, and the service refuses deleting any role that still has members. The default admin's `super` membership cannot be removed. Authorization reads the actor's `isSuper` per request from `user_roles` joined to `roles.is_super` (`.specs/admin-roles/spec.md`, `.specs/admin-users/spec.md`).

## Catalog and media

### `brands`, `scent_notes`, `occasions`

- Brands have canonical official name, optional localized display name/alias, optional image key, and timestamps. No active/archive status column: a brand either exists or has been deleted.
- Scent notes have `name_fa`, `name_en`, optional image key, and timestamps. No active/archive status column.
- Occasions have `name_fa`, `name_en`, and timestamps. No active/archive status column.
- Brands/notes/occasions have no archive lifecycle. Deletion is allowed only while zero perfumes reference the row (check via the relevant FK/join table before allowing the delete); once any perfume references it, the row becomes permanent and update-only — the delete operation must reject it rather than hard-delete or soft-archive it.

### `bottle_sizes`

- Global rows for 10, 20, 30, 50 and 100 ml are seeded once with stable keys.
- Each row has `size_ml`, enabled/disabled status and stable unique size constraint. Changing enabled state is not the same as deleting historical references.
- Adding/enabling a size requires a positive integer-Toman price for every published perfume, including published-but-unavailable perfumes, before it becomes enabled. Drafts and archived perfumes do not block activation. Every draft must have a positive price for every enabled size before publication; every archived perfume must have such prices before republishing. The admin operation validates the eligible published set and enables the size atomically.

### `perfumes`

- Bilingual required name and description; product descriptions are plain text with intentional line breaks preserved, with no rich-text/HTML fields; unique stable slug and slug history/redirect records; brand reference; gender enum (`women`, `men`, `both`); warm/cold classification; publication lifecycle (`draft`, `published`, `archived`) separate from purchase availability (`available`, `unavailable`); created/updated/published timestamps.
- Draft content can be incomplete. Publication requires both locales, valid images, and a positive price for every globally enabled size.
- Optional extra product details are an ordered list of bilingual plain-text label/value pairs (`label_fa`, `value_fa`, `label_en`, `value_en`); no arbitrary HTML or rich text is stored.
- Published-but-unavailable perfumes remain visible and searchable; purchase actions are disabled. Availability is not stock/quantity tracking.

### `perfume_size_prices`

- Composite unique key `(perfume_id, bottle_size_id)` and nonnegative/positive integer-Toman price constraint (sold prices must be positive).
- Current price is editable, but order items preserve the exact price used at checkout.

### `perfume_images`

- Owns object key, original filename metadata only if safe/needed, MIME derived from actual bytes, byte size, width/height, localized alt text, ordering index, primary flag, publication status and timestamps.
- Ordered by a non-unique `position` (ties break by `id`; reorders rewrite positions in one transaction); at most one primary image per perfume, enforced by a partial unique index.
- Draft images use private RustFS staging objects; published images are promoted to the public media bucket only after server-side validation and transformation. Store object keys, not temporary presigned URLs.

### Taxonomy join tables

- `perfume_scent_notes`, `perfume_occasions` and any required category join table use unique composite `(perfume_id, taxonomy_id)` constraints.

### `favorites`

- Account-owned; unique `(user_id, perfume_id)`. Guests trigger a sign-in dialog and create no server record. An unavailable published perfume may still be favorited. Favorites for archived perfumes remain stored; the profile shows a localized non-linked 'No longer listed' row with a remove action. Archived perfumes are excluded from Suggested ranking until republished; a retained favorite becomes eligible again on republish. Favorite list order is most recently favorited first.

### `reviews`

- Store each review submission as a history-preserving row with ranking (1-5), text/comment, moderation state (`pending`, `verified`, `rejected`, `hidden`), moderation reason, `verified_at`, and created/updated/moderated timestamps. Enforce at most one currently active `pending`/`verified` review per user/perfume with a PostgreSQL partial unique index. Rejected and hidden rows remain in history but do not block resubmission; do not use an unconditional unique `(user_id, perfume_id)` constraint.
- Any signed-in user may review. Buyer badge is derived from trusted paid-order history with a matching perfume and an order that is neither cancelled nor fully refunded; it must not be a client-editable flag.
- Hidden/removed reviews remain stored for moderation/audit and no longer contribute to the public list/average ranking.
- The row keeps only the latest moderation (`moderation_reason`, `moderated_by`, `moderated_at`, plus `verified_at`); the moderation history is the append-only audit log (`review.verify|reject|hide`). Transitions are `pending` → `verified`, `pending` → `rejected`, `verified` → `hidden`; rejected and hidden are final. Admin queue indexes: `reviews_moderation_queue_idx` (pending, `created_at`), `reviews_verified_admin_idx` on `(verified_at DESC, id DESC) WHERE status = 'verified'`, and `reviews_moderated_admin_idx` on `(status, moderated_at DESC, id DESC) WHERE status IN ('rejected','hidden')` (`.specs/admin-reviews/spec.md`).

## Orders and checkout snapshots

### `orders`

- UUID, human-readable unique order number (identity sequence), purchaser user reference, order state, created/updated timestamp, `paid_at`, `checkout_locale` (`fa` or `en`) captured at checkout, purchaser's verified `purchaser_phone_snapshot` captured at order creation, optional additional order-only telephone, delivery destination snapshot fields, recipient phone snapshot, delivery fee snapshot, gift-wrap selection/fee snapshot, merchandise subtotal, discount amount, final payable amount, discount code/percentage/qualifying-subtotal/discount-amount snapshot, and optional shipped tracking code. (The payment deadline and redirect count live on `payment_intents`; a cancellation request is a row in `order_cancellation_requests`, not columns on `orders`.) The Iran Post tracking URL prefix/template is one global shop setting and is not snapshotted per order; when a code exists, customer order detail uses the current prefix plus the URL-encoded tracking code. Only basic HTTP(S) URL syntax is validated; no external network, availability, or TLS certificate check occurs in v1. Existing order purchaser phone snapshots are stable if the account phone later changes.
- Delivery fee and free-delivery threshold must be configured before checkout is enabled. An order snapshots the current fee/threshold evaluation; later setting changes do not rewrite existing orders.
- Order address snapshot is not a live foreign-key rendering of a saved address. Editing a saved address never changes historical orders.
- A separate `order_delivery_corrections` (or equivalent audit-linked) record holds any pre-shipment fulfillment-only destination/contact correction: actor, reason, timestamp, and corrected address/recipient-phone fields. It never overwrites the original checkout-time snapshot and never touches product lines, prices, discount, delivery fee, gift-wrap fee, or payable total. Only permitted while the order is `paid`/`processing` and before `shipped`; requires `manage-order-fulfillment`.

### `order_items`

- Each row snapshots perfume ID/slug/display names (Persian and English), bottle size/ml, unit price Toman, quantity, line subtotal, and the primary-image object key used at order time (mandatory, not conditional). Order data remains meaningful after a perfume is edited/archived.
- Media objects referenced by any `order_items.image_key` MUST NOT be physically deleted, even once unlinked/replaced in the perfume's live gallery (e.g. via reference counting or a retained-media flag checked before storage deletion). If a referenced object is ever missing, the UI falls back to one fixed generic bilingual placeholder image rather than erroring.
- The checkout quote/confirmation token is opaque, server-generated, and expires five minutes after issuance. It is bound to the authenticated user, exact cart lines, current product/size prices, address/contact choice, checkout locale, discount reservation/eligibility result, delivery/gift-wrap configuration (including a persisted settings revision or equivalently reliable fingerprint), and computed total. Any material input change invalidates the quote, including an admin change to delivery fee, free-delivery threshold, or gift-wrap fee while the quote is outstanding. Order creation validates the token's owner, expiry, unused state, binding, and current data and recomputes all inputs transactionally; a changed/expired quote requires a fresh customer confirmation, and one quote token can create at most one order. Do not trust a client-computed quote or total. Product cards show the lowest enabled-size price with a localized “From”/“از” label and explicit Toman/تومان currency; detail pages show the selected size's price.
- Cart line uniqueness is `(perfume_id, bottle_size_id)` in the browser, with integer quantity 1–5. The cart and last-displayed unit prices remain browser-local; displayed prices are comparison data only, not authoritative checkout prices.

### `order_state_history`

- Append-only actor/source, prior state, next state, timestamp, reason/code, and correlation ID. Avoid duplicating sensitive payloads.

### Cancellation requests

- One active cancellation request per order. Store requester, reason, optional note, admin decision, rejection reason if rejected, timestamps, and status. A pending request is a flag, not a separate order state, and blocks shipping. Shoppers cannot withdraw it.

## Payments and reconciliation

### `payment_attempts`

- `payment_intents` (see the section above) identifies one order payment or one wallet top-up; multiple wallet top-up intents may be active/unresolved independently for the same user. Each row stores provider key, local attempt/idempotency key, redirect sequence, created/deadline timestamps, local attempt status (`created`, `redirected`, `superseded`, `succeeded`, `failed`, `cancelled`, `expired`, `pending`, `unknown`, `unsupported` as appropriate), provider authority/reference unique within provider scope, integer-Toman amount snapshot, safe response code, and verified timestamp. Each payment intent has at most one current authority.
- For Zarinpal, issuing a new authority atomically marks the previous attempt `superseded` and makes the new authority current. Stale/superseded authorities cannot settle the intent. Future adapters must declare whether they support authority supersession; if not, enforce a one-redirect fallback rather than allowing multiple live authorities.
- Do not persist raw gateway secrets, card authentication data, or unredacted provider bodies. Callback processing uses unique event/callback/authority keys plus DB constraints to avoid double settlement.
- One server-side verification call per processable callback/attempt in v1, no automatic retries or polling. Unknown/late success enters manual reconciliation and does not auto-fulfill an expired/cancelled order.

### Payment reconciliation

- Persist a manual case/flag linked to a payment intent and attempt; the intent may be an order payment or wallet top-up. Record reason (`unknown`, `late_success`, superseded-authority success, duplicate success, amount/reference mismatch, etc.), opened/resolved timestamps, resolution evidence/reference, actor, and outcome. Admin reconciliation does not trigger a second verification API request; admins review provider portal evidence and record the outcome. Resolution MUST be idempotent and auditable. A merchant-confirmed late wallet top-up may be credited to the wallet exactly once through an explicit audited reconciliation action tied to the original top-up and its provider reference/amount; amount mismatch requires explicit confirmation of actual received amount and a reason, and credits exactly that confirmed amount. A verified gateway payment received for an expired/cancelled order MUST NOT reopen or fulfill that order; the admin records completion of a manual external refund of the actual amount received by the gateway. A distinct second successful gateway transaction after an order has already settled creates an overpayment case; an authorized admin records a manual return of only the actual extra gateway-received amount without changing the original order state or settling/fulfilling twice. Repeated callbacks for the same transaction are idempotent no-ops after reference matching. For a wallet-plus-gateway order, this is only the amount actually received by the gateway; the released wallet hold MUST NOT be reactivated or debited. These reconciliation-only remittances do not introduce general partial-order refunds or a separate refund state machine.

## Wallet and financial ledger

### `wallet_accounts`, `wallet_ledger_entries`, `wallet_holds`

- Ledger entries are immutable signed integer-Toman movements tied to top-up, order debit, refund, or admin adjustment, with unique idempotency/reference constraints.
- Posted balance is derived from ledger entries (a cached balance may be used only if updated atomically and verifiable against the ledger). Active holds are separate records and do not change posted balance.
- Available-to-spend = posted balance − active holds. It must never be negative. Each order may hold its wallet contribution at most once; further redirects reuse the same hold. A pending order's hold is consumed on timely successful settlement; it is released atomically on shopper cancellation or expiry even when the provider result is unknown. Reconciliation does not extend a hold beyond the order's pending lifecycle.
- Wallet refunds create one credit ledger entry; the entry and order transition to `refunded` commit atomically.
- Admin adjustments create a compensating immutable entry with mandatory reason, actor, timestamp, and audit event. They cannot edit ledger history or consume held funds. The idempotency key is `adjustment:<requestId>` (client-generated per dialog); the entry is written by the shared generic ledger writer under the wallet row lock, which top-up settlement and the future hold writer also take (`.specs/admin-wallets/spec.md`). The admin Wallets list orders by `wallet_accounts_updated_idx` on `(updated_at DESC, id DESC)`.

## Discounts

### `discount_codes`, `discount_redemptions`, `discount_reservations`

- Codes have normalized/case-insensitive unique code, 1–99 integer percentage, start/end, active flag, optional pre-discount merchandise minimum, optional global maximum redemptions and timestamps. Pending order reservations and immutable order discount snapshots remain valid if the code is later edited, disabled, or reaches the end of its validity window; such changes govern new quotes/orders only.
- Redemptions/reservations use unique constraints on `(discount_code_id, user_id)` for the one-successful-use rule and one active reservation per relevant order/code. Global capacity and per-user eligibility are reserved atomically when a pending order is created.
- Discount is applied only to merchandise subtotal, excludes delivery/gift wrap, floors to whole Toman, and cannot stack. Successful payment consumes redemption permanently even after later refund. An unconsumed reservation is released atomically when the pending order is cancelled or expires, regardless of an unresolved provider result; reconciliation is separate from redemption reservation lifecycle.
- Admin management (`.specs/admin-discounts/spec.md`): a code with any reservation row is "used"; its code text and percentage are then locked, its limit cannot go below `used_count`, and it cannot be deleted (a never-used code can). An index on `discount_reservations (discount_code_id, status)` backs the usage counts.

## Content and settings

- `faqs`: localized question/answer, ordering index, timestamps, no status state. All entries publish immediately. Admins may delete all; empty list means the public FAQ section is omitted. The initial FAQ list is empty and FAQ rows are never database seed content.
- Singleton/config tables (or a documented settings table) store delivery base fee, free-delivery merchandise threshold, optional gift-wrap fee, public contact/social information, homepage/about content, policy page copies, and any configured public tracking URL. Required checkout settings have an explicit configured/completed state; checkout is disabled with an admin-facing setup warning until required fee values are set.
- Policy content must be approved in both locales before public publication; app code must not invent legal copy.

## Notifications and audit

- `notifications` stores one logical in-system admin notification per source event/type with source reference, localized type/reference and dedupe key. Per-admin read state MUST be stored separately, e.g. in `admin_notification_reads` keyed uniquely by `(notification_id, admin_user_id)` with `read_at`; absent read-row means unread for that admin. Marking one admin's notification read never changes another admin's read state and never resolves source work.
- `notification_outbox` stores event type, idempotency key, semantic template key/locale and no more than three provider token values for templated SMS (never an arbitrary rendered SMS body), or channel-appropriate minimal payload, delivery channel, attempt count, next attempt time, lease/claim status, `delivered_at`, `terminal_failed_at`, and last safe failure category. Domain transition and logical notification/outbox creation commit in the same database transaction. Successful-delivery payload/destination details are retained for 90 days; terminal-failure details for 180 days, then sensitive payload/destination values are purged while minimal source/idempotency/delivery metadata remains.
- Unique dedupe keys prevent duplicate logical notifications/outbox events. External delivery may rarely duplicate if provider acceptance occurs before response loss; delivery results are tracked per channel. Notification/auth services call only the stable `SmsProvider` interface using semantic event/locale and typed variables. An external adapter may map them to provider-managed template names/IDs and pass at most three token values; a future in-house adapter may render approved localized content through the same contract. The vendor and external template IDs remain deferred. OTP codes are excluded from durable outbox/payload/log/audit/telemetry records; the active OTP challenge plaintext is the explicit, short-lived v1 exception documented in the authentication spec.
- `admin_audit_events` is append-only via app behavior, with actor, action, entity, timestamp, outcome, safe changed-field summary, reason where required, and request/correlation ID. Full OTPs, secrets, credentials, or full refund destinations never appear in audit/log payloads.

## Anonymous Popular events

- `catalog_events` records event kind, perfume/search-result reference, random visitor ID, event time and minimum fields needed to exclude bots. Do not collect user account identity or persistent device fingerprint for this ranking.
- Deduplication allows at most one detail view per `(visitor, perfume, Tehran calendar day)` and one search-result appearance per `(visitor, perfume, normalized query, Tehran calendar day)`. Keep event detail rows for 35 days; ranking score is rolling 30 days. Do not retain full IP addresses for ranking; bot filtering must be documented and bounded.

## Required indexes/constraints to include in migrations

At minimum: unique user phone; session ID hash; role/permission keys and join pairs; perfume slug; one price per perfume/size; unique taxonomy joins; one favorite per user/perfume and one active review per user/perfume under the status-specific partial unique constraint; order number; provider authority/reference; unique idempotency and callback keys; order state history order/time; one wallet hold per relevant order contribution; immutable wallet ledger references; discount code normalized key and reservations/redemptions; FAQ order index; unique notification/outbox dedupe keys; unique `(notification_id, admin_user_id)` for per-admin notification read state; Popular event dedupe/index on visitor/time and perfume/time.

Exact column types, deletion policies and partial indexes must be implemented in schema/migrations and verified with real PostgreSQL integration tests. A schema-only TypeScript type does not replace database constraints.

## Orders effort schema changes (wayfinder map GitHub #213)

One reviewed migration per build slice that needs it (`just db-generate <name>`, SQL inspected, tests); the build plan is `.specs/orders-effort/plan.md`.

- **Slice 1 (`0013_orders-foundations`, done):** the `orders`, `order_delivery_corrections`, `order_refunds` and `payment_reconciliation_cases` changes below, except that the hourly order limit reuses the existing `orders_user_recent_idx (user_id, created_at DESC)` instead of a new creation-time index. `orders.state` is written only by `transitionOrder` (`server/services/order-transitions.service.ts`).
- **`orders`:** nullable `recipient_given_name`, `recipient_family_name` (the Recipient snapshot; the recipient phone already exists). Indexes `orders(user_id, state)` and the creation time for the open-order and hourly limits; `orders(created_at, id)`; `orders(purchaser_phone_snapshot)`; `orders(recipient_phone)`; a partial index for `state = 'paid'`.
- **`checkout_quotes`:** the fingerprint includes the wallet contribution (no column change).
- **`order_delivery_corrections`:** recipient given and family name columns.
- **`order_refunds`:** a `transferred_on` date for a recorded bank transfer (the completion timestamp stays `completed_at`).
- **`payment_reconciliation_cases`:** `return_details_requested_at` and a `transferred_on` date for manual returns.
- **Slice 2 (`0014_notification-channels`, done):** every change in the `notifications`, `notification_outbox`, `admin_notification_channel_preferences` and `notification_channel_health` bullets below; the per-admin message language is the new `admin_notification_settings (admin_user_id, message_locale, updated_at)` table (a missing row means `fa`). Events are written only through `recordNotificationEvent` / `resolveAttention` (`server/services/notification-events.service.ts`); the SMS and attention catalogs are `shared/constants/notification-catalog.ts`.
- **`notifications`:** `tokens text[]` with the same at-most-3 check as the outbox.
- **`notification_outbox`:** status `skipped` with `skipped_at`, nullable `recipient_user_id` (set only on admin channel rows); the status/timestamp check covers `skipped`.
- **New `admin_notification_channel_preferences`** `(admin_user_id, channel, enabled, updated_at)`, primary key `(admin_user_id, channel)`; a missing row means on. The per-admin message language is stored with the admin's notification settings.
- **New `notification_channel_health`** `(channel, status, since, consecutive_failures, last_failure_category, next_probe_at)`.
- **`admin_telegram_bindings`:** `ended_reason` gains `rebound` and `blocked_by_user` (text, no enum change).

## Refund eligibility invariant

Ordinary in-app full refunds are only available for orders cancelled before shipment. There is no ordinary refund transition for `shipped` or `delivered`; post-shipment/delivery damage, replacement, and compensation requests are handled outside the application in v1. For eligible mixed-source orders, a full refund selects one destination for the entire payable amount (wallet credit OR manual card/IBAN transfer), never a source-by-source split. Reconciliation-only returns for actual late/duplicate gateway receipts remain separate records and do not change the original order to `refunded`.

## Blog effort schema changes (wayfinder map GitHub #473, 2026-12-19)

One reviewed migration (`just db-generate blog-schema`, SQL inspected, PostgreSQL integration tests). Follows `.specs/blog/spec.md`, `.specs/admin-blog/spec.md`, and ADR-0035. Schema lives in `server/database/schema/blog.ts` (re-exported from `index.ts`).

- **Enums (`shared/constants/database-enums.ts` & `server/database/schema/enums.ts`):**
  - `media_purpose`: add `'blog'` (`ALTER TYPE media_purpose ADD VALUE 'blog'`).
  - `blog_locale_status`: new `pgEnum("blog_locale_status", ["draft", "published"])`.
- **`blog_categories`:**
  - `id` (`uuid`, PK default `uuidv7()`),
  - `name_fa` (`text`, `NOT NULL`, `CHECK (btrim(name_fa) <> '' AND char_length(name_fa) <= 80)`),
  - `name_en` (`text`, `NOT NULL`, `CHECK (btrim(name_en) <> '' AND char_length(name_en) <= 80)`),
  - `slug` (`text`, `NOT NULL`, `CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80)`),
  - `search_text` (`text`, `NOT NULL`, default `''`, `pg_trgm` GIN index `blog_categories_search_trgm_idx`),
  - `created_at` (`timestamptz`, `NOT NULL`), `updated_at` (`timestamptz`, `NOT NULL`).
  - Unique indexes: `blog_categories_name_en_unique` on `lower(btrim(name_en))`, `blog_categories_slug_unique` on `slug`.
  - Composite FK `(id, slug) -> blog_category_slugs(category_id, slug)` (`ON DELETE RESTRICT`, matching `perfumes` / `perfume_slugs`).
- **`blog_category_slugs`:**
  - `id` (`uuid`, PK default `uuidv7()`),
  - `category_id` (`uuid`, `NOT NULL`, FK → `blog_categories.id` `ON DELETE CASCADE`),
  - `slug` (`text`, `NOT NULL`, `CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80)`),
  - `is_current` (`boolean`, `NOT NULL`, default `true`),
  - `created_at` (`timestamptz`, `NOT NULL`).
  - Unique `blog_category_slugs_slug_unique` on `slug`; composite unique `(category_id, slug)`; partial unique `blog_category_slugs_one_current_unique` on `category_id WHERE is_current`.
  - Non-current rows serve permanent `301` redirects to `/blog/category/{currentSlug}` (and `/en/blog/category/{currentSlug}`); self-reclaim flips the old row back to `is_current = true` inside one transaction.
- **`blog_articles`:**
  - `id` (`uuid`, PK default `uuidv7()`),
  - Shared fields:
    - `slug` (`text`, nullable while both locales are `draft`, `CHECK (slug IS NULL OR (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 120))`),
    - `category_id` (`uuid`, nullable on draft, FK → `blog_categories.id` `ON DELETE RESTRICT`),
    - `cover_media_object_id` (`uuid`, nullable on draft, FK → `media_objects.id` `ON DELETE RESTRICT`),
    - `ever_published` (`boolean`, `NOT NULL`, default `false` — tracks whether slug edits must preserve historical 301 rows),
  - Persian (`fa`) locale fields:
    - `status_fa` (`blog_locale_status`, `NOT NULL`, default `'draft'`),
    - `title_fa` (`text`, nullable), `short_description_fa` (`text`, nullable),
    - `seo_title_fa` (`text`, nullable), `meta_description_fa` (`text`, nullable),
    - `cover_alt_fa` (`text`, nullable),
    - `body_fa` (`jsonb`, nullable — strict ProseMirror JSON AST per ADR-0035),
    - `published_at_fa` (`timestamptz`, nullable — set on first `fa` publish, preserved across edits/republishes),
    - `content_updated_at_fa` (`timestamptz`, nullable — initialized to `published_at_fa`, bumped on published `fa` or shared-field edits),
  - English (`en`) locale fields: exact mirror (`status_en`, `title_en`, `short_description_en`, `seo_title_en`, `meta_description_en`, `cover_alt_en`, `body_en`, `published_at_en`, `content_updated_at_en`),
  - `search_text` (`text`, `NOT NULL`, default `''`, `pg_trgm` GIN index `blog_articles_search_trgm_idx`),
  - `created_at` (`timestamptz`, `NOT NULL`), `updated_at` (`timestamptz`, `NOT NULL` — also used as optimistic concurrency token for `409 stale_content`).
  - Constraints & indexes:
    - `CHECK` `blog_articles_at_least_one_title`: `btrim(coalesce(title_fa, '')) <> '' OR btrim(coalesce(title_en, '')) <> ''`.
    - `CHECK` `blog_articles_fa_published_complete`: `status_fa <> 'published' OR (slug IS NOT NULL AND category_id IS NOT NULL AND cover_media_object_id IS NOT NULL AND btrim(coalesce(title_fa, '')) <> '' AND btrim(coalesce(short_description_fa, '')) <> '' AND btrim(coalesce(cover_alt_fa, '')) <> '' AND body_fa IS NOT NULL AND published_at_fa IS NOT NULL AND content_updated_at_fa IS NOT NULL AND ever_published)`.
    - `CHECK` `blog_articles_en_published_complete`: exact mirror for `en`.
    - Unique index `blog_articles_slug_unique` on `slug` (`WHERE slug IS NOT NULL`).
    - Composite FK `(id, slug) -> article_slugs(article_id, slug)` (`ON DELETE RESTRICT`, enforced when `slug IS NOT NULL`; note PostgreSQL `MATCH SIMPLE` skips the check while `slug IS NULL`).
    - Public listing indexes: partial `blog_articles_fa_listing_idx` on `(published_at_fa DESC, id DESC) WHERE status_fa = 'published'`, partial `blog_articles_en_listing_idx` on `(published_at_en DESC, id DESC) WHERE status_en = 'published'`, category-filtered partial indexes on `(category_id, published_at_fa DESC, id DESC) WHERE status_fa = 'published'` and mirror for `en`.
    - Admin list index: `blog_articles_updated_idx` on `(updated_at DESC, id DESC)`.
- **`article_slugs`:**
  - `id` (`uuid`, PK default `uuidv7()`),
  - `article_id` (`uuid`, `NOT NULL`, FK → `blog_articles.id` `ON DELETE CASCADE`),
  - `slug` (`text`, `NOT NULL`, `CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 120)`),
  - `is_current` (`boolean`, `NOT NULL`, default `true`),
  - `created_at` (`timestamptz`, `NOT NULL`).
  - Unique `article_slugs_slug_unique` on `slug`; composite unique `(article_id, slug)`; partial unique `article_slugs_one_current_unique` on `article_id WHERE is_current`.
  - Hard-deleting an Article clears `blog_articles.slug = NULL` first (or deletes in one transaction after breaking the FK) and cascades `article_slugs` rows, freeing its slugs.
- **`blog_article_media`:**
  - Composite PK `(article_id, locale, media_object_id)` where `locale` is `text` (`CHECK (locale IN ('fa', 'en'))`),
  - `article_id` (`uuid`, `NOT NULL`, FK → `blog_articles.id` `ON DELETE CASCADE`),
  - `media_object_id` (`uuid`, `NOT NULL`, FK → `media_objects.id` `ON DELETE RESTRICT`),
  - Index `blog_article_media_media_idx` on `(media_object_id)`.
  - Replaced transactionally from the validated ProseMirror JSON AST on every Article save; protects referenced inline images from `media-gc` and drives per-locale publish-time bucket promotion.
- **`blog_article_perfumes`:**
  - Composite PK `(article_id, locale, perfume_id)` where `locale` is `text` (`CHECK (locale IN ('fa', 'en'))`),
  - `article_id` (`uuid`, `NOT NULL`, FK → `blog_articles.id` `ON DELETE CASCADE`),
  - `perfume_id` (`uuid`, `NOT NULL`, FK → `perfumes.id` `ON DELETE RESTRICT`),
  - Index `blog_article_perfumes_perfume_idx` on `(perfume_id)`.
  - Replaced transactionally from `perfumeCard` nodes and `perfume` link marks in the validated AST on every save.
