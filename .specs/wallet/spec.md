# wallet

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

A ledger-backed Toman wallet for authenticated users. Wallets support provider-verified top-ups, wallet-first order payment, held funds for pending orders, full refunds, transaction history, and audited admin corrections.

## Requirements

### Requirement: A user can view their own wallet balances

A logged-in user MUST be able to view three separate values: posted balance, held funds, and available to spend. `Available to spend` MUST equal posted balance minus active holds. A hold MUST NOT be presented as a posted debit. A user MUST only access their own wallet and wallet transaction history; the server MUST enforce ownership regardless of client-supplied IDs. The values are shown on the Wallet page at `/profile/wallet`: the large figure is "Spendable" (available-to-spend), and an always-visible strip shows **Balance** (posted) and **On hold**; a zero hold reads 0. When funds are held, a muted line says they are released if the order is cancelled or expires. A user with no wallet row reads as all zeros.

#### Scenario: Wallet has held funds

- **WHEN** the posted balance is 500,000 Toman and 200,000 Toman is held for pending orders
- **THEN** posted balance shows 500,000, held funds shows 200,000, and available to spend shows 300,000

### Requirement: Wallet transaction history is auditable

The wallet history MUST show posted top-ups, order debits, wallet refunds, and admin adjustments with amount, direction, reason/type, timestamp, and associated order/payment or admin reference when applicable. Holds may be shown as a separate pending reservation/history item but MUST NOT be recorded as a posted credit/debit. Ledger entries MUST be immutable; corrections use compensating entries rather than editing or deleting historical entries.

The Wallet page lists **posted ledger entries only**; a hold never appears as a history row. Each row is labelled by type (Wallet top-up, Top-up credited after review, Order payment, Order refund, Shop adjustment) and shows the date and time (Jalali in `fa`, in `Asia/Tehran`), the signed integer-Toman amount with its direction as text and colour, and the reference where one exists: the order number for payments and refunds as a link "Order ۱۰۰۰۰۷" to the order dialog `/profile/orders/{orderId}`, and for an adjustment the admin's written reason but **never the admin's identity**. History is newest first, 20 rows per batch with a "Show more" button over an opaque keyset cursor on `(created_at, id)`. With no entries the Figma empty state ("0 Toman", "No transactions yet") is shown; the balance and the history load as separate queries, each with a skeleton and an inline Retry. The page refetches on mount and window focus and MUST NOT poll.

#### Scenario: History pages without gaps

- **GIVEN** a wallet with 45 ledger entries
- **WHEN** the shopper opens the Wallet page and activates "Show more" twice
- **THEN** 20, 40 and 45 distinct rows are listed newest first, even if a credit was posted in between

#### Scenario: A hold is not a history row

- **GIVEN** 200,000 Toman is held for a pending order
- **WHEN** the shopper opens the Wallet page
- **THEN** On hold shows 200,000 and no history row represents the hold

### Requirement: Wallet top-ups are provider-verified

A logged-in user MUST be able to request a wallet top-up through the payment provider interface in `.specs/payments/spec.md`. Multiple independent top-up intents may be pending or unresolved simultaneously. The wallet UI MUST prominently display each pending/unknown top-up with its amount and state; creating a new top-up does not reuse or merge another intent. The amount MUST be a positive integer Toman and MUST satisfy provider-specific limitations. There are no shop-configured minimum or maximum top-up settings in v1. Each top-up intent has a 15-minute initial deadline and each shopper-initiated redirect, including the first, extends it by 10 minutes, up to three redirects (the deadline after n redirects is `created + 15 minutes + 10 minutes x n`, at most 45 minutes); the newest authority supersedes the previous one locally (see `.specs/payments/spec.md`). A wallet credit MUST be posted automatically only after a server-verified successful gateway result matches the expected user, payment intent, current attempt, provider reference, and amount. Failed, cancelled, expired, unknown, superseded, or duplicate callbacks MUST NOT automatically post a credit. No-callback/unknown outcomes remain visible for manual reconciliation and never create a credit based only on a browser return. If an authorized admin later confirms from authoritative merchant-portal evidence that a late top-up was received, the admin MAY resolve the case by creating exactly one audited immutable wallet credit linked to the original top-up, user, provider reference and confirmed amount. This human-approved credit MUST be idempotent. If the actual received amount differs from the requested amount, an authorized admin must explicitly confirm the actual received amount and record a mismatch reason before resolving the case. The system credits exactly that confirmed actual amount once through an immutable ledger entry linked to the original top-up and provider reference; the amount, evidence/reference, actor, reason, and outcome are audited. Never silently credit the requested amount or infer a received amount.

#### Scenario: A top-up succeeds

- **WHEN** a provider result is normalized as a verified success and matched to a top-up attempt
- **THEN** one immutable wallet credit is committed

#### Scenario: A top-up fails or is uncertain

- **WHEN** provider verification is failed or unknown
- **THEN** no wallet credit is posted; an unknown result is recorded for reconciliation

#### Scenario: Admin confirms a late top-up from provider evidence

- **GIVEN** a top-up is expired or unknown and an authorized admin has inspected authoritative provider-portal evidence
- **WHEN** the admin resolves the case as a late top-up credit with a matching amount/reference
- **THEN** one immutable wallet credit is posted atomically with the resolution and audit event; repeating the action does not credit again

#### Scenario: Late top-up amount mismatch is explicitly confirmed

- **GIVEN** a top-up is expired or unknown and authoritative merchant-portal evidence confirms a received amount that differs from the requested amount
- **WHEN** an authorized admin explicitly confirms the actual received amount and provides a mismatch reason
- **THEN** exactly one immutable wallet ledger credit is posted for the confirmed actual received amount; evidence, reference, amount, actor, and reason are audited, and repeated resolution cannot create another credit

### Requirement: Pending payments are shown prominently

The Wallet page MUST show a "Pending payments" section between the balance card and the history with one row per top-up that is still open or under review, each with its amount, a state and a time. State `waiting` ("Waiting for payment") applies to an open intent whose deadline is in the future and shows the deadline; state `under_review` applies when the payment outcome is unknown and a reconciliation case is open. A top-up that ended failed, cancelled or expired with no money received is not shown and never enters history; an `open` intent whose deadline has passed is treated as expired and not shown. The section is absent when there are none. A waiting row offers **Continue payment** while fewer than three redirects were used and the deadline is in the future; there is no shopper cancel in v1. Intents are never merged.

#### Scenario: Two open top-ups

- **WHEN** a shopper has two open top-ups of 100,000 and 250,000 Toman
- **THEN** two separate rows are shown, each with its own deadline

#### Scenario: Expired top-up

- **WHEN** a top-up reaches its deadline without a verified success
- **THEN** it leaves the Pending payments section, receives no credit, and any unknown outcome stays in reconciliation

### Requirement: The wallet account is created lazily

A wallet read MUST NOT create a wallet row; a user with no row reads as zeros. The `wallet_accounts` row MUST be created inside the first credit or hold transaction (insert-or-ignore on the unique user), so there is no signup coupling and no backfill.

#### Scenario: First top-up credit

- **GIVEN** a user with no wallet row
- **WHEN** their first top-up is verified
- **THEN** the wallet row and exactly one `topup_credit` ledger entry are created in the same transaction

### Requirement: The top-up lifecycle

A shopper starts a top-up with `POST /api/v1/me/wallet/topups { amountToman }`, which, in one transaction, creates the intent (locale from the request) and the first attempt and returns `{ id, redirectUrl }`; the client then navigates to the gateway. The amount MUST be an integer Toman within the active adapter's declared limits (defaulting to 1,000–100,000,000; an adapter may declare a lower ceiling, while Zarinpal stays 1,000–100,000,000); `GET /api/v1/me/wallet` reports those effective limits in `topupLimits` and the server enforces them before creating an intent. A user MAY have at most 3 open top-ups and MAY create at most 10 top-ups per hour (inferred defaults). If the provider's initiation call fails (timeout, 5xx, validation or merchant error), no redirect is consumed: the attempt is `failed`, a first-attempt intent becomes `cancelled`, and the shopper is told nothing was charged and can try again by hand. When the original gateway permits another redirect, “Continue payment” creates a new attempt, supersedes the previous one and extends the deadline. Zibal allows one issued link. If the original gateway is unavailable, continuation returns `503 payment_unavailable` without issuing a redirect.

The server-owned callback verifies once and settles in one transaction as the payments spec defines. On a verified success the settlement transaction locks the intent, creates the wallet row if missing, writes one `topup_credit` ledger entry with idempotency key `topup:<intentId>` and updates the counters, and marks the attempt and intent in the same commit. The callback then redirects to `/profile/wallet?topup=<id>` in the intent's locale; the page learns the outcome from the server (`GET /api/v1/me/wallet/topups/{id}`), shows success, "not completed" or "we couldn't confirm it yet" (also listed as Under review), then removes the query parameter. A repeated callback or refresh is a safe no-op. A callback for the current attempt that arrives after the deadline is still verified once; on success the receipt is recorded, a `late_success` case opens, nothing is credited automatically, and the shopper is told the shop will review it. A callback for a superseded or `NOK` attempt is never verified. An attempt whose verification started with no recorded outcome after its deadline gets an `unknown` case and is never re-verified automatically.

#### Scenario: Verified top-up

- **WHEN** the callback for the current attempt verifies successfully with the expected user, intent, attempt, reference and amount
- **THEN** exactly one credit is posted, the intent is `settled`, and the shopper lands on the Wallet page with a success message

#### Scenario: Duplicate or parallel callbacks

- **WHEN** the same callback is delivered twice, even concurrently
- **THEN** exactly one verification request and one credit happen, and the second delivery returns the same outcome

#### Scenario: Initiation fails

- **WHEN** the provider cannot create a payment request
- **THEN** no redirect is consumed, nothing is shown as pending for a first attempt, and the shopper sees "Couldn't start the payment. Nothing was charged. Try again."

#### Scenario: Top-up cap

- **GIVEN** a user already has 3 open top-ups
- **WHEN** they start another
- **THEN** it is refused with a clear message and no intent is created

### Requirement: Expiry of top-ups

An idempotent `expireDueIntents()` service MUST move an `open` intent past its deadline to `expired` with a conditional update, opening a `no_callback` reconciliation case for an expired intent that had a redirect and no processable callback and an `unknown` case for an unknown or crash-window attempt. It runs lazily whenever an intent is read or touched and on a one-minute tick in the existing worker process (ADR-0027). It never calls the provider.

#### Scenario: Redirected top-up with no callback

- **WHEN** a top-up was redirected and the deadline passes with no callback
- **THEN** the intent becomes `expired`, no credit is posted, and a `no_callback` case is visible for reconciliation

### Requirement: Wallet adjustments require permission and a reason

An admin MUST NOT directly overwrite a wallet balance. An admin with a dedicated wallet-adjustment permission MAY create an immutable positive or negative adjustment only with a mandatory reason. Each adjustment MUST record the admin identity, timestamp, signed amount, reason, and resulting posted balance or equivalent auditable ledger context. Adjustments MUST create ledger entries and MUST be audit logged. An adjustment MUST NOT reduce available-to-spend below zero or consume funds represented by active holds. Admin adjustment MUST NOT bypass order-payment settlement rules.

The dedicated permission is `adjust-wallets`. The reason is shown to the shopper under "Shop adjustment" (never the admin's identity), so it is written for the customer: 5 to 200 characters. Each adjustment is 1 to 100,000,000 Toman in one direction, is posted once per client `requestId` (idempotency key `adjustment:<requestId>`), takes the same wallet row lock as top-up settlement and holds, creates the wallet row lazily for a first credit, and is refused on the admin's own wallet. No notification is sent. The admin Wallets pages (list, detail, history with the adjusting admin's name, and the adjustment dialog) and their API are specified in `.specs/admin-wallets/spec.md`.

#### Scenario: Permitted adjustment is recorded

- **WHEN** an authorized admin submits an adjustment with a valid amount and reason
- **THEN** the system creates a ledger entry and audit record; the existing ledger is not overwritten

#### Scenario: Adjustment would consume held funds

- **WHEN** a negative adjustment would make available-to-spend negative or encroach on active holds
- **THEN** the adjustment is rejected and no ledger entry is created

#### Scenario: Admin lacks permission

- **WHEN** an admin without wallet-adjustment permission attempts an adjustment
- **THEN** the action is rejected server-side and no wallet value changes

### Requirement: Holds are concurrency-safe and have explicit terminal behavior

An active wallet hold is associated with one `pending_payment` order and reduces available-to-spend without reducing posted balance. Creating a hold MUST be concurrency-safe and MUST NOT reserve more than available funds. A hold is consumed exactly once by successful order settlement. When the shopper directly cancels a pending-payment order or the order expires, the hold is released atomically with that terminal transition even if a gateway result remains unknown. Admin reconciliation MUST NOT keep the customer's wallet funds held after cancellation/expiry. The unresolved payment is tracked separately. A hold MUST never be both consumed and released.

#### Scenario: Two orders compete for the same wallet funds

- **WHEN** two concurrent requests attempt to hold more than the user's available-to-spend balance
- **THEN** at most the amount available before the competing transactions can be held; no overspend occurs

#### Scenario: Hold is consumed by payment

- **WHEN** order settlement succeeds
- **THEN** the active hold converts to exactly one posted debit and cannot later be released

#### Scenario: Hold is released on expiry with an unknown provider outcome

- **WHEN** an order expires without a settled payment, whether the provider result is definitively failed or still unknown
- **THEN** the hold is released exactly once and available-to-spend increases by the released amount; any unknown payment remains a separate reconciliation case

### Requirement: Wallet refunds are full-order and idempotent

V1 supports full refunds only. An authorized admin may refund a full order amount to the user's wallet. The wallet credit MUST be linked to the source order and created at most once. The refund credit and the order's `refunded` state transition MUST commit atomically. A user MUST never be able to credit their own wallet through an unverified client request.

#### Scenario: Duplicate refund action

- **WHEN** the same wallet refund action is submitted more than once
- **THEN** only one wallet credit is posted and the order remains in one final state


### Requirement: No customer wallet cash-out in v1

V1 MUST NOT provide a customer-initiated cash-out or withdrawal action for a positive wallet balance. Wallet funds may be spent on shop orders or credited back only as part of the approved full order-refund workflow. The application MUST NOT expose a standalone bank-transfer request from wallet balance.

## API contract

All endpoints are session-scoped, answer 401 to a guest, and send `cache-control: private, no-store`.

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/me/wallet` | `{ postedBalanceToman, heldToman, availableToman, pendingTopups: [{ id, amountToman, state: waiting \| under_review, deadlineAt }], topupLimits: { minToman, maxToman } }` |
| `GET /api/v1/me/wallet/transactions?cursor=` | up to 20 posted ledger entries newest first and `nextCursor`; order debits and refunds carry `orderId` next to `orderNumber` |
| `POST /api/v1/me/wallet/topups` | `{ amountToman }` returns `{ id, redirectUrl }` |
| `POST /api/v1/me/wallet/topups/{id}/redirect` | Continue payment: a new attempt, returns `{ redirectUrl }` |
| `GET /api/v1/me/wallet/topups/{id}` | the outcome of one top-up for the return message (ownership checked) |
| `GET /api/v1/payments/callback/zarinpal` | server-owned gateway callback (`Authority`, `Status`), then 302 to the wallet page |

### Gateway switches

The first recorded top-up attempt fixes its gateway, including a failed start. Continuations and callbacks use that provider even after the operator changes the active gateway. See the payments spec for reconciliation and credential retention.
