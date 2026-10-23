# Admin Reviews and Wallets: build plan and test plan

Status: planning artifact for the wayfinder map "admin Reviews moderation and Wallets pages" (GitHub #169, final ticket). Implementation is a separate step. Specs: `.specs/admin-reviews/spec.md`, `.specs/admin-wallets/spec.md`, and the amended `.specs/reviews/spec.md`, `.specs/wallet/spec.md`, `.specs/admin-shell/spec.md` (nav counts), `.specs/audit-log/spec.md`, `docs/architecture/data-model.md`; decisions in the "Admin Reviews and Wallets" sections of `.specs/decision-log.md`; code facts in `docs/research/admin-reviews-wallets-readiness.md` on branch `research/admin-reviews-wallets-readiness`.

## Constitution check

- **Minimal first:** two pages plus one detail page, one dialog, three moderation transitions with final terminal states, no moderation-history table (the audit log is the history), no cache purge, one index-only migration. The existing ledger constraints (immutability trigger, `adjustment` CHECKs, unique idempotency key, `posted >= held`) carry the money invariants.
- **Security (Principle VII):** every handler calls `requirePermission`/`requireAnyPermission` first; Zod at every boundary; mutations under the global Origin/CSRF guard; row locks for moderation and adjustments; idempotent adjustments; self-moderation and self-adjustment blocked; reasons and phones stay in `private, no-store` admin responses; audit in the same transaction.
- **Accessible, surface-aware UI (Principle VI):** stock shadcn primitives on admin tokens only (Tabs, Table, Sheet, Dialog, Badge, Select, `SidebarMenuBadge`, `AdminPriceInput`); RTL and LTR; light and dark; no storefront tokens.
- **Layering (ADR-0005):** handlers validate and authorize, services decide, repositories own SQL; Vue Query feature composables; list state in the URL, not Pinia.
- **Money:** integer Toman; holds never consumed by an adjustment; counters updated atomically and verifiable against the ledger; no stock tracking.

## Assumptions and dependencies

- **One reviewed migration** (`just db-generate admin-reviews-wallets`, SQL inspected, tests, committed): `reviews_verified_admin_idx`, `reviews_moderated_admin_idx`, `wallet_accounts_updated_idx`. No column, enum or CHECK change.
- No new package: shadcn `sheet`, `tabs`, `sidebar` (with `SidebarMenuBadge`), `dialog` and `AdminPriceInput` already exist.
- Admin foundations exist from the catalog slice: server-driven `ui/data-table`, `adminListQuerySchema`/`ADMIN_PAGE_SIZE`, `auditedTransaction`, `requirePermission`/`requireAnyPermission`, `DomainError`, the admin e2e sign-in helper.
- Missing today and built here: all review moderation code; a generic ledger writer (only `insertTopupCredit` exists); any user search; any nav badge.
- The Orders page, checkout holds and the Payment reconciliation page do not exist: order numbers are plain text, holds are tested with factory rows, case links point at the placeholder page. The future hold writer must take the wallet row lock (recorded in the wallet spec).
- Owner-unapproved: Persian copy for `admin.reviews.*` and `admin.wallets.*`.

## Build tasks (small, ordered; each ends green on typecheck, lint and its tests)

| # | Task | Depends on |
| --- | --- | --- |
| 1 | Foundations: the migration above; `DomainError` codes `own_review`, `own_wallet`, `insufficient_funds`, `idempotency_conflict`; fix `tests/fixtures/review-factory.ts` (moderator fields on moderated rows); fix the stale lazy-row comment in `server/database/schema/wallet.ts` | none |
| 2 | Admin reviews read API: `GET /api/v1/admin/reviews` and `/{id}`, shared Zod schemas, phone-or-perfume search, tab orders, `pendingCount`, shared Buyer-badge expression, `ownReview` | 1 |
| 3 | Moderation API: verify, reject, hide; row lock; transition table; `own_review`; `review.*` audit events | 2 |
| 4 | Nav counts: `countKey` on `AdminNavItem` and the `AdminNavCountKey` union, `GET /api/v1/admin/nav-counts` (`pendingReviews` under `moderate-reviews`), `SidebarMenuBadge` rendering, the shared query and its invalidation helper, admin-shell tests | 1 |
| 5 | Reviews page: tabs with the pending count, table and columns, search and Ranking filter, URL state, Sheet with deep link and focus return, empty, no-results and error states | 2 |
| 6 | Moderation UI: actions in the row menu and the Sheet footer, Reject/Hide reason dialog, toasts, "already moderated" handling, invalidation of list, count and badge | 3, 4, 5 |
| 7 | Admin wallets list API: `GET /api/v1/admin/wallets` with the phone exception, name search, Show filter, totals, pending count; read-only (no wallet row, no expiry) | 1 |
| 8 | Wallets list page: totals strip, table, search and filter, URL state, states | 7 |
| 9 | Wallet detail read APIs: `GET /api/v1/admin/wallets/{userId}` (holds, pending top-ups, all open cases) and `/transactions` (offset history with balance after and actor) | 7 |
| 10 | Wallet detail page: header and stat cards, holds, pending payments with the conditional reconciliation link, history with the permission note, breadcrumb back to the list state, no-wallet user | 8, 9 |
| 11 | Ledger writer and adjustment API: move `lockOrCreateWallet` into a wallet ledger repository (also returning `heldTotalToman`) and switch top-up settlement to it; generic `insertLedgerEntry`; `POST /adjustments` with limits, `insufficient_funds`, `own_wallet`, `adjustment:<requestId>` replay and conflict, `wallet.adjust` audit | 1 |
| 12 | Adjustment dialog: direction, `AdminPriceInput`, reason with helper line, confirm step with before and after balances, per-open `requestId`, error handling, refresh of the detail page | 10, 11 |
| 13 | Verification pass: the e2e and axe matrix, guard matrix, cross-browser subset, acceptance walkthrough, results recorded in this file | all |

Task 1 is first. Then 2, 4, 7 and 11 can run in parallel. Tasks that share files do not run at the same time: 2 and 3 share the reviews service and repository; 5 and 6 share the Reviews page; 7 and 9 share the wallets repository; 8, 10 and 12 share the Wallets pages; 11 touches top-up settlement, so it must not overlap other payment work.

## Test plan

Layers as for earlier efforts: unit, component, real-PostgreSQL integration (skipped when `TEST_DATABASE_ADMIN_URL` is not set), and Playwright with axe at 1440 and 390 px in `fa` and `en`, light and dark, with a tagged `@cross-browser` subset. Extras specific to this effort:

- **Guard and permission matrix:** for every endpoint, a guest gets 401, a normal user 403, an admin without the key 403, an admin with it 200; `view-wallet-transactions` and `adjust-wallets` each tested alone with `view-wallets`; the pages answer the admin 404 without their page permission; `nav-counts` omits `pendingReviews` without `moderate-reviews` and answers 403 with no count permission; every mutation answers 403 `csrf_rejected` to a foreign `Origin`; all responses `private, no-store`.
- **Moderation lifecycle:** each allowed and disallowed transition; concurrent verify and reject on one review (exactly one wins); `own_review`; draft and archived perfumes; disabled authors; audit event with the reason and without the review text; rollback when the audit write fails; the public list and average change after verify and hide (bypassing the cache in the test); a hidden author can resubmit.
- **Money and concurrency:** credit to a user with no wallet row (row plus one entry); debit within, at and beyond Spendable with a hold present; debit on no row creates nothing; amount and reason bounds; replay with one `requestId` (sequential and concurrent) yields one entry and one audit event; `idempotency_conflict`; an adjustment racing a top-up settlement on the same wallet (both apply, counters equal the ledger sum, `balance_after` chain is consistent); `own_wallet`; disabled user.
- **Reads write nothing:** the admin wallet reads leave `wallet_accounts` and `payment_intents` unchanged, including an open intent past its deadline.
- **Search:** phone in Persian digits, with and without a leading zero; perfume and name matches with Yeh/Kaf variants; a user without a wallet found only by phone.
- **UI:** tab, filter, page and Sheet URL round trips; Sheet deep link, Esc and focus return; reason dialog validation; the "already moderated" message; nav badge count, "99+", zero, collapsed sidebar, failure; wallet detail permission note and reconciliation link variants; adjustment confirm step, Back, insufficient-funds message, success refresh; Persian digits and Jalali dates; axe with zero violations.
- **Acceptance walkthrough (task 13):** on a fresh database seeded with the default admin and a second moderator admin, a shopper submits two reviews; the moderator sees the badge and Pending (2), verifies one (it appears publicly after the cache window), rejects the other with a reason (the shopper can write a new one and is not told); the admin finds the shopper's wallet by phone, credits 50,000 Toman with a reason, sees the history row with their name, deducts 20,000, is refused a deduction beyond Spendable, and the shopper's wallet shows both "Shop adjustment" rows with the reasons and without the admin's name.

## Open items (not blocking the build)

Owner sign-off of Persian copy; the future Dashboard effort (queue highlights for all queues); the Payment reconciliation page the case links point to; the Orders effort (order links, the hold writer under the wallet row lock); the audit-log page rendering `review.*` and `wallet.adjust` events.
