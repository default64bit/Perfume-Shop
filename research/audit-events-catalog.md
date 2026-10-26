# Audit events as written today: actions, entities and summary shapes

Resolves GitHub issue #253 (child of wayfinder map #252). Primary sources only: code and specs in this repository.

**Snapshot.** Branch `research/audit-events-catalog` is cut from `origin/develop` at `8a7ef66` ("Checkout and Orders: Verification pass (slice 19 of 19, #251)"). The worktree's own HEAD was `master` (`1e1d743`), which is behind `develop` and contains no audit-writing code at all, so `develop` is the baseline. Everything below is "as written on develop at 8a7ef66". Paths are repo-relative; `file:line` points at the code that writes (or defines) the thing.

## 1. Headline facts

- **61 distinct action keys are written by code**; **0 action keys are named by a spec but not written**. Every key a spec names literally (`review.*`, `shop_settings.update_*`, `wallet.adjust`, `telegram-binding.*`, `refund*`, `order.*`, ...) is written. What is missing is a whole *domain*: **FAQ entries / FAQ order, About, policy bodies and public contact/social settings** (`.specs/audit-log/spec.md:17`, `.specs/shop-content/spec.md:86,95`). No spec names an action key for them, and no code mutates them yet (`app/pages/admin/shop-content.vue` is an `AdminPlaceholderPage`, no `server/api/v1/admin/shop-content*` route, no service).
- The issue text says the code "writes a bare `update_delivery`". On `develop` that is only the internal parameter name; the persisted key is **`shop_settings.update_delivery`** (`server/services/admin-shop-settings.service.ts:45,63`; asserted by `tests/integration/admin-shop-settings.test.ts:142-148`). The "bare" reading came from the older `master` spec/code. No gap there.
- **`denied` and `failed` outcomes are never written anywhere.** The enum has them (`shared/constants/database-enums.ts:100`, `server/database/schema/enums.ts:68`) and `insertAuditEvent` accepts them (`server/repositories/admin-audit.repository.ts:10`), but the only callers pass the literal `"success"` (`server/services/admin-audit.service.ts:39`; direct writers listed in section 4). A page can rely on every row being `success` today.
- **No read path exists besides one.** There is no audit list repository/service/API and the page is a placeholder (`app/pages/admin/audit-log.vue:1-9`, `permission: "view-audit-log"`). The only reader is `trackingEditsOf` for the order timeline (`server/repositories/admin-order-detail.repository.ts:362-376`).
- Actor `NULL` happens in exactly one writer (system actor, Telegram chat blocked): `server/services/telegram-binding.service.ts:83`.

## 2. How events are written

| Fact | Evidence |
|---|---|
| Table columns: `id` uuidv7 PK, `actor_user_id` nullable FK -> `users.id` ON DELETE RESTRICT, `action` text NOT NULL (CHECK not blank), `entity_type` text NOT NULL, `entity_id` text NULL, `outcome` enum NOT NULL, `change_summary` jsonb NULL, `reason` text NULL, `correlation_id` text NULL, `created_at` timestamptz default `now()` | `server/database/schema/audit.ts:10-29`; `server/database/migrations/0001_initial-schema.sql:748-760` |
| Append-only: UPDATE/DELETE and TRUNCATE rejected by triggers; no retention or cleanup | `server/database/migrations/0002_immutability-and-singletons.sql:13-19`; `.specs/audit-log/spec.md:62`; test `tests/integration/database/schema.test.ts:659-662` |
| `entity_id` is free `text` with **no FK** and no per-type format check; `change_summary` is untyped jsonb with no version or schema marker | `server/database/schema/audit.ts:18-20` |
| Single low-level writer `insertAuditEvent(db, event)` | `server/repositories/admin-audit.repository.ts:18-28` |
| The normal path `auditedTransaction(db, ctx, work)` runs the mutation and the event in one DB transaction, hardcodes `outcome: "success"`, and writes nothing when `work` returns `audit: null` (a no-op save) or one event per entry when it returns an array | `server/services/admin-audit.service.ts:25-46` (outcome at `:39`) |
| `AuditEntry` has no `outcome` field, so `auditedTransaction` cannot express `denied` or `failed` | `server/services/admin-audit.service.ts:4-11` |
| `correlation_id` is the request id (`event.context.requestId`), passed by `auditContext()`; the Telegram writers and phone-change fallbacks may omit it | `server/utils/admin-handlers.ts:9-12`; `server/services/telegram-binding.service.ts:35,51,68,83` (no correlationId) |
| Only three files call `insertAuditEvent` directly (everything else goes through `auditedTransaction`): `account-access.service.ts:44`, `phone-change.service.ts:236`, `telegram-binding.service.ts:35,51,68,83` | grep result |
| Permission denials are thrown by `requirePermission` / service guards **before** any audit code; `requirePermission` itself writes nothing ("the helper does not write audit rows itself") | `server/utils/require-auth.ts:13`; `.specs/admin-shell/spec.md:142` |

## 3. Action catalog (every action key written by code)

Legend. **Writer** = `file:line` of the audit call. **entityId** = what is stored in `entity_id`. **Reason** = the dedicated `reason` column (`-` = never). **Actor** = always the signed-in admin unless noted. **Page** = whether an admin page exists that can be linked to for that entity. All rows are `outcome = success`.

Summary conventions used in the "changeSummary" column: `{from,to}` = per-field old/new pair; `old/new` = top-level sibling objects; `ids` = uuid arrays.

### 3.1 Catalog

| Action | Writer | entityType | entityId | changeSummary | Reason | Page for the entity |
|---|---|---|---|---|---|---|
| `product.create` | `server/services/admin-products.service.ts:312-317` | `perfume` | new perfume id | `{ sections: string[], status:"draft", slug, brandId?, gender?, temperature? }` | - | `/admin/products/[id]` |
| `product.update` | `admin-products.service.ts:371` (summary built `:358-370`) | `perfume` | perfume id | `{ sections: string[], slug?:{from,to}, prices?:{ [bottleSizeId]:{from,to} }, brandId?:{from,to}, gender?:{from,to}, temperature?:{from,to} }`; no event when nothing changed (`:340`) | - | `/admin/products/[id]` |
| `product.publish` | `admin-products.service.ts:418` (key `:445`) | `perfume` | perfume id | `{ status:{from,to} }` | - | `/admin/products/[id]` |
| `product.archive` | `admin-products.service.ts:418` (key `:448`) | `perfume` | perfume id | `{ status:{from,to} }` | - | `/admin/products/[id]` |
| `product.restore` | `admin-products.service.ts:418` (key `:451`) | `perfume` | perfume id | `{ status:{from,to} }` | - | `/admin/products/[id]` |
| `product.availability` | `admin-products.service.ts:461` | `perfume` | perfume id | `{ availability:{from,to} }`; none when unchanged (`:459`) | - | `/admin/products/[id]` |
| `brand.create` | `server/services/admin-brands.service.ts:63` | `brand` | new id | `{ nameEn, nameFa, image?:"set" }` | - | `/admin/brands` (list only, no per-record URL) |
| `brand.update` | `admin-brands.service.ts:96` (built `:88-95`) | `brand` | id | changed-fields object: `nameEn?:{from,to}`, `nameFa?:{from,to}`, `image?:"set"\|"removed"`, `imageAlt?:"changed"`. **Written even when nothing changed, giving `{}`** (no null guard) | - | `/admin/brands` |
| `brand.delete` | `admin-brands.service.ts:113` | `brand` | id (record is gone) | `{ nameEn }` | - | none (record deleted; list only) |
| `scent-note.create` | `server/services/admin-taxonomy.service.ts:82` (key via `${d.kind}.create`, `:57`) | `scent-note` | new id | `{ nameEn, nameFa, image?:"set" }` | - | `/admin/scent-notes` (list only) |
| `scent-note.update` | `admin-taxonomy.service.ts:113` | `scent-note` | id | same shape as `brand.update`; also written when nothing changed (`{}`) | - | `/admin/scent-notes` |
| `scent-note.delete` | `admin-taxonomy.service.ts:130` | `scent-note` | id (gone) | `{ nameEn }` | - | none |
| `occasion.create` / `occasion.update` / `occasion.delete` | `admin-taxonomy.service.ts:82,113,130` (descriptor `OCCASION`, `server/repositories/admin-taxonomy.repository.ts:20`) | `occasion` | id | as the scent-note rows (no `image` fields: occasions have no image, `:20`) | - | `/admin/occasions` (list only); deleted rows have none |
| `bottle-size.create` | `server/services/admin-bottle-sizes.service.ts:52` | `bottle_size` | new id | `{ sizeMl }` | - | `/admin/bottle-sizes` (list) |
| `bottle-size.enable` | `admin-bottle-sizes.service.ts:82` | `bottle_size` | id | `{ sizeMl }` | - | `/admin/bottle-sizes` |
| `bottle-size.disable` | `admin-bottle-sizes.service.ts:94` | `bottle_size` | id | `{ sizeMl }` | - | `/admin/bottle-sizes` |
| `bottle-size.delete` | `admin-bottle-sizes.service.ts:113` | `bottle_size` | id (gone) | `{ sizeMl }` | - | none |
| `bottle-size.prices` | `admin-bottle-sizes.service.ts:158` | `bottle_size` | size id | `{ sizeMl, count, changes:{ [perfumeId]:{from:number\|null,to:number} } }`; none when unchanged (`:152`). **Unbounded size** (one entry per changed perfume) | - | `/admin/bottle-sizes/[id]/prices` |

### 3.2 Accounts, roles, Telegram, admin self-service

| Action | Writer | entityType | entityId | changeSummary | Reason | Actor / notes | Page |
|---|---|---|---|---|---|---|---|
| `user.create` | `server/services/admin-user-access.service.ts:61-65` | `user` | new user id | `{ userId, roles?: ids, names:"present"\|"absent" }` | - | admin | `/admin/users/[id]` |
| `user.update` | `server/services/admin-users.service.ts:87` | `user` | user id | `{ fields: ("givenName"\|"familyName")[] }` - field names only, never values; none when unchanged (`:85`) | - | admin | `/admin/users/[id]` |
| `user.promote` | `admin-user-access.service.ts:102` | `user` | user id | `{ roles: ids }` | - | admin | `/admin/users/[id]` |
| `user.roles` | `admin-user-access.service.ts:113` | `user` | user id | `{ added: ids, removed: ids }`; none if same set (`:108`) | - | admin | `/admin/users/[id]` |
| `user.disable` | `server/services/account-access.service.ts:69-76` | `user` | user id | `{ userId, wasAdmin, heldSuper, sessionsRevoked }` | **yes** (`request.reason`) | admin | `/admin/users/[id]` |
| `user.enable` | `account-access.service.ts:89` | `user` | user id | `{ userId }` | **yes** | admin | `/admin/users/[id]` |
| `user.demote` | `account-access.service.ts:109-115` | `user` | user id | `{ removedRoles: ids, sessionsRevoked }` | **yes** | admin | `/admin/users/[id]` |
| `role.create` | `server/services/admin-roles.service.ts:95` | `role` | new role id | `{ name, permissions: key[] }` (catalog order) | - | admin | `/admin/roles/[id]` |
| `role.update` | `admin-roles.service.ts:133` | `role` | role id | `{ name?:{from,to}, added: key[], removed: key[] }`; none when unchanged (`:127`) | - | admin | `/admin/roles/[id]` |
| `role.delete` | `admin-roles.service.ts:150` | `role` | role id (gone) | `{ name, permissions: key[] }` | - | admin | none (deleted) |
| `telegram-binding.subscribe` | `server/services/telegram-binding.service.ts:51-58` | `admin_telegram_binding` | new binding id | `{ adminId, bindingId }` | - (reason is not a column here) | actor = the subscribing admin; **no correlationId** | none; link via `summary.adminId` -> `/admin/users/[id]` |
| `telegram-binding.rebind` | `telegram-binding.service.ts:52-58` | `admin_telegram_binding` | new binding id | `{ adminId, bindingId, replacedBindingId }` | - | admin; no correlationId | via `adminId` |
| `telegram-binding.stop` | `telegram-binding.service.ts:68` (user `/stop`); `:83` (blocked chat) | `admin_telegram_binding` | binding id | `{ adminId, bindingId, reason: "user_stop"\|"blocked_by_user" }` | - (reason lives inside the summary, as a code) | `:68` actor = admin; **`:83` actor = NULL (system)** | via `adminId` |
| `telegram-binding.invalidate` | three writers: `telegram-binding.service.ts:35` (rebind to other admin), `account-access.service.ts:44-53` (disable/demote), `phone-change.service.ts:236-244` (phone change) | `admin_telegram_binding` | binding id | **three different shapes**: `:35` `{ adminId, bindingId, reason:"rebound" }`; `account-access` `{ reason: "account_disabled"\|"admin_demoted" }`; `phone-change` `{ reason:"phone_changed" }` (no `adminId`, no `bindingId`) | - | `:35` actor = the *new* admin, whose `adminId` in the summary is the *old* holder (can differ); `account-access` actor = acting admin (not the binding owner); `phone-change` actor = the user themselves | **owner not in summary** for the last two writers: only joinable through `admin_telegram_bindings` by `entity_id`, or via the paired `user.disable`/`user.demote` event in the same transaction |
| `admin_notification_preference.update` | `server/services/admin-notification-settings.service.ts:49` | `admin_notification_settings` | **the acting admin's own user id** (no settings row id exists) | `{ [channelKey]:{from:boolean,to:boolean}, locale?:{from,to} }`; none when unchanged (`:44`) | - | admin | `/admin/account/notifications` (only for the viewer's own account) |

### 3.3 Orders, refunds, reconciliation, wallets, reviews

| Action | Writer | entityType | entityId | changeSummary | Reason | Page |
|---|---|---|---|---|---|---|
| `order.start_processing` / `order.ship` / `order.deliver` | `server/services/admin-order-detail.service.ts:289-294` (keys `AUDIT_ACTION`, `:261`) | `order` | order id | `{ from, to, trackingCode? }` (`trackingCode` only on `order.ship`) | - | `/admin/orders/[orderId]` |
| `order.update_tracking` | `admin-order-detail.service.ts:314` | `order` | order id | `{ old: string\|null, new: string\|null }` (**top-level `old`/`new`, not per-field `{from,to}`**); none if same (`:310`) | - | `/admin/orders/[orderId]` |
| `order.correct_delivery` | `admin-order-detail.service.ts:350` | `order` | order id | `{ fields: ("recipientGivenName"\|...\|"addressText")[] }`, never values | **yes** | `/admin/orders/[orderId]` |
| `cancellation_request.approve` | `server/services/admin-cancellation-requests.service.ts:115` | `cancellation_request` | request id | `{ orderId, from, to }` | - | `/admin/cancellation-requests` (list tabs, no per-record URL); `orderId` links to the order |
| `cancellation_request.reject` | `admin-cancellation-requests.service.ts:125` | `cancellation_request` | request id | `{ orderId }` | **yes** | same |
| `refund.choose_bank_transfer` | `server/services/admin-refunds.service.ts:78` | `order` | order id | `{ amountToman, refundId }` | - | `/admin/orders/[orderId]` |
| `refund.wallet` | `admin-refunds.service.ts:89` | `order` | order id | `{ amountToman, refundId }` | - | same |
| `refund.record_transfer` | `admin-refunds.service.ts:157` | `order` | order id | `{ refundId, amountToman, reference, transferredOn }` (`reference` here is the bank reference; reconciliation names the same concept `externalReference`) | - | same |
| `refund.switch_to_wallet` | `admin-refunds.service.ts:186` | `order` | order id | `{ amountToman, refundId }` | - | same |
| `refund_destination.reveal` | order refund panel `admin-refunds.service.ts:122`; reconciliation sheet `server/services/admin-reconciliation.service.ts:351` | `refund_destination` | destination row id | refund panel `{ orderId }`; reconciliation `{ caseId, orderId? }` | - | no page for the destination: link via `summary.orderId` or `summary.caseId` |
| `reconciliation.resolve` | single `admin-reconciliation.service.ts:242-256`; bulk `:311-318` (one event per case) | `payment_reconciliation_case` | case id | `{ resolution, subject, orderId?, expectedAmountToman, confirmedAmountToman:number\|null, evidenceReference, amountMismatchReason?, externalReference?, transferredOn?, bulk?:true }` | **yes** (`body.reason`) | `/admin/payment-reconciliation?case=<id>` |
| `reconciliation.request_return_details` | `admin-reconciliation.service.ts:283` | `payment_reconciliation_case` | case id | `{ orderId }`; none on repeat (`:277`) | - | same |
| `wallet.adjust` | `server/services/admin-wallets.service.ts:180-187` | `wallet` | **wallet account id** (not the user id) | `{ userId, amountToman (signed), balanceBeforeToman, balanceAfterToman, ledgerEntryId }`; none on idempotent replay (`:156`) | **yes** | `/admin/wallets/[userId]` takes the **user** id, so link through `summary.userId`, not `entityId` |
| `review.verify` | `server/services/admin-reviews.service.ts:111-117` (key `review.${action}`, `:112`) | `review` | review id | `{ perfumeId, authorId, ranking, from, to }` | no (`verify` has none) | `/admin/reviews?review=<id>` (`.specs/admin-reviews/spec.md:90`) |
| `review.reject` | `admin-reviews.service.ts:111-117` | `review` | review id | same | **yes** | same |
| `review.hide` | `admin-reviews.service.ts:111-117` | `review` | review id | same | **yes** | same |

### 3.4 Discounts and shop settings

| Action | Writer | entityType | entityId | changeSummary | Reason | Page |
|---|---|---|---|---|---|---|
| `discount.create` | `server/services/admin-discounts.service.ts:88` | `discount` | new id | `{ code, percentage, startsAt, endsAt, minSubtotalToman, maxRedemptions, enabled }` (`summaryOf`, `:58-66`) | - | `/admin/discounts` (list; URL state is `q`, `status`, `page` only, no per-record URL) |
| `discount.update` | `admin-discounts.service.ts:129` | `discount` | id | `{ [field]:{from,to} }` for changed fields; none if unchanged (`:125`) | - | same |
| `discount.enable` / `discount.disable` | `admin-discounts.service.ts:145` | `discount` | id | `{ code }` | - | same |
| `discount.delete` | `admin-discounts.service.ts:160` | `discount` | id (gone) | `{ code, percentage }` | - | none |
| `shop_settings.update_delivery` | `server/services/admin-shop-settings.service.ts:62-67` (key `shop_settings.${action}`, `:63`) | `shop_settings` | constant `"1"` (singleton) | `{ old:{changed fields}, new:{changed fields}, revision }` (`old`/`new` siblings, fields `deliveryFeeToman`, `freeDeliveryThresholdToman`); none if unchanged (`:54`) | - | `/admin/shop-settings` |
| `shop_settings.update_gift_wrap` | same | `shop_settings` | `"1"` | same shape, field `giftWrapFeeToman` | - | same |
| `shop_settings.update_tracking` | same | `shop_settings` | `"1"` | same shape, field `trackingUrlPrefix` | - | same |

**Count.** product 6, brand 3, scent-note 3, occasion 3, bottle-size 5, user 7, role 3, telegram-binding 4, admin_notification_preference 1, order 5, cancellation_request 2, refund 4, refund_destination 1, reconciliation 2, wallet 1, review 3, discount 5, shop_settings 3 = **61** distinct action keys (the three `order.*` transition keys are one writer; `refund_destination.reveal` and `telegram-binding.invalidate` are each written from several places but count once).

## 4. Where non-`success` outcomes could be written, and are not

- `denied`: no code path. Guards throw before the audit call (`server/utils/require-auth.ts:13`; service guards such as `if (!actor.has("issue-refunds")) throw new DomainError(403, ...)` at `server/services/admin-refunds.service.ts:52`, `:104`, `:135`, `:168`; `own_*` and `super_required` refusals inside the transaction, which then rolls back). The spec says denied attempts SHOULD be recorded and that logging failure must not allow the request (`.specs/audit-log/spec.md:35-37,48,64-66`), so this is an unmet SHOULD, not a MUST.
- `failed`: no code path. An exception inside `auditedTransaction` rolls the event back with the mutation; recording a failure would need a second write outside the rolled-back transaction, which does not exist.
- Sensitive-read failures: an undecryptable destination answers `500 refund_destination_unreadable` and **writes no audit** by design (`server/services/admin-refunds.service.ts:94`, `.specs/decision-log.md:983`). A caller without `view-refund-destinations` gets 403 and no event (`admin-refunds.service.ts:103`).
- Telegram subscription attempts that match no active admin write **no audit row, only a structured log line** (`server/notifications/telegram/bot.ts:16,67`; `.specs/telegram-bot/spec.md:50`), which is the spec's intended privacy-preserving behaviour.
- Authentication (sign-in/out) writes no audit rows by spec (`.specs/authentication/spec.md:341`). Admin reads, notification read-state and media upload are not audited (`.specs/admin-notifications/spec.md:62`, `.specs/admin-orders/spec.md:34`, `.specs/admin-users/spec.md:128`).

So `outcome` has exactly one value in the data; a page filter on it is future-proofing only.

## 5. Spec-named but not written (the gap list)

| Spec requirement | Source | Code today |
|---|---|---|
| FAQ entries create/edit/delete/**reorder**, About body, policy bodies, public contact/social configuration | `.specs/audit-log/spec.md:17`; `.specs/shop-content/spec.md:86,95` | Not implemented: placeholder page `app/pages/admin/shop-content.vue`; no route, service or event. **No action keys are named by any spec**, so the page decisions cannot anticipate them; they are an open naming question (`faq.*`, `content.*`, `contact.*` are not in any spec) |
| Discount "redemptions" | `.specs/audit-log/spec.md:17` ("changes/redemptions where administratively changed") | Only admin changes are audited (`discount.*` above). Shopper redemptions/reservations are not audited (they have their own tables); the clause reads as "administrative" only |
| Denied admin mutations; failed sensitive reads | `.specs/audit-log/spec.md:35-37` | Not written (section 4) |
| Reviewer/user-facing `view-audit-log` read API | `.specs/admin-accounts/spec.md:155`, `.specs/admin-shell/spec.md:374` | Permission and nav item exist (`shared/constants/permissions.ts:49`, `shared/constants/admin-nav.ts:73`); no endpoint, repository list or page body |

Everything else named by a spec is written: `.specs/admin-taxonomy/spec.md:85` (`scent-note.*`, `occasion.*` wildcard), `.specs/admin-products/spec.md:167`, `.specs/admin-bottle-sizes/spec.md:172`, `.specs/admin-discounts/spec.md:104`, `.specs/admin-roles/spec.md:97`, `.specs/admin-users/spec.md:53,84-91`, `.specs/admin-reviews/spec.md:157`, `.specs/admin-wallets/spec.md:127`, `.specs/admin-orders/spec.md:86`, `.specs/refunds/spec.md:75`, `.specs/admin-cancellation-requests/spec.md:58`, `.specs/telegram-bot/spec.md:69`, `.specs/notifications/spec.md:165`, `.specs/admin-shop-settings/spec.md:44`, `.specs/admin-payment-reconciliation/spec.md` (`reconciliation.*`).

## 6. Cross-cutting shape facts a page must cope with

1. **Action prefix does not equal entityType.** `product.*` -> `perfume`; `bottle-size.*` -> `bottle_size`; `refund.*` -> `order`; `reconciliation.*` -> `payment_reconciliation_case`; `wallet.adjust` -> `wallet`; `telegram-binding.*` -> `admin_telegram_binding`; `admin_notification_preference.update` -> `admin_notification_settings`; `refund_destination.reveal` -> `refund_destination`. Hyphen vs underscore is mixed in keys (`bottle-size`, `scent-note`, `telegram-binding` vs `cancellation_request`, `shop_settings`, `refund_destination`). A page needs a static action -> (entityType, label, link resolver) map; deriving it from strings will not work.
2. **entityId is not always the linkable id.** `wallet.adjust` stores the wallet account id while the page keys on user id (link via `summary.userId`); `admin_notification_preference.update` stores the actor's user id; `shop_settings.*` stores `"1"`; `refund_destination.reveal` stores a destination row with no page (use `summary.orderId`/`caseId`); `telegram-binding.invalidate` may have no `adminId` in its summary. Deleted entities (`brand`, `scent-note`, `occasion`, `bottle-size`, `discount`, `role` deletes, and their `entityId`s) have no page to open.
3. **Four old/new conventions** coexist: per-field `{from,to}` (`brand.update`, `discount.update`, `product.update`, `role.update.name`, `admin_notification_preference.update`, `product.publish` etc.); top-level `{old,new}` (`order.update_tracking`, `shop_settings.*` with nested objects); `{added,removed}` arrays (`role.update`, `user.roles`); and field-name-only lists `{fields:[...]}` / `{sections:[...]}` (`user.update`, `order.correct_delivery`, `product.*`). Also `{from,to}` in `order.*` transitions and `review.*` are *state* values, not per-field pairs.
4. **Redaction as written.** Names/amounts appear; phones, addresses, destinations, OTPs and tokens do not. `order.correct_delivery` and `user.update` store field names only. `order.ship`/`order.update_tracking` store the tracking code (not secret). `reconciliation.resolve` stores admin-typed free text (`evidenceReference`, `amountMismatchReason`, `externalReference`). `review.*` stores ids and ranking, never review text. A renderer should treat summary strings as admin-entered, escape them, and not assume a key is always present.
5. **Reason** is a dedicated column only for: `user.disable`, `user.enable`, `user.demote`, `review.reject`, `review.hide`, `cancellation_request.reject`, `order.correct_delivery`, `wallet.adjust`, `reconciliation.resolve`. `telegram-binding.*` put a machine code under `changeSummary.reason`, which is a different meaning. `reason` is internal and never shopper-visible for these (`.specs/admin-users/spec.md:53`, `.specs/admin-orders/spec.md:78`), except `wallet.adjust`, whose reason is customer-visible by spec (`.specs/admin-wallets/spec.md:135`).
6. **Actor.** `actor_user_id` is nullable in schema but non-null in 60 of 61 actions; the only NULL is `telegram-binding.stop` by the system actor (`telegram-binding.service.ts:83`). FK is RESTRICT and accounts are never deleted in v1 (`.specs/admin-accounts/spec.md:10`), so a non-null actor always resolves. The name resolver is `namesOf` in `server/repositories/admin-order-detail.repository.ts:126-130`: `users.givenName`/`familyName` joined with a space, `null` when both are blank (both columns are nullable, `server/database/schema/identity.ts:24-25`); callers then show a fallback. The order timeline is the only consumer (`server/services/admin-order-detail.service.ts:94` (`namesOf` call)).
7. **Atomicity quirks.** A single admin action can write several events at one `created_at` (`now()` is the transaction start): `user.disable` + `telegram-binding.invalidate`, `user.demote` + `telegram-binding.invalidate`, up to 20 `reconciliation.resolve` rows from `bulkNoFunds` (`admin-reconciliation.service.ts:305-320`), and `telegram-binding.invalidate` + `telegram-binding.subscribe`/`rebind` (`telegram-binding.service.ts:35,51`). Identical-timestamp rows need a tiebreaker for stable paging.
8. **Empty-summary rows.** `brand.update`, `scent-note.update` and `occasion.update` write an event with `changeSummary = {}` when the dialog is saved unchanged; every other update path skips the event. A page will show some "updated, nothing changed" rows from these three actions only.

## 7. Read paths, indexes and growth

**Existing read paths.**
- `trackingEditsOf(db, orderId)` selects `id, actorUserId, createdAt, changeSummary` with `WHERE action = 'order.update_tracking' AND entity_type = 'order' AND entity_id = $1 AND outcome = 'success' ORDER BY created_at ASC` (`server/repositories/admin-order-detail.repository.ts:362-376`). It is the only read; it depends on `action` key `order.update_tracking` and the `summary.new` field, so those two names are a stable contract (`.specs/decision-log.md:950`).
- No list/count/filter function, no `GET /api/v1/admin/audit*` route (`ls server/api/v1/admin` has none), no nav count for the audit log.
- Test coverage of the writer: `tests/integration/admin-audit.test.ts`; per-feature suites assert contents.

**Indexes** (`server/database/schema/audit.ts:24-28`; created `0001_initial-schema.sql:940-942`; no later migration touches the table):
- `admin_audit_events_time_idx (created_at DESC)`: default newest-first list and date ranges.
- `admin_audit_events_entity_idx (entity_type, entity_id, created_at DESC)`: serves "history of one record" and "all events of one entity type". It does **not** serve an `entity_id`-only lookup.
- `admin_audit_events_actor_idx (actor_user_id, created_at DESC)`: serves "by actor" (NULL actor included, btree indexes NULLs).
- Primary key `id` uuidv7 (`server/database/schema/_helpers.ts:5-8`).
- **No index on `action`, `outcome`, `correlation_id`, or `(created_at, id)`.** Filtering by action, outcome or correlation id, or combining filters (actor + entity type), will fall back to scanning the time index with a filter. There is no prefix-search index (`action LIKE 'order.%'` would need `text_pattern_ops`).

**What complicates listing an ever-growing table.**
- Rows are never deleted or archived and cannot be (triggers, `.specs/audit-log/spec.md:62`). Volume is only admin mutations (low per day), but it is monotonic forever; there is no partitioning. Nothing today bounds table size.
- Existing admin list pattern is offset paging plus `count(*)` for `total` at `ADMIN_PAGE_SIZE = 20` (`shared/schemas/admin-list.ts:4`; e.g. `server/repositories/admin-reviews.repository.ts:107`), with explicit Previous/Next controls (`AGENTS.md`). Offsets and a full-table `count(*)` degrade as the table grows; filtered counts hit the missing indexes above. A `limit 21` "has next" check or keyset on `(created_at, id)` avoids both, but `(created_at, id)` is not an index today, only `created_at`.
- `created_at` is `now()` = transaction start, so it is not commit order: a long transaction can commit later with an older timestamp than an already-visible newer row, and a new page boundary can skip or repeat it. Same-`created_at` clusters exist (section 6.7).
- `change_summary` can be large: `bottle-size.prices.changes` has one entry per changed perfume (catalog-sized), `product.update.prices` per size, `role.*` up to the whole permission catalog. A list should not ship the full jsonb for every row (fetch on expand, or select a bounded projection).
- No fast "distinct actions / entity types" query without a scan; filter option lists should come from a code-side catalog (section 3), not `SELECT DISTINCT`.
- Rendering needs per-row joins: actor name (`users`), and for linkable rows the target (order number, perfume name, user name) which costs extra queries per page; entities can be deleted (`brand`, `scent-note`, `occasion`, `bottle_size`, `discount`, `role` deletes), so the target may no longer exist and the page must degrade to the stored `entityId` plus summary names.
- Free-text fields (`reason`, `evidenceReference`, `amountMismatchReason`) are admin-entered and should be treated as untrusted display text. The `view-audit-log` permission has no prerequisite and sits in the "Settings" group (`shared/constants/permission-catalog.ts:26,76`); `view-refund-destinations` is unrelated, and no audit row ever contains the destination.

## 8. Open points handed to the page decisions (#255, #256)

1. Name and entity types for the unbuilt content domain (FAQ, About, policies, contact/social); nothing names them yet.
2. Whether to ship the page with `outcome` display/filter at all while only `success` exists, and whether to start writing `denied` (a separate, non-rolled-back write at the 403 sites) as part of or after the page.
3. Whether to normalise summary shapes (`old/new` vs `from/to`), the three `telegram-binding.invalidate` shapes, and the empty `{}` updates, or to render per-action via a map and leave the data as is.
4. Whether to add indexes (`action`, `(created_at, id)`) before shipping a filterable page.
