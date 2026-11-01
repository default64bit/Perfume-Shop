# admin-wallets

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Wallets** destination (`/admin/wallets`, `/en/admin/wallets`; nav key and route `wallets`; English label "Wallets", Persian «کیف پول‌ها», as already in `i18n/locales/fa.json`): the searchable list of wallets, the wallet detail page `/admin/wallets/[userId]`, the audited **wallet adjustment**, and the `/api/v1/admin/wallets*` API. The wallet money rules (ledger, holds, top-ups, refunds, the lazy wallet row) are owned by `.specs/wallet/spec.md` and `.specs/payments/spec.md`; this spec only says how the admin surface reads them and how an adjustment is posted. Resolving reconciliation cases, including late top-up credits, belongs to the Payment reconciliation page; wallet refunds belong to the Orders/Refunds effort.

Source decisions: the wayfinder map "admin Reviews moderation and Wallets pages" (GitHub #169) and its tickets: Code and design readiness for admin Reviews and Wallets (#170, findings on branch `research/admin-reviews-wallets-readiness`), Wallets list: contract and page (#173), Wallet detail page (#174), Wallet adjustment (#175). Decision record: `.specs/decision-log.md` ("Admin Reviews and Wallets").

## Purpose

Let support and finance admins find a shopper's wallet quickly, see exactly what it holds and why, and correct it only through an immutable, reasoned, audited ledger entry that can never overwrite history, spend held funds or post twice.

## Terms

- **Wallet** (row): `wallet_accounts`; created lazily by the first credit or hold. A user without one reads as zeros.
- **Balance / On hold / Spendable**: the admin labels for posted balance, held total and available-to-spend (posted minus held), the same labels the shopper sees.
- **Wallet adjustment**: an `adjustment` ledger entry posted by an admin with a reason (see `CONTEXT.md`).
- **Pending payments**: for one user, the top-up intents still `open` with a deadline in the future, plus the open reconciliation cases on any of that user's payment intents.

## Requirements

### Requirement: Wallets list page

`/admin/wallets` MUST render, for an admin holding `view-wallets` (page permission; others get the 404 of the admin gate), an `AdminPageHeader` titled "Wallets", a **totals strip**, a toolbar and a server-driven data table with explicit Previous/Next pagination (20 rows per page, no page-size selector, no sortable column headers).

- **Who appears:** every user with a `wallet_accounts` row, admins and disabled accounts included. **Exception:** an exact phone search also finds a user with no wallet row, listed with zeros and "No wallet activity", so an admin can open them and post a first credit.
- **Columns:** Name ("No name" when empty, plus a "Disabled" badge); Phone (local `0912 000 0000` form, `dir="ltr"`, Persian digits in `fa`); **Balance**, **On hold**, **Spendable** (integer Toman in the active locale's digits); **Pending** (a badge such as "2 pending" when the user's pending-payments count is above zero); **Last activity** (`wallet_accounts.updated_at`, date and time in the active calendar, `Asia/Tehran`; "—" for a user with no wallet row). A row click, or the Name link, opens the wallet detail.
- **Order:** `wallet_accounts.updated_at` descending, then `id` descending.
- **Totals strip:** **Total balance** and **Total on hold**, summed over all wallets, independent of the search and filter. It is part of the page's analytics strip (see "Analytics strip"), which also adds Top-ups and Wallet spent on orders for admins holding `view-wallet-transactions`, and folds into "Insights" on phones.
- **Phones:** any `view-wallets` admin sees full phone numbers.
- **Small screens:** the table scrolls horizontally with Name first.

#### Scenario: Newest activity first

- **GIVEN** wallet A changed yesterday and wallet B changed an hour ago
- **WHEN** the admin opens Wallets
- **THEN** B is listed before A, and the totals strip shows the sum of every wallet's balance and hold

#### Scenario: Find a user who never had a wallet

- **GIVEN** a registered user with no wallet row
- **WHEN** the admin searches their phone number
- **THEN** one row is listed with zeros and "No wallet activity", and opening it shows the detail page

### Requirement: Wallets search, filter and URL state

One search box (debounced 300 ms):

- text that parses as an Iranian mobile number (`normalizeIranianMobile`) is an exact phone match across **all** users;
- any other text is normalized with `normalizeSearchText` and contains-matched against the user's given and family names, among users with a wallet row only. There is no name index in v1; one may be added if it becomes slow.

One **Show** select: All (default), With balance (posted > 0), With held funds (held > 0), With pending payments. A **Clear filters** control appears while a search or filter is active. URL query parameters `q`, `filter` (`balance`, `held`, `pending`), `page`, updated with `replace`; changing the search or filter resets `page` to 1; the client drops invalid values.

#### Scenario: Name search with a Yeh variant

- **GIVEN** a wallet owner named «علی رضایی»
- **WHEN** the admin types «رضائي» (Arabic Yeh)
- **THEN** that wallet is listed

#### Scenario: Wallets with held funds

- **WHEN** the admin chooses Show → With held funds
- **THEN** only wallets with a hold above zero are listed and the URL reads `?filter=held`

### Requirement: Wallets list states

- **First load:** skeleton rows; while paging or filtering the previous rows stay visible, dimmed.
- **No wallets yet** (no search or filter): "No wallets yet", with no illustration or checklist.
- **No results:** "No wallets match" with a Clear filters button.
- **Error:** an inline alert with Retry; a 401 uses the shell's session-ended dialog.

### Requirement: Wallet detail page

`/admin/wallets/[userId]` (and `/en/...`) MUST render, for an admin holding `view-wallets`, a page keyed by **user id**, so it works for a user with no wallet row. The breadcrumb is `Sales › Wallets › <name>`, and the Wallets crumb returns to the list with its `q`, `filter` and `page`. An id that is not a user gets the admin 404.

- **Header:** the user's name ("No name" when empty), phone in local LTR form, a "Disabled" badge; three stat cards **Balance**, **On hold**, **Spendable**; and an **Adjust balance** button shown only with `adjust-wallets` and not on the admin's own wallet.
- **Holds:** the active holds with amount, order number (a link to `/admin/orders/{orderId}` for an admin with `view-orders`, plain text otherwise) and when the hold was placed; "No funds on hold" when there are none.
- **Pending payments (read-only):** waiting top-ups (amount, deadline, redirects used "n of 3") and **all** open reconciliation cases on the user's payment intents, top-up or order (reason label, expected amount, opened time, the order number when there is one). An admin with `view-payment-reconciliation` gets an "Open in Payment reconciliation" link per case; others see the rows without it. No action is offered here. The section is absent when there is nothing pending. (This deliberately shows more than the shopper's own page, which lists only `unknown`, `amount_mismatch` and `late_success` cases.)
- **History:** requires `view-wallet-transactions` in addition. Without it, the section shows the muted note "You don't have permission to see transactions" (`AdminForbiddenAlert` pattern) and balances, holds and pending payments stay visible. With it, a table of posted ledger entries (holds are never rows), newest first (`created_at` descending, then `id` descending), 20 per page with Previous/Next and the page in a `historyPage` URL parameter. Columns: date and time (active calendar, `Asia/Tehran`); type with the shopper's labels (Wallet top-up, Top-up credited after review, Order payment, Order refund, Shop adjustment); the signed amount with its direction as text and colour; **Balance after**; and a reference: the order number (a link to the admin order detail for `view-orders`) for payments and refunds, and for an adjustment its reason plus the **adjusting admin's name** (admins see who adjusted; the shopper never does). "No transactions yet" when empty.
- **No wallet row:** zeros, "No transactions yet", no holds, any waiting top-up, and the Adjust button.
- **Refresh:** each query refetches on mount, on window focus and after a successful adjustment; nothing polls. Each section has its own skeleton and inline Retry.

#### Scenario: Admin without transaction permission

- **GIVEN** an admin holding `view-wallets` but not `view-wallet-transactions`
- **WHEN** they open a wallet
- **THEN** balances, holds and pending payments show, the history section shows the permission note, and the transactions endpoint answers 403

#### Scenario: Adjustment row shows its author to admins only

- **GIVEN** admin "Sara" posted an adjustment with the reason "Courier delay goodwill"
- **WHEN** another admin opens the wallet history, and the shopper opens their own wallet
- **THEN** the admin sees "Shop adjustment", the reason and "Sara"; the shopper sees "Shop adjustment" and the reason only

#### Scenario: Under-review cases are all shown

- **GIVEN** the user has an open `no_callback` case and an open `amount_mismatch` case
- **WHEN** the admin opens the wallet
- **THEN** both cases are listed under Pending payments, although the shopper's page shows only the second

### Requirement: Wallet adjustment

An admin holding `adjust-wallets` (and `view-wallets`) MAY adjust a wallet from the detail page's **Adjust balance** button. The dialog has two steps:

1. **Edit:** a direction choice **Add to wallet** / **Deduct from wallet**; a **positive** whole-Toman amount from 1 to 100,000,000 (`AdminPriceInput`), additionally capped by Spendable for a deduction; and a required **reason**, trimmed plain text of 5 to 200 characters, with the helper line "The customer sees this reason in their wallet history". There are no preset reasons and no signed-amount field.
2. **Confirm:** a summary such as "Add 50,000 Toman to <name> (<phone>). Balance 120,000 → 170,000. Spendable 100,000 → 150,000. Reason: …" with **Confirm** and **Back**.

On success a "Balance adjusted" toast shows, the dialog closes, and the detail page refetches its balances and history. On an error the dialog stays open with the input kept; `422 insufficient_funds` shows "Only N Toman can be deducted" with the current Spendable. Confirm shows a spinner and is disabled while the request is in flight.

Server rules, in **one transaction**:

- Lock the wallet row (`SELECT ... FOR UPDATE`). For a credit, create the row first when missing (insert-or-ignore on the unique user, then lock: the existing `lockOrCreateWallet`).
- A deduction larger than Spendable (posted minus held) is refused with `422 insufficient_funds` carrying the current Spendable; a deduction on a user with no wallet row always fails this way and creates no row.
- Write one immutable `adjustment` ledger entry: signed `amount_toman`, `actor_user_id`, `reason`, `balance_after_toman`, and the idempotency key `adjustment:<requestId>`, through a **generic ledger writer** (not a copy of the top-up credit insert).
- Update the cached posted balance.
- Write the audit event (below). If any step fails, nothing is committed.
- **Self-adjustment is forbidden:** an admin cannot adjust their own wallet (`403 own_wallet`).
- A disabled user's wallet may be adjusted.
- The admin never overwrites a balance and never edits or deletes a ledger entry; corrections are new entries.

**Idempotency:** the dialog generates a `requestId` (UUID) each time it opens. A replay with the same `requestId` and the same user, direction, amount and reason returns the original entry and the current balances (`200`) without posting again; the same `requestId` with different values answers `409 idempotency_conflict`.

**Concurrency:** the wallet row lock is the single serialisation point: top-up settlement already takes it, and the future hold writer MUST take it too. The `wallet_accounts` CHECK `posted_balance_toman >= held_total_toman` stays as the database backstop.

**Audit:** action `wallet.adjust`; `entityType: "wallet"`; `entityId` the wallet account id; the reason in the audit event's `reason` column; `changeSummary: { userId, amountToman (signed), balanceBeforeToman, balanceAfterToman, ledgerEntryId }`. Denied attempts follow the audit-log spec's convention.

**Shopper notification:** none in v1; the shopper sees the "Shop adjustment" row with the reason the next time they open their wallet.

#### Scenario: Credit a user who has no wallet

- **GIVEN** a user with no wallet row
- **WHEN** an authorized admin adds 50,000 Toman with the reason "Welcome gift"
- **THEN** the wallet row and exactly one `adjustment` entry of +50,000 with `balance_after` 50,000 are created in one transaction, an audit event `wallet.adjust` exists, and the shopper's wallet shows Spendable 50,000 and a "Shop adjustment" row with "Welcome gift"

#### Scenario: Deduction would touch held funds

- **GIVEN** a posted balance of 500,000 and a hold of 200,000
- **WHEN** an admin tries to deduct 350,000
- **THEN** the response is `422 insufficient_funds` with Spendable 300,000, no ledger entry is created, and the dialog shows "Only 300,000 Toman can be deducted"

#### Scenario: Double submit

- **WHEN** the same adjustment request is sent twice with one `requestId`, even concurrently
- **THEN** exactly one ledger entry and one audit event exist and both responses carry that entry

#### Scenario: Reused requestId with a different amount

- **WHEN** a request reuses a `requestId` with a different amount
- **THEN** the response is `409 idempotency_conflict` and nothing is posted

#### Scenario: Own wallet

- **WHEN** an admin opens their own wallet
- **THEN** no Adjust balance button is shown, and a direct request answers `403 own_wallet`

#### Scenario: Admin lacks the permission

- **WHEN** an admin without `adjust-wallets` sends an adjustment
- **THEN** the response is 403 and no wallet value changes

### Requirement: Analytics strip

**Wallets** (`view-wallets`): the existing totals strip folds into this pattern: Total balance and Total on hold (now), plus Top-ups and Wallet spent on orders (last 30 days; both need `view-wallet-transactions`).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

All handlers live under `/api/v1/admin/wallets`, send `cache-control: private, no-store`, validate with Zod (`400 validation_failed`), and are covered by the global Origin/CSRF guard for mutations. **Reads write nothing:** they never create a wallet row and never run `expireDueIntents()`; an `open` intent whose deadline has passed simply does not count as pending. Reads are not audited (the audit-log spec designates only refund-destination reads as sensitive).

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /api/v1/admin/wallets?q=&filter=&page=` | `view-wallets` | The list |
| `GET /api/v1/admin/wallets/{userId}` | `view-wallets` | One wallet's header, holds and pending payments |
| `GET /api/v1/admin/wallets/{userId}/transactions?page=` | `view-wallets` and `view-wallet-transactions` | One page of history |
| `POST /api/v1/admin/wallets/{userId}/adjustments` | `view-wallets` and `adjust-wallets` | Post an adjustment |

**List** response `{ items, total, page, pageSize, totals: { postedToman, heldToman } }`; page size 20, offset pagination; a page past the end answers 200 with empty `items`. Item: `{ userId, givenName, familyName, phoneE164, disabled, postedBalanceToman, heldToman, availableToman, pendingCount, lastActivityAt | null }`.

**Detail** response `{ user { id, givenName, familyName, phoneE164, disabled }, ownWallet, postedBalanceToman, heldToman, availableToman, holds: [{ orderId, orderNumber, amountToman, createdAt }], pendingTopups: [{ intentId, amountToman, deadlineAt, redirectCount }], openCases: [{ id, intentKind, reason, expectedAmountToman, openedAt, orderNumber | null }] }`; `ownWallet` is true when the requesting admin is that user, so the client shows no Adjust balance button (the server still answers `403 own_wallet`); an unknown user answers `404 not_found`.

**Transactions** response `{ items, total, page, pageSize }`; item `{ id, type, amountToman, balanceAfterToman, createdAt, orderNumber | null, paymentIntentId | null, reason | null, actor: { id, name } | null }`.

**Adjustment** body `{ direction: "credit" | "debit", amountToman, reason, requestId }`; response `201` (or `200` on an idempotent replay) `{ entry, balances: { postedBalanceToman, heldToman, availableToman } }`, where `entry` has the transactions item shape. Errors: `404 not_found`, `403 own_wallet`, `422 insufficient_funds` (`{ availableToman }`), `409 idempotency_conflict`, `400 validation_failed`.

## Data and code notes

- Handlers `server/api/v1/admin/wallets/`; service `server/services/admin-wallets.service.ts`; repository `server/repositories/admin-wallets.repository.ts` for the reads. The generic ledger writer lives in a wallet ledger repository shared with top-up settlement (which keeps its own idempotency key `topup:<intentId>`); `lockOrCreateWallet` moves there too and also returns `heldTotalToman`.
- Migration (ADR-0007, the same `just db-generate admin-reviews-wallets` migration as `admin-reviews`): index `wallet_accounts_updated_idx` on `(updated_at DESC, id DESC)`. No other schema change: the `adjustment` type, its CHECKs and the unique idempotency key already exist.
- New `DomainError` codes: `own_wallet` (403), `insufficient_funds` (422), `idempotency_conflict` (409).
- Fix the stale comment at `server/database/schema/wallet.ts` that says the wallet row is created with the user; it is created lazily.
- Vue Query: `useAdminWallets`, `useAdminWallet`, `useAdminWalletTransactions`, mutation `useAdjustWallet`; list and history state live in the URL.
- i18n under `admin.wallets.*`; the ledger type labels reuse the shopper's wording; Persian wording drafted and unapproved.

## Out of scope

- Resolving reconciliation cases and late top-up credits (Payment reconciliation page); wallet refunds (Orders/Refunds effort); customer cash-out (forbidden in v1).
- Editing or deleting ledger entries; setting a balance directly; bulk adjustments; preset reasons.
- A shopper SMS or notification about an adjustment.
- Exporting wallets or transactions; sortable column headers; a page-size selector.
- Linking to a wallet from the Users page (still a placeholder); linking order numbers (Orders page).

## Verification and acceptance

- **Server (integration, PostgreSQL):** each endpoint for success, validation and permission (including `view-wallet-transactions` and `adjust-wallets` separately); reads never create a wallet row or expire an intent; the phone-search exception for users without a wallet; name search with Yeh/Kaf variants; each filter; totals; pending count with future and past deadlines and open cases of both kinds; history order and `balanceAfter`; adjustments: credit with lazy row, debit within and beyond Spendable, debit on no row, upper bound, reason bounds, `own_wallet`, disabled user, idempotent replay, concurrent duplicates (one entry), `idempotency_conflict`, an adjustment racing a top-up settlement (both apply, counters equal the ledger), rollback on audit failure, the audit summary.
- **Unit:** query and body schemas; phone-or-name search classification; amount and reason bounds.
- **Component/E2E (Playwright, axe, `fa` RTL and `en` LTR, light and dark, 1440 and 390 px):** list URL-state round trip, totals strip, Pending badge, empty, no-results and error states; detail sections, the permission note, the reconciliation link with and without its permission, no-wallet user; adjustment dialog both steps, Back, validation, insufficient-funds message, success refresh, no button on the own wallet; the shopper's wallet then shows the "Shop adjustment" row without the admin's name.
- **Guard test:** every handler file calls `requirePermission(` or `requireAnyPermission(` as the architecture test requires.

## Constitution check

- **I. Minimal first:** one list, one detail page, one dialog, one index migration; the existing ledger constraints do the heavy lifting.
- **VI. Accessible, surface-aware UI:** stock shadcn primitives (Table, Card, Dialog, RadioGroup or ToggleGroup, Select, Badge); labelled controls; RTL-safe logical sides; `dir="ltr"` phones.
- **VII. Security:** server-authoritative permissions and money rules, row lock, idempotency key, Zod at the boundary, CSRF guard, audited in the same transaction, self-adjustment blocked, no client-trusted balance.
- **Money:** integer Toman throughout; holds never consumed by an adjustment; ledger immutable; counters updated atomically and verifiable against the ledger.

## Assumptions (owner may change)

- The amount cap (100,000,000 Toman) and reason length (5 to 200) are owner-confirmed; the 300 ms debounce follows the Products list.
- A name search without an index is acceptable at v1 volumes.
- Persian copy for `admin.wallets.*` is drafted and unapproved.

## Open items and hand-offs

- Owner copy approval for the new `admin.wallets.*` strings.
- The Orders effort (`.specs/orders-effort/plan.md`) makes order numbers on this page links to `/admin/orders/{orderId}` (for `view-orders`) and its hold writer takes the wallet row lock.
- The Payment reconciliation effort provides the page the case links point to.
