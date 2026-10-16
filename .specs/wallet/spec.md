# wallet

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

A ledger-backed Toman wallet for authenticated users. Wallets support provider-verified top-ups, wallet-first order payment, held funds for pending orders, full refunds, transaction history, and audited admin corrections.

## Requirements

### Requirement: A user can view their own wallet balances

A logged-in user MUST be able to view three separate values: posted balance, held funds, and available to spend. `Available to spend` MUST equal posted balance minus active holds. A hold MUST NOT be presented as a posted debit. A user MUST only access their own wallet and wallet transaction history; the server MUST enforce ownership regardless of client-supplied IDs.

#### Scenario: Wallet has held funds

- **WHEN** the posted balance is 500,000 Toman and 200,000 Toman is held for pending orders
- **THEN** posted balance shows 500,000, held funds shows 200,000, and available to spend shows 300,000

### Requirement: Wallet transaction history is auditable

The wallet history MUST show posted top-ups, order debits, wallet refunds, and admin adjustments with amount, direction, reason/type, timestamp, and associated order/payment or admin reference when applicable. Holds may be shown as a separate pending reservation/history item but MUST NOT be recorded as a posted credit/debit. Ledger entries MUST be immutable; corrections use compensating entries rather than editing or deleting historical entries.

### Requirement: Wallet top-ups are provider-verified

A logged-in user MUST be able to request a wallet top-up through the payment provider interface in `.specs/payments/spec.md`. Multiple independent top-up intents may be pending or unresolved simultaneously. The wallet UI MUST prominently display each pending/unknown top-up with its amount and state; creating a new top-up does not reuse or merge another intent. The amount MUST be a positive integer Toman and MUST satisfy provider-specific limitations. There are no shop-configured minimum or maximum top-up settings in v1. Each top-up intent has a 15-minute initial deadline; each new shopper-initiated redirect extends it by 10 minutes up to three redirects, and the newest authority supersedes the previous one. A wallet credit MUST be posted automatically only after a server-verified successful gateway result matches the expected user, payment intent, current attempt, provider reference, and amount. Failed, cancelled, expired, unknown, superseded, or duplicate callbacks MUST NOT automatically post a credit. No-callback/unknown outcomes remain visible for manual reconciliation and never create a credit based only on a browser return. If an authorized admin later confirms from authoritative merchant-portal evidence that a late top-up was received, the admin MAY resolve the case by creating exactly one audited immutable wallet credit linked to the original top-up, user, provider reference and confirmed amount. This human-approved credit MUST be idempotent. If the actual received amount differs from the requested amount, an authorized admin must explicitly confirm the actual received amount and record a mismatch reason before resolving the case. The system credits exactly that confirmed actual amount once through an immutable ledger entry linked to the original top-up and provider reference; the amount, evidence/reference, actor, reason, and outcome are audited. Never silently credit the requested amount or infer a received amount.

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

### Requirement: Wallet adjustments require permission and a reason

An admin MUST NOT directly overwrite a wallet balance. An admin with a dedicated wallet-adjustment permission MAY create an immutable positive or negative adjustment only with a mandatory reason. Each adjustment MUST record the admin identity, timestamp, signed amount, reason, and resulting posted balance or equivalent auditable ledger context. Adjustments MUST create ledger entries and MUST be audit logged. An adjustment MUST NOT reduce available-to-spend below zero or consume funds represented by active holds. Admin adjustment MUST NOT bypass order-payment settlement rules.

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
