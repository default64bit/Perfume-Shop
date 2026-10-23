# Admin Reviews and Wallets: code and design readiness

Research for GitHub issue #170 (child of map #169, "Map: admin Reviews moderation and Wallets pages"). Facts only: no recommendations and no decisions. Each claim cites a file and line in the repository at `origin/develop` commit `e4bf292` ("User profile: verification pass (slice 21 of 21)"). "Absent" means a repository search found nothing. Where it matters, the search used is noted.

Primary sources read: the code itself, the committed migrations and their Drizzle snapshot, `.specs/reviews/spec.md`, `.specs/wallet/spec.md`, `.specs/audit-log/spec.md`, `.specs/admin-accounts/spec.md`, the Figma file `CC2UAvtrSVZeDoH9pWni5m` (read through the Figma MCP), and the earlier research note `docs/research/admin-foundations.md` on branch `origin/research/admin-foundations` (`aadf170`, cut from `1e1d743`).

## Summary

| Area | Exists and can be reused | Absent (must be built) |
|---|---|---|
| Table and list | Server-driven `DataTable` (Previous/Next, 20 rows), `DataTableEmpty`, `AdminSearchInput`, `AdminPageHeader`, `AdminEmptyState`. Two URL-state patterns: inline `q`/`page` in Brands, and a parse/build module in Products. Zod `adminListQuerySchema` + `ADMIN_PAGE_SIZE` + `pageOffset`, and `parseQuery`. | Any review or wallet list endpoint, composable or page. |
| Audit | `auditedTransaction` (mutation and audit row in one transaction), `AuditEntry`/`AuditContext`, `auditContext(event, actor)`, the append-only `admin_audit_events` table. | Any audit **reader** (`/admin/audit-log` is still a placeholder). No writer for `denied`/`failed` outcomes. |
| Guard | `requirePermission` / `requireAnyPermission` (`server/utils/require-auth.ts`), wrapping `authorizePermission` / `authorizeAnyPermission`. A repo test enforces that every admin handler calls one of them. | Nothing more is needed. |
| Reviews DB | `reviews` table with the status enum, moderation columns, the one-active partial unique index, the pending-queue partial index, and the reason/verified CHECKs. Migration `0001` and snapshot `0010` match the schema. | Any admin-side index other than the pending queue (e.g. for listing verified/hidden/rejected reviews across perfumes by date). No moderation-history table (only one set of moderation columns per row). |
| Reviews code | Public read (`catalog-reviews.*`) with the Buyer subquery, the rating average (`catalog-detail.repository.ts:ratingOf`), and shopper submission (`reviews-write.*`). | Any moderation repository, service, endpoint or transition code. |
| Review cache | Public `s-maxage=60, stale-while-revalidate=300` on detail and reviews endpoints, and Nitro `swr` 60 s on `/perfume/**`. | Any cache purge or invalidation mechanism. |
| Wallet DB | `wallet_accounts` (two counters, three CHECKs), immutable `wallet_ledger_entries` (trigger plus `adjustment` CHECKs), `wallet_holds`. | Nothing in the schema blocks adjustments. |
| Wallet code | Shopper reads (`wallet.repository.ts`, `wallet.service.ts`), top-up settlement writer (`lockOrCreateWallet`, `insertTopupCredit`, `setPostedBalance`). | A generic ledger writer: the only insert into `wallet_ledger_entries` is hardcoded to `type: "topup_credit"`. No hold writer exists at all. No admin wallet list, user search or adjustment code. |
| Users | `users` columns `given_name`, `family_name`, `phone_e164`, `status`, `is_default_admin`. Normalizers `normalizeIranianMobile`, `normalizeDigits`, `normalizeSearchText`. | Any user list/search repository function or admin users endpoint. No `search_text` column or name index on `users`. |
| Permissions | All four keys are seeded and granted to `super` on every seed run. | — |
| Tests | `tests/fixtures/review-factory.ts`, `tests/fixtures/wallet-factory.ts` (users, accounts, ledger `post`, `hold`, intents, attempts, reconciliation cases), `tests/integration/support/catalog-fixtures.ts`, `tests/e2e/support/admin-session.ts`. | A `tests/factories` directory (does not exist; factories live in `tests/fixtures`). |
| Pages and nav | Placeholder pages and nav entries for both pages. | Real pages. |
| Figma | — | No admin frames of any kind (checked all four pages). |

## 1. Server-driven data table, pagination and URL-query state

### 1.1 Components (`app/components/ui/data-table/`)

- `DataTable.vue:15-19`: the comment records a deliberate patch to the base primitive (ADR-0012). When `rowCount` is passed, the table runs in TanStack manual-pagination mode, `data` is the current page, `v-model:page` is 1-based, and the Previous/Next footer shows. Without `rowCount` nothing changes.
- Props (`:20-28`): `columns`, `data`, `clickableRows?`, `rowCount?`, `pageSize` (default 20), and `rowClass?(row)` (e.g. to dim rows). It emits `rowClick` (`:33-35`), has an `#empty` slot (`:83`), and shows the footer only when server-driven with `total > 0` (`:84-93`).
- `DataTablePagination.vue:6-8`: Previous/Next only, with no page numbers and no page-size selector. The summary uses `admin.table.showing` with locale digits (`:11-13`), there is `aria-label` `admin.table.pagination` (`:17`), and the chevrons carry `rtl:rotate-180` (`:21,24`). The keys exist in `i18n/locales/{en,fa}.json:387`.
- `DataTableEmpty.vue` takes a title, description, an `#icon` slot and a default slot for an action.
- `features.ts` registers `rowPaginationFeature` plus client-side filter and sort models. Only pagination is driven by the server.

### 1.2 How Products and taxonomy pages use it

- **Brands (inline URL state):** `app/pages/admin/brands.vue:79-94` treats `route.query.q`/`page` as the single source of state and writes them with `router.replace` (omitting `page=1` and an empty `q`). Search uses `useDebounceFn` at 300 ms and resets to page 1 (`:96-104`). Its composable is `useAdminBrandsList(computed({page,q}))` (`:106-108`). "No records at all" (shown as one `AdminEmptyState` card) is a different state from "no search match" (`DataTableEmpty` with Clear search) (`:110-113, 256-295`). A page past the end jumps to the last page (`:114-121`). The `DataTable` call is at `:274-281` (`:row-count`, `:page-size="ADMIN_PAGE_SIZE"`, `@update:page`). The page also has loading skeletons (`:248-255`), an error block with Retry (`:234-247`), and dims while placeholder data shows (`:272`).
- **Products (parse/build module):** `shared/utils/product-list-url.ts:4-51` defines `ProductListState`, `parseProductListUrl` (drops unknown or invalid values) and `buildProductListUrlQuery` (writes only values that are not defaults). The page uses them at `app/pages/admin/products/index.vue:48-57` (any filter change resets to page 1) and `:66` (past-the-end page).
- **Taxonomy:** `app/components/admin/AdminTaxonomyListPage.vue` (321 lines) is a shared list page, used as `<AdminTaxonomyListPage kind="scent-note" />` (`app/pages/admin/scent-notes.vue:6`).
- **Vue Query composable shape:** `app/composables/admin/useAdminProducts.ts:10-19` keys the query by the serialized URL query, uses `$fetch` only as the transport, sets `placeholderData: keepPreviousData` and `enabled: import.meta.client` (an SSR run has no cookie, so its 401 would wrongly open the session-ended dialog) and `retry: false`.

### 1.3 Shared list-query Zod helpers

- `shared/schemas/admin-list.ts:4` sets `ADMIN_PAGE_SIZE = 20`. `:7-15` defines `adminListQuerySchema`: `page` (coerced int ≥ 1, default 1) and `q` (trimmed, max 200, empty becomes `undefined`). `:18` defines `pageOffset(page)`.
- Extension example: `shared/schemas/admin-products.ts:75-81` (`productListQuerySchema = adminListQuerySchema.extend({...enums})`). The response shape is `{ items, total, page, pageSize }` (`:103-108`).
- `server/utils/parse-query.ts:5-17` runs `parseQuery(event, schema)`, which returns 400 `validation_failed` with `fieldErrors`. Its body counterpart is `server/utils/parse-body.ts:5`.
- Server search pattern: `normalizeSearchText(q)` then `containsPattern(normalized)` (`server/repositories/search.repository.ts:16` escapes `\ % _`) then `LIKE` on a stored `search_text` column (`server/services/admin-products.service.ts:33-37`, `server/repositories/admin-products.repository.ts:43`). Count and rows run in parallel with `count(*)::int` (`admin-products.repository.ts:55-80`).

## 2. `auditedTransaction` and the audit-event shape

- `server/services/admin-audit.service.ts:4-11`: `AuditEntry { action, entityType, entityId?, changeSummary?, reason? }`. `:13-17`: `AuditContext { actorUserId, correlationId? }`.
- `:25-46`: `auditedTransaction(db, context, work)` opens `db.transaction`. `work(tx)` returns `{ result, audit }`, and a `null` audit means "changed nothing, nothing to audit". The function inserts the event with `outcome: "success"` in the same transaction and returns `result`. It never writes `denied` or `failed` (a search for `"denied"` finds only the type in `admin-audit.repository.ts:9`).
- `server/repositories/admin-audit.repository.ts:17-28`: `insertAuditEvent` is the only writer. The comment at `:10` says `changeSummary` must be safe and redacted. The table is append-only by trigger (`server/database/migrations/0002_immutability-and-singletons.sql:13-19`).
- Table `admin_audit_events` (`server/database/schema/audit.ts:10-30`) has `actor_user_id`, `action` (non-blank CHECK), `entity_type`, `entity_id` (text), `outcome`, `change_summary` (jsonb), `reason`, `correlation_id`, `created_at`. Indexes: time, `(entity_type, entity_id, created_at)`, and `(actor_user_id, created_at)`.
- `server/utils/admin-handlers.ts:9-12`: `auditContext(event, actor)` takes the request id as `correlationId`. `:15-19`: `uuidParam` (a non-uuid becomes 404 `not_found`).
- How mutations call it: `admin-brands.service.ts:57,77,108`, `admin-taxonomy.service.ts:76,96,125`, `admin-bottle-sizes.service.ts:50,75,89,106,142`, `admin-products.service.ts:303,331,411,455`. The state-transition pattern is `admin-products.service.ts:401-421`: lock the row (`lockedForTransition`, which takes `findPerfumeLocked ... FOR UPDATE` at `admin-product-document.repository.ts:73-75`), check an optimistic `expectedUpdatedAt` (409 `stale_version`), reject a disallowed `from` state with 409 `invalid_transition`, write, and return `{ action: "product.publish", entityType: "perfume", entityId, changeSummary: { status: { from, to } } }`. A no-op returns `audit: null` (`:454-462`). Action keys are dotted, as in `brand.create` and `product.availability`.
- Spec requirements to note: `.specs/audit-log/spec.md:17` lists wallet adjustments. `:31-33` says an adjustment audit must record the reason, signed amount, actor, target wallet/user, timestamp, outcome and the ledger reference, and that the event "does not replace the immutable wallet ledger entry". `:37` says denied mutations SHOULD be recorded. The reviews spec says hiding is "audited" (`.specs/reviews/spec.md:132`).

## 3. Guards and admin handler structure

- `server/services/authorization.ts:6-10` defines `AdminActor { userId, permissions, has(key) }`. `:26-34`: `authorizePermission` throws 401 `unauthenticated` without a session, and 403 `forbidden` for a non-admin or a missing key. `:37-45`: `authorizeAnyPermission(session, keys)` passes when the admin holds any one of the keys.
- Handlers call the wrappers in `server/utils/require-auth.ts:13-20` (`requirePermission`) and `:23-29` (`requireAnyPermission`), which resolve the session from the DB. The resolver is injectable for tests.
- Handler shape, from `server/api/v1/admin/brands/[id].patch.ts:7-12`: `const actor = await requirePermission(event, key)`, then `uuidParam`, then `parseBody(schema)`, then `service(deps, auditContext(event, actor), id, input)`. List shape (`products/index.get.ts:7-10`): `requirePermission`, then `listX(deps, parseQuery(event, schema))`. State actions are separate `POST` routes (`products/[id]/archive.post.ts`, `availability.post.ts`, `publish.post.ts`, `restore.post.ts`). `requireAnyPermission` is used for shared lookups (`admin/options/*.get.ts`, `admin/media/[id]/file.get.ts:8`).
- `tests/unit/architecture/admin-guard.test.ts:17-27` walks `server/api/v1/admin` and fails on any handler that lacks `require(Any)?Permission(`.
- Current admin API directories: `bottle-sizes`, `brands`, `media`, `occasions`, `options`, `prerequisites.get.ts`, `products`, `scent-notes`. There is nothing for users, reviews, wallets or audit.

## 4. `reviews` schema and migration

- `server/database/schema/engagement.ts:41-79`: `id`, `user_id` (FK restrict), `perfume_id` (FK restrict), `ranking` smallint, `body`, `status` (`review_status`, default `pending`), `moderation_reason`, `moderated_by` (FK users, restrict), `verified_at`, `moderated_at`, `created_at`, `updated_at`.
- Enum: `REVIEW_STATUSES = ["pending", "verified", "rejected", "hidden"]` (`shared/constants/database-enums.ts:23`, `server/database/schema/enums.ts:16`).
- Indexes: `reviews_one_active_per_user_perfume_unique` on `(user_id, perfume_id) WHERE status IN ('pending','verified')` (`:62-64`); `reviews_public_list_idx` on `(perfume_id, verified_at DESC, created_at DESC, id) WHERE status = 'verified'` (`:65-67`); `reviews_moderation_queue_idx` on `(created_at) WHERE status = 'pending'` (`:68-70`).
- CHECKs: `reviews_ranking_range` 1–5 (`:71`); `reviews_body_length` non-blank, ≤ 1000 chars (`:72`); `reviews_reason_required`, where `rejected`/`hidden` need a non-blank `moderation_reason` (`:73-76`); `reviews_verified_has_timestamp` (`:77`). No CHECK ties `moderated_by` or `moderated_at` to any status.
- **Migration match:** `server/database/migrations/0001_initial-schema.sql:26` (enum), `:287-304` (table and CHECKs), `:792-794` (FKs), and `:882-884` (the three indexes) match the schema. The latest snapshot `migrations/meta/0010_snapshot.json` lists the same 12 columns, 3 indexes with the same `WHERE`s, and 4 CHECKs. Migrations `0002`–`0010` do not touch `reviews`. `drizzle-kit check` could not be run because `node_modules` is not installed in this checkout; the comparison was done by reading the SQL and the snapshot JSON.
- The schema stores one set of moderation fields per row. A later hide of a verified review would overwrite `moderation_reason`, `moderated_by` and `moderated_at`. Separately from that, `.specs/reviews/spec.md:69` requires that hiding "preserves the review and moderation history for audit/history". No review-history table exists.
- Existing schema tests: `tests/integration/database/schema.test.ts:291-316` (the one-active rule, plus ranking, body and reason CHECKs).

## 5. Review repositories, services, Buyer badge and caching

- `server/repositories/catalog-reviews.repository.ts:24-64`, `listVerifiedReviews`: keyset over `(verified_at DESC, created_at DESC, id ASC)`, `status = 'verified'` only, joined to `users` for names.
- **Buyer query** (`:25-31`): `EXISTS (orders JOIN order_items WHERE orders.user_id = reviews.user_id AND order_items.perfume_id = reviews.perfume_id AND orders.paid_at IS NOT NULL AND orders.state <> 'refunded')`. It is computed at read time and never stored (`engagement.ts:39-40`).
- `server/services/catalog-reviews.service.ts:97-112` gives 10 per page (`REVIEWS_PAGE_SIZE`), returns `authorInitial` only (`:84-90`), and answers 400 `invalid_cursor`.
- Rating: `server/repositories/catalog-detail.repository.ts:105-113` (`ratingOf`) computes `avg(ranking)::float8` and `count` over `status = 'verified'`. It is used by `catalog-detail.service.ts:33`. No other place computes a rating (searched `avg(` and `rating` in `server/`).
- Shopper write: `server/repositories/reviews-write.repository.ts:6-13` (`activeStatus`), `:16-23` (rolling-hour count), `:26-29` (`insertPending`, using `onConflictDoNothing` on the partial unique index). `server/services/reviews-write.service.ts:57-70` returns 404 `perfume_not_found`, 409 `review_exists`, or 429 `rate_limited` with `retryAfter`.
- No moderation code: nothing updates `reviews.status` outside tests (a search for `update(reviews` and `reviews.status` writes finds none).
- **Cache headers:** `shared/utils/route-rules.ts:12` (`PUBLIC_API_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300"`) and `:64` (pattern rules `/api/v1/catalog/perfumes/*` and `/*/reviews`), applied by `server/utils/http-policy.ts:28-39`. The handler comment is at `server/api/v1/catalog/perfumes/[slug]/reviews.get.ts:5-7`. The `/perfume/**` page is a shared-cached SEO page (`route-rules.ts:34`, Nitro `swr` with `SEO_SWR_SECONDS = 60`, `:15`). The shop-page spec says the dedicated page refetches on mount (`.specs/shop-page/spec.md:198`).
- **Purge mechanism: absent.** Searches for `purge`, `invalidat`, `useStorage`, `removeItem` and cache `clear/delete` in `server/` found only OTP, notification-outbox payload purging and session invalidation. A moderation change therefore shows publicly once the CDN `s-maxage` (60 s, plus up to 300 s stale-while-revalidate) and the 60 s page `swr` expire.

## 6. Wallet schema, service and ledger writers

### 6.1 Schema (`server/database/schema/wallet.ts`)

- `wallet_accounts` (`:13-31`): `user_id` unique (`:26`), `posted_balance_toman`, `held_total_toman`. CHECKs: posted ≥ 0, held ≥ 0, and `posted >= held` (`wallet_accounts_available_nonnegative`, `:29`), so the database itself rejects any counter update that would push available-to-spend below zero or into held funds.
- `wallet_ledger_entries` (`:35-81`): `type`, signed `amount_toman`, `balance_after_toman`, `order_id`, `payment_intent_id`, `actor_user_id`, `reason`, `idempotency_key` NOT NULL with a unique index (`:49,55`). `wallet_ledger_entries_history_idx (wallet_account_id, created_at DESC)` (`:65`). There are partial unique indexes for one `order_debit`, one `refund_credit` per order and one top-up credit per intent (`:56-64`). CHECKs: amount ≠ 0, `balance_after >= 0` (`:66-67`). `sign_matches_type` allows either sign for `adjustment` (`:68-73`). `links_match_type` requires `adjustment` to have `actor_user_id IS NOT NULL` and a non-blank `reason` (`:74-79`).
- Types: `WALLET_LEDGER_ENTRY_TYPES = topup_credit, late_topup_credit, order_debit, refund_credit, adjustment` (`database-enums.ts:74-80`).
- Immutability: `wallet_ledger_entries_append_only` (BEFORE UPDATE OR DELETE) and `_no_truncate` triggers (`migrations/0002_immutability-and-singletons.sql:21-27`, using `forbid_row_mutation()` at `:5`).
- `wallet_holds` (`:85-111`): one per order (unique), status `active|consumed|released` (`database-enums.ts:81`), amount > 0, `resolved_at` set exactly when not active. Partial index on active holds per account.
- Snapshot `0010` matches all three tables (same columns, indexes and CHECKs).

### 6.2 Reads (`server/repositories/wallet.repository.ts`, `server/services/wallet.service.ts`)

- `findCounters(db, userId)` (`repo :23-30`) returns `null` when no row exists. A read never creates a row.
- `pendingTopups(db, userId, now)` (`:49-91`) returns `wallet_topup` intents that are open and before their deadline, or that have an open case with reason in `UNDER_REVIEW_REASONS = unknown, amount_mismatch, late_success` (`:20`). Cases with `no_callback`, `superseded_success` or `duplicate_success` are excluded by design (`:14-19`). It also returns `redirectCount` and a `verifying` flag, with a limit of 50.
- `ledgerPage(db, userId, cursor, limit)` (`:111-135`) is keyset `(created_at, id)` DESC. It deliberately does **not** read `actor_user_id`, `idempotency_key` or `balance_after_toman` (`:108-110`). `reason` is exposed only for `adjustment` (`:121`).
- `getWallet` (`service :22-44`) calls `expireDueIntents({ db, now }, { userId })` first (`:24`). That function **writes** (it expires due intents and opens cases). `listWalletTransactions` (`:51-74`) returns 20 per batch with an opaque cursor (`server/utils/wallet-cursor.ts`).
- All of these take a `userId` argument and do no session check themselves, so the ownership check sits in the handlers (`server/services/wallet.handlers.ts`).

### 6.3 Writers (`server/repositories/payment-callbacks.repository.ts`, `server/services/topup-callback.service.ts`)

- `lockOrCreateWallet(db, userId)` (`repo :151-160`) runs `INSERT wallet_accounts (user_id) ON CONFLICT (user_id) DO NOTHING`, then `SELECT id, posted_balance_toman ... FOR UPDATE`. This is the lazy wallet-row creation and the row lock. It is generic, with nothing top-up specific.
- `insertTopupCredit(db, {walletAccountId, paymentIntentId, amountToman, balanceAfterToman})` (`:163-173`) hardcodes `type: "topup_credit"` and `idempotencyKey: "topup:<intentId>"`, uses `ON CONFLICT DO NOTHING`, and returns `false` on a duplicate.
- `setPostedBalance(db, walletAccountId, posted)` (`:175-177`) is a generic counter write.
- Settlement use (`topup-callback.service.ts:131-136`): `wallet = lockOrCreateWallet` → `balanceAfter = wallet.postedBalanceToman + amount` → if `insertTopupCredit` succeeded, `setPostedBalance(balanceAfter)`. All of this runs inside a transaction that already holds the intent's lock (`lockIntent`, repo `:65-68`).
- **Reuse for an `adjustment`:** `lockOrCreateWallet` and `setPostedBalance` are type-agnostic. No function inserts a ledger entry of any type other than `topup_credit`. The search found exactly one `insert(walletLedgerEntries)` in `server/`, at `payment-callbacks.repository.ts:168`. `lockOrCreateWallet` returns only `id` and `postedBalanceToman`, not `heldTotalToman`. No idempotency-key convention for adjustments exists.
- Holds: **no hold writer exists.** `walletHolds` is not referenced outside the schema in `server/`, because orders and checkout are not built. `held_total_toman` is only read. Rows with holds exist only through the test factory.
- Spec facts: `.specs/wallet/spec.md:82` says the wallet row MUST be created inside the first credit or hold transaction (insert-or-ignore), with no signup coupling. `:126-142` says an adjustment is permission-gated, has a mandatory reason, records admin, timestamp, signed amount, reason and resulting balance, writes a ledger entry and an audit event, and MUST NOT make available-to-spend negative or encroach on active holds. The shopper history shows an adjustment's reason but never the admin's identity (`:26`).

## 7. Payment intents and reconciliation cases (read-only view)

- `payment_intents` (`server/database/schema/payments.ts:26-60`): `kind` (`order|wallet_topup`), `user_id`, `order_id`, `amount_toman`, `locale`, `status` (`open|settled|expired|cancelled`), `deadline_at`, `redirect_count` (0–3), plus index `payment_intents_user_idx (user_id, created_at DESC)` (`:52`).
- `payment_attempts` (`:66-113`): `is_current`, `status` (10 values), `verification_started_at`, `safe_response_code`, `authority`, `provider_reference`.
- `payment_reconciliation_cases` (`server/database/schema/refunds.ts:101-...`): `reason` (`unknown, late_success, superseded_success, duplicate_success, amount_mismatch, no_callback`), `status` (`open|resolved`), `resolution`, `resolved_by/at`, `wallet_ledger_entry_id` (unique, and the composite FK requires the same intent and amount as the ledger credit, `:143-152`), plus indexes on open cases by `opened_at` and on `payment_intent_id` (`:127-132`).
- Reads that exist: `wallet.repository.ts:pendingTopups` (per user, as above). `topups.repository.ts:189` `readOwnedTopup(db, userId, id)` returns one top-up's state, scoped to its owner. `payment-expiry.repository.ts:22,77` are expiry internals that lock rows. Nothing lists a user's cases of every reason or their resolved cases, and there is no admin reconciliation reader (`/admin/payment-reconciliation` is a placeholder).

## 8. Users: search fields and normalizers

- `users` (`server/database/schema/identity.ts:18-42`): `phone_e164` (unique, CHECK `^\+989[0-9]{9}$`), `phone_verified_at`, `given_name`, `family_name` (both nullable), `status` (`active|disabled`, `database-enums.ts:11`), `is_default_admin` (single-row partial unique, never disabled). Admin status comes from rows in `user_roles` (there is no `is_admin` column, `:17`).
- Indexes on `users`: only the phone unique index and the default-admin index. There is **no `search_text` column and no index on names**, unlike `perfumes`/`brands`, which store `normalizeSearchText` output.
- `server/repositories/users.repository.ts` has lookups by phone or id, `insertVerified`, `setStatus`, `changePhone`, `findAccountById`, `updateNames` (`:5-80`). It has **no list, search or paging function**.
- Normalizers: `shared/utils/phone.ts:38-43` (`normalizeDigits`, Persian and Arabic-Indic to ASCII) and `:54-59` (`normalizeIranianMobile`, accepting `09…`, `9…`, `98…`, `+98…`, `0098…` in any digit script and returning `+989XXXXXXXXX` or `null`). `shared/utils/search-normalize.ts:22-33` (`normalizeSearchText`: Yeh/Kaf unification, Arabic marks/ZWNJ removed, digits to ASCII, Latin diacritics stripped, lowercase, whitespace collapsed). `server/database/seeds/index.ts:25-33` has a separate `canonicalizeIranMobile`. It handles Persian digits only and strips fewer separators than `normalizeIranianMobile`.

## 9. Permissions and the super role

- `shared/constants/permissions.ts:36-38` holds `view-wallets`, `view-wallet-transactions`, `adjust-wallets`. `:43` holds `moderate-reviews`. That makes 37 keys in all (`:4-50`), and `SUPER_ROLE_NAME = "super"` (`:53`).
- `server/database/seeds/index.ts:35-53` runs `reconcilePermissionCatalog` on every seed run. It inserts any missing permission keys, ensures the `super` role (`is_super = true`), and grants every key to it, all with `ON CONFLICT DO NOTHING`. It never removes anything.
- The spec lists the same keys (`.specs/admin-accounts/spec.md:111-112`) and requires audit of wallet adjustments (`:148,150`).

## 10. Test factories and fixtures

- `tests/factories/` **does not exist**. Factories are in `tests/fixtures/`.
- `tests/fixtures/review-factory.ts:34-83`: `createReviewFactory(q)` provides `user(author)`, `review({perfumeId, status, ranking, body, userId, author, verifiedAt, createdAt})` and `order({userId, perfumeId, bottleSizeId, state, paidAt})` for Buyer cases. For `rejected`/`hidden` it sets `moderation_reason = 'test reason'` but leaves `moderated_by`/`moderated_at` NULL (`:53-56`).
- `tests/fixtures/wallet-factory.ts:125-257`: `createWalletFactory(q)` provides `user`, `account({userId, postedBalanceToman, heldTotalToman})`, `accountOf(userId)`, `order(userId)`, `intent({...})`, `attempt({...})`, `reconciliationCase({intentId, attemptId?, reason, amountToman, kind})`, `post({accountId, type, amountToman, createdAt, orderId?, paymentIntentId?, actorUserId?, reason?})`, which computes `balance_after` and moves the counter (it creates an actor user and reason "Goodwill adjustment" for `adjustment`, `:225-228`), and `hold({accountId, amountToman, status})`, which moves the held counter for `active`.
- `tests/integration/support/catalog-fixtures.ts:15,34` provides `dbSuite` (skipped without a DB URL) and `useCatalogFixtures()` (`fx.q`, `fx.db`, `fx.user()`, `fx.perfume()`, `fx.brand()`, ...). Admin service tests call services directly with `ctx = { actorUserId, correlationId }` and assert `admin_audit_events` rows (`tests/integration/admin-brands.test.ts:16-43`).
- `tests/e2e/support/admin-session.ts:21-50+`: `createAdminAccount(phone, { permissions? })` creates an enabled user with a throwaway role holding exactly those permissions, or `super`, and signs in through the real OTP flow (mock SMS).
- Existing related suites: `tests/integration/{catalog-reviews,reviews-write,wallet-read,topups,topup-callback,payment-expiry}.test.ts`, `tests/integration/database/schema.test.ts`.

## 11. Placeholder pages and navigation

- `app/pages/admin/reviews.vue:1-8` has `definePageMeta({ permission: "moderate-reviews" })` and renders `<AdminPlaceholderPage nav-key="reviews" />`. `app/pages/admin/wallets.vue:1-8` has `definePageMeta({ permission: "view-wallets" })` and renders `nav-key="wallets"`.
- `app/components/admin/AdminPlaceholderPage.vue` is title-only (`AdminPageHeader` with the nav icon). The feature replaces the page file.
- `shared/constants/admin-nav.ts:50` defines `item("wallets", "sales", 3, "view-wallets")`. `:52` defines `item("reviews", "merchandising", 1, "moderate-reviews")`. Labels are `admin.nav.items.wallets` / `.reviews` (`i18n/locales/en.json:370,372`, `fa.json:370,372`). Routes are `admin-wallets` / `admin-reviews` at `/admin/wallets` and `/admin/reviews`. Each nav item carries one permission, and `AdminNavItem` has no badge or count field (`:6-17`).
- `/admin/audit-log` (`app/pages/admin/audit-log.vue`), `/admin/users` and `/admin/payment-reconciliation` are placeholders too.

## 12. Figma (`CC2UAvtrSVZeDoH9pWni5m`)

Read through the Figma MCP (`create_session`, then `get_metadata` on every page). The file has four pages:

- **Design V1.0** (`0:1`): annotated state-map sections 00–09 (Landing, Catalog, Perfume, Cart, Sign in, Checkout, Payment, Profile, Order). They are all storefront.
- **Benchmark and Design Style References** (`1:2`): storefront reference images.
- **Landing** (`8:2`): 92 top-level frames, all storefront (Landing, Catalog menu, Cart, Sign in, Shop, Perfume, Checkout, Profile including Wallet/Add balance/Orders, Review dialog/drawer, Filters, About, Toast, empty states). All 470,670 characters of metadata were scanned. Names matching `admin|review|wallet|moderat|dashboard|ledger` (and Persian equivalents) are all storefront: `Profile / Wallet`, `Wallet transaction`, `Review form`, `Shop / Reviews empty`, and similar.
- **Components** (`33:12`): storefront components, among them `Review` (Rank 1–5), `Reviews` (Viewer=Guest/Signed in/Waiting), `Buyer mark`, `Wallet transaction` (Increase/Decrease), and `Empty state` Kind=Reviews/Wallet.

**There are no admin frames for Reviews, Wallets, or any other admin page**, as the ticket expected.

## 13. What changed since `docs/research/admin-foundations.md` (cut from `1e1d743`)

The earlier note describes a repo without admin features. Where the two disagree, the current repo is the authority:

| Earlier note said | Repo now (`e4bf292`) |
|---|---|
| `DataTable` has no pagination feature; `DataTablePagination` renders numbered pages; its i18n keys are missing (§1.1, §7.1, §7.2, §7.8) | Server-driven via `rowCount`, Previous/Next only, `admin.table.*` keys exist (§1.1 above). |
| `server/api/v1/admin/**` does not exist; the guard test passes vacuously (§3.1) | 34 admin handlers exist; the test accepts `require(Any)?Permission(` (§3). |
| Only `requirePermission` exists | `requireAnyPermission` / `authorizeAnyPermission` were added. |
| No audit writer, repository or service (§3.3) | `insertAuditEvent` + `auditedTransaction`, used by every catalog mutation (§2). There is still no reader. |
| No service opens a transaction | Admin services and the top-up callback use `db.transaction` / `auditedTransaction`. |
| No query parser, no shared pagination schema (§3.4) | `parseQuery`, `adminListQuerySchema`, `ADMIN_PAGE_SIZE`, `pageOffset` (§1.3). |
| No search normalizer (§5) | `shared/utils/search-normalize.ts` exists and fills `search_text` (§8). |
| Migrations `0000`–`0002` | Migrations `0000`–`0010`. None changes `reviews` or the wallet tables. |
| Permission count 37 | Still 37, with the same four keys relevant here. |

## 14. Spec/code observations

These are differences between a written source and the code, reported without saying which is right:

1. `server/database/schema/wallet.ts:9` says the wallet row is "created in the same transaction as the user". The code never does this (`insertVerified`, `users.repository.ts:24-30`, creates no wallet row), and `.specs/wallet/spec.md:82` requires lazy creation in the first credit or hold. The comment is out of date; the code and spec agree.
2. The only ledger writer is top-up specific (`insertTopupCredit`). There is no generic ledger insert and no hold writer (§6.3).
3. `.specs/reviews/spec.md:69` requires preserved moderation history when a verified review is hidden. The `reviews` row has one set of moderation fields, and no history table exists. `admin_audit_events` is the only place earlier moderation values could survive (§4).
4. Moderation changes reach the public site only after the shared cache ages out (up to 60 s fresh, plus 300 s stale-while-revalidate on the API, and 60 s `swr` on `/perfume/**`). No purge exists (§5).
5. `getWallet` writes (it expires due intents) before reading (§6.2). The shopper read paths also hide `balance_after_toman` and `actor_user_id`, so an admin view needs its own projection.
6. `users` has no stored normalized search text and no name index, so a name search would be a scan or need a schema change. Phone search can use `normalizeIranianMobile` with the unique `phone_e164` index for exact matches (§8).
7. The review factory creates `rejected`/`hidden` rows without `moderated_by`/`moderated_at`, and no CHECK requires them (§4, §10).
8. The Buyer badge uses `orders.state <> 'refunded'`, where the spec says "not fully refunded". V1 has full refunds only (`AGENTS.md`), so the two read the same today (§5).
