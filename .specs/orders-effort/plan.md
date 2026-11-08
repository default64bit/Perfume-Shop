# Checkout, Orders, Cancellations, Refunds, Reconciliation and admin notifications: build plan and test matrix

Status: planning artifact for the wayfinder map "Checkout, Orders, Cancellations, Refunds, Reconciliation and admin notifications" (GitHub #213, final ticket #231). Implementation is a separate step. Specs: new `.specs/checkout/spec.md`, `.specs/admin-orders/spec.md`, `.specs/admin-cancellation-requests/spec.md`, `.specs/refunds/spec.md`, `.specs/admin-payment-reconciliation/spec.md`, `.specs/admin-notifications/spec.md`, `.specs/telegram-bot/spec.md`, `.specs/admin-shop-settings/spec.md`; amended `orders`, `payments`, `wallet`, `cart`, `profile` ("Orders list", "Order dialog", "Cancellation request from the dialog"), `shop-settings`, `notifications`, `admin-shell`, `audit-log`, `reviews`, `catalog-browsing`, `.specs/design-system/token-implementation.md` and `component-inventory.md`, `docs/architecture/order-payment-state-machines.md`, `docs/architecture/data-model.md` ("Orders effort schema changes"), ADR-0022 (amendment), `CONTEXT.md`. Decisions: the "Checkout and Orders" sections of `.specs/decision-log.md`. Code facts: `docs/research/orders-readiness.md` (branch `research/orders-readiness`), `docs/research/telegram-bot-facts.md` (branch `research/telegram-bot-facts`). Prototypes: `prototype/checkout-flow`, `prototype/admin-order-detail` (never merged).

## Constitution check

- **Minimal first:** no new provider, no refund state machine, no stock, no export, no Dashboard counts; admin SMS/email only as reserved interface keys; the Telegram webhook stays out.
- **Security (Principle VII):** every handler guarded (`requirePermission`, owner checks returning `404`); Zod at every boundary; Origin/CSRF on mutations; `private, no-store` on every private read; never trust client prices, totals, wallet balances or payment statuses; refund destinations encrypted with row-bound AAD and revealed only through an audited read; no destination, OTP or token in logs, audit, telemetry or outbox; own-order/own-case refusals.
- **Money and payments:** integer Toman; one transaction per money movement with the wallet row lock as the single serialisation point; idempotency keys `refund:<orderId>`, `reconciliation:<caseId>`, existing `order_debit` uniqueness; no polling, no verification retries, late order callbacks never verified; settlement and callbacks concurrency-tested.
- **Accessible, surface-aware UI (Principle VI):** storefront pages on `components/design-system`/`components/shop` with Figma tokens; admin pages on stock shadcn plus the admin-scoped status tokens; RTL and LTR; light and dark; reduced motion.
- **Layering (ADR-0005):** handlers validate and authorize, services decide, repositories own SQL; one central order transition function; Vue Query feature composables; list state in the URL.
- **Notifications (ADR-0022, amended):** events written in the source transaction; transport failure never touches business state; customer SMS never skipped by channel health.

## Assumptions and dependencies

- **Migrations** (each `just db-generate <name>`, SQL inspected, tests, committed; never `db push` outside local):
  1. `orders-foundations`: `orders.recipient_given_name`, `orders.recipient_family_name`; indexes `orders(user_id, state)`, creation time, `orders(created_at, id)`, `orders(purchaser_phone_snapshot)`, `orders(recipient_phone)`, partial `state = 'paid'`; `order_delivery_corrections` recipient names; `order_refunds.transferred_on`; `payment_reconciliation_cases.return_details_requested_at` and `transferred_on`.
  2. `notification-channels`: `notifications.tokens text[]` with the 3-token check; outbox status `skipped`, `skipped_at`, `recipient_user_id` and the updated status/timestamp check; `admin_notification_channel_preferences`; the per-admin message language; `notification_channel_health`.
- **Runtime and packages:** `engines.node` rises to `>=24.5.0 <25` (the `node:24` image and Node v24.22 already satisfy it; update the engine check and docs together). **No new package** (the proxy uses `node:https`; no `undici`).
- **Config** (`.env.example` placeholders and the runtime config schema): `NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_{FA,EN}`, `NUXT_SMS_TEMPLATE_REFUND_DETAILS_NEEDED_{FA,EN}`, `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY_VERSION`, `NUXT_REFUND_DESTINATION_PREVIOUS_KEYS`, `NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED`, `NUXT_TELEGRAM_BOT_USERNAME`, `NUXT_TELEGRAM_PROXY_URL`, `NUXT_TELEGRAM_API_BASE_URL`, `NUXT_TELEGRAM_TIMEOUT_MS`, `NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS`; remove `NUXT_TELEGRAM_WEBHOOK_SECRET`. Production validation requires every SMS template mapping and the refund key; Telegram stays optional.
- **Existing code reused:** top-up callback (classify → verify → settle), `expireDueIntents()` and `openExpiryCase` (extended to orders), the outbox worker and its backoff, `SmsProvider`, `auditedTransaction`, the wallet row lock, nav-counts, `AddressFormDialog`, the cart store (`removeMany`).
- **Owner-unapproved:** all copy in every new `checkout.*`, `profile.orders.*`, `admin.orders.*`, `admin.cancellationRequests.*`, `admin.refunds.*`, `admin.reconciliation.*`, `admin.notifications.*`, `admin.shopSettings.*` and bot string; listed in `i18n/unapproved.md`.
- No live Telegram bot and no real SMS vendor: the fake Bot API server and the mock SMS adapter stand in.

## Build slices (published as GitHub issues #233–#251, label `ready-for-agent`, native blocking edges)

Each slice is vertical (schema, API, UI and tests where it has them) and ends green on typecheck, lint and its tests; the issue holds the acceptance criteria.

| Slice | Issue | Delivers | Matrix rows | Blocked by |
| --- | --- | --- | --- | --- |
| 1 | #233 | **Order foundations:** migration 1; the central transition function (strict path, `cancellation_pending` guard, no admin cancel, history with actor); the new `DomainError` codes; order, intent, attempt, case, request and refund factories | (unit) | none |
| 2 | #234 | **Notification foundations:** migration 2; `recordNotificationEvent` / `resolveAttention`; SMS and attention catalogs with fa/en copy; token formatting; new SMS template config | N1–N3 | none |
| 3 | #235 | **Shop settings page:** API and the three cards, revision, `409 stale_settings`, audit, checkout-closed alert | S1–S9 | 1 |
| 4 | #236 | **Cart page:** public checkout-settings read, `/cart`, dropdown footer, phone drawer removed | C1–C2 | 3 |
| 5 | #237 | **Checkout page with the live quote:** quote service and fingerprint, gateway limits, all cards, Recipient, address dialog, discount motion | C3–C4 | 1, 4 |
| 6 | #238 | **Place a wallet-only order:** creation transaction, replay, open-order and hourly limits, wallet-only settlement with notification rows, cart clearing, paid result card | C5–C10 | 2, 5 |
| 7 | #239 | **Pay at the bank and settle:** hold, reservation and intent; redirect #1 in its own transaction; callback order branch and settlement; outcome read; paid, pending, not completed and under review cards | C11–C12 | 6 |
| 8 | #240 | **Pending orders:** order expiry with release, never verifying after the end, continue payment, shopper cancel, replaced and ended cards | C13–C14 | 7 |
| 9 | #241 | **Profile orders:** list with pills and Show more, routed dialog with payment labels and flags, pending actions, wallet-history links | O1–O5, O7 | 8 |
| 10 | #242 | **Admin Orders list:** status tokens and badges, Needs action and All, search, filters, `ordersNeedingAction` | A1–A5, A15 | 7 |
| 11 | #243 | **Admin order detail and fulfillment:** detail page, Next step, timeline, transitions with SMS, tracking edit, delivery correction, packing slip | A6, A8–A16 | 2, 10 |
| 12 | #244 | **Cancellation requests:** shopper request, queue, approve/reject on the panel, server shipment block, `own_order`, badge, Best seller and Buyer exclude cancelled | O6, A7, X1–X9 | 9, 11 |
| 13 | #245 | **Refund panel and wallet refunds:** derived refund pending, method choice, atomic wallet refund, bank-transfer choice with its SMS | R1, R9, R10 | 12 |
| 14 | #246 | **Bank-transfer refunds:** encryption helper and key config, shopper details form (Luhn, mod-97), audited reveal, recorded transfer, switch to wallet | R2–R8 | 13 |
| 15 | #247 | **Payment reconciliation:** queue with the needs-review split, case Sheet, resolutions by subject, return details, bulk no-money, badge | P1–P12 | 8, 14 |
| 16 | #248 | **Admin notification channels and settings:** channel registry, fan-out and send-time skips, health breaker and kill switch, `/admin/account/notifications`, `retryAfterSeconds` | N5–N9 | 2 |
| 17 | #249 | **Admin inbox:** bell and Popover, `/admin/notifications`, per-admin read state, `nav-counts` for any admin, user menu item | N10–N14 | 16 |
| 18 | #250 | **Telegram bot:** polling loop with the advisory lock, Telegram-only proxy and the Node 24.5 floor, commands and own-contact verification, rebind, sender error handling, fake Bot API server | T1–T12 | 16 |
| 19 | #251 | **Verification pass:** the full matrix, guard matrix, e2e and axe, cross-browser subset, acceptance walkthrough; results recorded below | all | 1–18 |

Slices 1 and 2 can start at once; after 2, slices 16–18 can run beside the checkout chain. Slices that share files do not run at the same time: 5–8 share the order and payment services; 9, 11 and 12 share the order read models; 13–15 share refund destinations; 16–18 share the worker and outbox.

## Test plan

Layers as for earlier efforts: unit, component, real-PostgreSQL integration (skipped when `TEST_DATABASE_ADMIN_URL` is not set), Playwright with axe at 1440 and 390 px in `fa` and `en`, light and dark, and a tagged `@cross-browser` subset. Money and concurrency rows run against real PostgreSQL with parallel transactions.

### Test matrix

| Id | Area | Case | Expected |
| --- | --- | --- | --- |
| C1 | Cart page | Archived, unavailable and disabled-size lines | Dimmed with reason and Remove; subtotal excludes them; Checkout disabled with reason |
| C2 | Cart page | Delivery unconfigured | "Ordering is temporarily unavailable"; Checkout disabled in page and dropdown |
| C3 | Quote | Field errors and invalid code | `200` quote with field errors / `discountError`; no reservation |
| C4 | Quote | Bank remainder 1–999 / above 100,000,000 / total under 1,000 | Wallet gives way to exactly 1,000; `gateway_amount_too_large`; `order_amount_too_small` |
| C5 | Quote | Price, settings revision, code, wallet or address changes before submit | `409 quote_stale` with a fresh quote; correct notice variant; no order |
| C6 | Quote | Five minutes pass | Quiet re-quote; `409 quote_expired` on submit with "price check timed out" when unchanged |
| C7 | Creation | Same token twice, in parallel | One order; second answer `200` same order; one hold, one reservation |
| C8 | Creation | Another user's token | `404` |
| C9 | Creation | Fourth pending order; eleventh order in an hour | `409 order_open_limit`; `429 order_rate_limited` |
| C10 | Creation | Parallel checkouts on one wallet; on a capped code | Never more than available held; never more than the cap reserved |
| C11 | Payment | Provider start fails | Order pending, no redirect used, `paymentStartFailed`, result page Try again |
| C12 | Payment | Verified on-time success; duplicate callback; amount mismatch | Paid once with one `order_debit`; no-op; case opened, order pending |
| C13 | Payment | Callback after expiry / after cancel / at deadline before tick | Never verified; `superseded_success` on OK; order unchanged; ended outcome |
| C14 | Payment | Shopper cancels while a verification is claimed; normal cancel; continue after 3 redirects | `409 payment_in_progress`; cancelled with hold and reservation released once; `409 order_redirect_limit` |
| S1 | Shop settings | Permissions per card | View-only cards read-only; server refuses edits without the key |
| S2 | Shop settings | Clearing | Delivery never cleared; gift wrap cleared after confirm; tracking cleared freely |
| S3 | Shop settings | Revision | Bumps only on a real amount change |
| S4 | Shop settings | Concurrent saves | `409 stale_settings`; one audit entry |
| S5 | Shop settings | Tracking validation | Absolute http/https, ≤ 500, no whitespace; preview correct |
| S6 | Shop settings | Audit | Old/new values and revision; no entry for a no-op save |
| S7 | Shop settings | Orders-page checkout alert | Shown while delivery is unconfigured; links to Shop settings only with `view-shop-settings`; gone once delivery is saved |
| S8 | Shop settings | Status read | `GET …/status` answers `view-orders` or `view-shop-settings` holders with only `deliveryConfigured`; guest 401, others 403 |
| S9 | Shop settings | Accessibility | Page, alert, validation error and confirm dialog pass axe in `fa` RTL and `en` LTR, both colour schemes, 390 and 1440 px |
| O1 | Profile orders | Pills and URL | Each state filters; unknown value → All |
| O2 | Profile orders | Show more | No gaps or duplicates across batches |
| O3 | Profile orders | Payment labels | Every state and the under-review/refund variants map as specified |
| O4 | Profile orders | Foreign or unknown order URL | "Order not found"; server `404` |
| O5 | Profile orders | Flags drive actions | Only flagged actions appear; stale `409` shows "This order changed" and refetches |
| O6 | Profile orders | Cancellation request | Codes, note required for Other, limit 3, no withdraw, rejection reason shown, request again |
| O7 | Profile orders | Wallet history links | Order rows link to the dialog |
| A1 | Admin orders | Needs action | Paid and refund-pending only, oldest first; count equals badge |
| A2 | Admin orders | Search order | Mobile → purchaser or recipient; digits → number; text → names (Yeh/Kaf variants) |
| A3 | Admin orders | Filters and URL | Date range in Tehran days; each flag; Clear; invalid values dropped |
| A4 | Admin orders | Status badges | Colour and icon per state in both modes; AA contrast |
| A5 | Admin orders | No lazy expiry on admin reads | Overdue pending stays pending; detail shows "Deadline passed" |
| A6 | Order detail | Start processing / Mark shipped / Mark delivered | Strict path; `paid → shipped` refused; SMS written in the transaction |
| A7 | Order detail | Pending cancellation request | Buttons disabled; direct API call `409 cancellation_pending` |
| A8 | Order detail | Two admins, same transition | Second `409 invalid_transition` with current state |
| A9 | Order detail | Tracking code | Validation; edit on shipped/delivered sends no SMS |
| A10 | Order detail | Delivery correction | Paid/processing only; reason 3–500; history kept; shopper sees "Updated by the shop" |
| A11 | Order detail | Timeline | All record types newest first with actor |
| A12 | Order detail | Permissions | View-only sees only Print; links to user and wallet only with keys |
| A13 | Order detail | Packing slip | No prices; gift-wrap mark |
| A14 | Order detail | Next step card | Copy per state; disabled with link while a request is pending |
| A15 | Admin orders | Guard matrix | Guest 401, shopper 403, missing key 403, with key 200; `no-store` |
| A16 | Admin orders | Audit | `order.*` events with safe summaries |
| A17 | Admin orders | Board columns | 8 states in order; per-column order, counts, Show more by 20; search/date/flag apply; tabs and State select hidden |
| A18 | Admin orders | Board cards | Per-state content; Waiting long after 24 h paid / 48 h processing; two-line cards for Delivered, Expired, Refunded, plain Cancelled |
| A19 | Admin orders | Board moves | Handle drag and button: one step forward only; Shipped dialog, Delivered confirm; illegal columns refuse; 409s refetch; blocked and view-only cards cannot move |
| A20 | Admin orders | Board carousel | Swipe off the handle slides; edge and arrow hover slide during a drag; RTL and LTR |
| X1 | Cancellation | Queue tabs, order and search | Pending oldest first with count; decided tabs newest first |
| X2 | Cancellation | Approve | Order cancelled once; no refund row; SMS; attention resolved and refund item created |
| X3 | Cancellation | Reject | Reason 5–300 shown verbatim; flag cleared; SMS without reason |
| X4 | Cancellation | Two reviewers | `409 request_already_decided` |
| X5 | Cancellation | Own order | Hidden and `403 own_order`, super included |
| X6 | Cancellation | Fourth request | `409 cancellation_request_limit` |
| X7 | Cancellation | Best seller and Buyer badge | Cancelled orders no longer count |
| X8 | Cancellation | Order changed state meanwhile | `409 invalid_transition` |
| X9 | Cancellation | Audit | `cancellation_request.*` with reason |
| R1 | Refunds | Wallet refund twice / in parallel | One credit (`refund:<orderId>`); `refunded` once |
| R2 | Refunds | Bank transfer flow | Row without destination; SMS; record transfer only with details; `refunded` |
| R3 | Refunds | Record transfer twice | `409 refund_already_completed` |
| R4 | Refunds | Switch to wallet | Allowed only before details; locked after |
| R5 | Refunds | Destination validation | Luhn card; mod-97 IBAN with and without `IR`; Persian digits; holder 2–100 |
| R6 | Refunds | Change details | New write-once row; refund points to latest; not after completion |
| R7 | Refunds | Encryption helper | Round trip; tamper fails; wrong AAD (row or user) fails; previous-key decrypt; missing or malformed key rejected at config |
| R8 | Refunds | Reveal | Needs `view-refund-destinations`; audited every time; `no-store`; value never in logs or audit |
| R9 | Refunds | Own order; disabled purchaser | `403 own_order`; wallet allowed with warning |
| R10 | Refunds | Not refundable states | Shipped/delivered/unpaid cancelled refused |
| P1 | Reconciliation | Needs review vs low-risk split | Badge counts needs review only |
| P2 | Reconciliation | Search | Phone, order number, ref_id, authority |
| P3 | Reconciliation | Top-up credit | One `late_topup_credit`; mismatch reason required on a different amount |
| P4 | Reconciliation | Order manual return | Needs destination, reference and date; Transactions row; SMS; order state unchanged |
| P5 | Reconciliation | No money received | Pending row or label updated; no money moved |
| P6 | Reconciliation | Subject still live | Refused with the wait message |
| P7 | Reconciliation | Resolve twice / in parallel | `409 case_already_resolved`; one credit |
| P8 | Reconciliation | Bulk no-money | Only low-risk cases, max 20, all or nothing, one audit event per case |
| P9 | Reconciliation | Ask for return details | Column set; SMS; shopper sees Add return details |
| P10 | Reconciliation | Own case | `403 own_case` |
| P11 | Reconciliation | No provider calls | The adapter is never called from reconciliation |
| P12 | Reconciliation | Wrong resolution for subject | Wallet credit on an order or manual return on a top-up refused (service and database checks) |
| N1 | Events | Same transition twice; callback replay | One notification and one outbox row per channel and recipient |
| N2 | Events | Source transaction rolls back | No notification, no outbox row |
| N3 | Events | Each SMS template | Correct key, tokens in order, locale formatting, both shipped variants, no rejection reason |
| N4 | Events | Each attention type | Created and resolved by the right transitions; permission and link correct |
| N5 | Channels | Fan-out matrix | Row only when permission ∧ choice on ∧ reachable ∧ operational |
| N6 | Channels | Send-time re-check | Lost permission, muted, binding ended, resolved → `skipped` with category |
| N7 | Channels | Breaker | Trips at 10 transient failures and at once on 401; probe restores; queued rows skipped; no replay |
| N8 | Channels | Kill switch and not configured | No rows; settings page states; readiness unaffected |
| N9 | Channels | Customer SMS during a breaker trip | Still attempted 5 times then `failed`; never skipped |
| N10 | Inbox | Unread count | Unresolved ∧ unread ∧ permitted; resolve by another admin removes it everywhere |
| N11 | Inbox | Read isolation | One admin's read or unread never changes another's |
| N12 | Inbox | Mark all read cutoff | Items after the click stay unread |
| N13 | Inbox | Invisible item | `404` |
| N14 | Inbox | nav-counts | Any admin gets `inboxUnread`; queue keys only with their permissions |
| T1 | Telegram | Own contact of an active admin | Binding created; keyboard removed; audit `subscribe` |
| T2 | Telegram | Foreign contact, missing `user_id`, group chat | Refused; correct reply; no binding |
| T3 | Telegram | Non-admin, unknown, disabled | Same neutral reply; log only, no audit |
| T4 | Telegram | Phone formats | With and without `+`, `98`, `0` prefixes normalize |
| T5 | Telegram | Rebind from another account; identity bound to another admin | Old binding invalidated with message; audit `rebind` |
| T6 | Telegram | Disable, demote, phone change | Binding invalidated; best-effort message |
| T7 | Telegram | `/stop`, `/status`, `/help` | As specified; no name or phone |
| T8 | Telegram | Rate limits | 6th contact in an hour and 21st update in a minute refused |
| T9 | Telegram | 403 / 400 chat not found | Binding `stopped` (`blocked_by_user`), audit by system actor |
| T10 | Telegram | 429 with `retry_after`; 401 | Waits the longer delay; breaker trips |
| T11 | Telegram | Two workers | Only the advisory-lock holder polls |
| T12 | Telegram | Proxy and config | HTTP(S) proxy agent used only for Bot API; SOCKS rejected; missing token → not configured, worker healthy |

### UI coverage

Playwright with axe for `/cart`, `/checkout` (with the address dialog and every notice), `/checkout/result/{id}` (each outcome), `/profile/orders` and the dialog (each step), the admin Orders list and detail (each dialog), Cancellation requests, Payment reconciliation (Sheet and bulk), Shop settings, `/admin/notifications`, the bell Popover and `/admin/account/notifications`, at 1440 and 390 px, `fa` and `en`, light and dark; reduced-motion runs for checkout and the result page; the `@cross-browser` subset covers the dialogs, the Sheet, the Popover and focus return.

### Acceptance walkthrough (slice 19)

On a fresh database with the default admin: configure delivery and gift wrap; a shopper fills a cart, applies a code and places a wallet-plus-bank order through the mock gateway (`paid` card, paid SMS row, attention item and badge); an admin starts processing, the shopper requests cancellation, the admin approves, chooses bank transfer, the shopper adds an IBAN, the admin reveals it (audited) and records the transfer (`refunded`, SMS); a second shopper's order expires with a redirected attempt, a late `OK` callback opens `superseded_success` without verification, and the admin bulk-marks it no money received; a top-up `unknown` case is credited with a mismatch reason; Telegram, against the fake Bot API, receives only the permitted items for a subscribed admin, stops after the admin mutes it, and skips everything while the breaker is tripped.

## Verification

Recorded by slice 19 (#251), 2026-10-26, on Node v24.22.1 with the Compose PostgreSQL 18 (`TEST_DATABASE_ADMIN_URL` pointed at its superuser URL; the suite creates and drops its own databases).

| Command | Result |
| --- | --- |
| `corepack pnpm typecheck` | Passed. |
| `corepack pnpm lint` | 0 errors, 54 warnings. Four errors found and fixed (an unused import in `app/pages/index.vue`, two unused `describe` imports and a `prefer-const` in integration tests). |
| `corepack pnpm test` (full Vitest suite, real PostgreSQL) | Final run: 4333 passed, 12 failed in 6 files under load (10 s timeouts and unmount errors while the dev stack and the suite shared the machine); all 6 files pass when run alone (155 tests). `checkout-quote.test.ts` had a real defect, fixed: its discount fixtures used the wall clock while the quote used a fixed clock, so seven tests broke once the date passed 2026-10-25. |
| `tests/integration/checkout-orders-walkthrough.test.ts` (new) | Passed: the acceptance walkthrough at service level on a fresh database from committed migrations (stages 1 to 4 below). |
| Playwright, Chromium, Checkout and Orders specs (`cart-page`, `checkout-page`, `profile-orders`, `admin-orders`, `admin-order-detail`, `cancellation-requests`, `admin-refunds`, `bank-refunds`, `payment-reconciliation`, `admin-shop-settings`, `admin-inbox`, `admin-notification-settings`, `admin-guard-matrix`, `profile-guards`), with axe at 1440 and 390 px, fa and en, light and dark, and the reduced-motion runs | First run 239 passed, 5 failed, 61 not run (they follow a failure in the serial files). After the fixes below, the five files were re-run: 91 passed, then `profile-guards` 7 passed. |
| `CROSS_BROWSER=1 playwright test --grep @cross-browser` on the three Orders specs tagged in this slice (inbox Popover, reconciliation Sheet, cancellation request second step) | Chromium and Firefox: 6 passed. |

Fixes made by this pass: the Orders table had a scrollable region with no focusable content at 390 px (axe `scrollable-region-focusable`; the table now takes a `scroll-label` like the other admin tables); the e2e account cleanup now tolerates an account kept by append-only audit events (`profile-guards` failed after `admin-order-detail` used the same phone).

**Walkthrough coverage** (`checkout-orders-walkthrough.test.ts`): delivery and gift wrap configured; wallet-plus-bank order with a code settles through the mock gateway (one `order_debit`, one SMS row, attention item, `ordersNeedingAction` count); Start processing; cancellation request (`cancellation_pending` blocks shipping), approval, bank-transfer refund, shopper IBAN, audited reveal, recorded transfer (`refunded`; no IBAN in the outbox or audit); a second shopper's order expires after a redirect, the late `OK` callback is never verified and opens `superseded_success`, and the admin bulk-closes it; an `unknown` top-up case is refused while live, then credited with a mismatch reason (one `late_topup_credit`).

**Matrix status:** the slices' own tests (each slice issue listed its matrix rows) all pass in the Vitest suite and the Chromium specs above. A row-by-row audit mapping every matrix id to a named test was **not** done in this pass; a row without a mapped test would not have been caught by the commands above. The guard matrix runs in `admin-guard-matrix.spec.ts` and `profile-guards.spec.ts`, which fail on any handler without a row.

### Not run, and why

- **The full Playwright suite (956 tests).** Started, then stopped after about 10 tests: at roughly 30 s per test on this machine it does not finish in a session. Only the Checkout and Orders specs above were run.
- **WebKit** (`@cross-browser`): the browser does not launch here (host libraries missing; installing them needs root). Firefox ran.
- **The Telegram stage of the walkthrough** runs in `telegram-bot.test.ts` against the fake Bot API (T1 to T12, passing), not inside the walkthrough file.
- **Axe in WebKit and Firefox:** axe ran in Chromium only.
- **Playwright runs need the Compose `notification-worker` stopped**: it shares the database and expires the overdue pending order that `admin-order-detail` (A5) seeds. Those runs were made with the worker stopped, then restarted.
- **Live Telegram and a real SMS vendor:** out of scope for v1 (fake Bot API and mock adapter).

## Open items (not blocking the build)

Owner sign-off of all draft copy (Persian to be drafted); the real SMS vendor and its template ids; live Telegram testing; the future Dashboard effort's queue highlights; the inferred values listed in the decision log ("Checkout and Orders: inferred details").
