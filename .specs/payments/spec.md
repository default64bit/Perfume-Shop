# payments

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Provider-agnostic hosted payments with Zarinpal as the only v1 gateway adapter, server-side verification, normalized results, idempotent settlement, integer-Toman accounting, wallet-first combined checkout, and admin reconciliation for uncertain or late results. The provider interface is an architectural extension point; adding additional providers is not part of v1.

Order deadlines, order transitions, and cancellation eligibility are defined in `.specs/orders/spec.md`. Wallet accounting is defined in `.specs/wallet/spec.md`.

## Requirements

### Requirement: All gateways implement one provider contract or explicitly declare unsupported capabilities

All gateway interactions MUST go through the internal provider contract defined by the accepted payment-provider ADR. Route handlers, order services, wallet services, and frontend components MUST NOT call a vendor API directly. Zarinpal is the only v1 adapter.

The provider contract MUST cover hosted-payment initiation, callback parsing/handling, and server-side verification. Provider adapters MUST return a normalized application result and MUST keep vendor-specific status codes, payload shapes, amount units, authority/reference formats, and error bodies within the adapter boundary. Each adapter MUST explicitly declare which optional capabilities it supports. An unsupported operation MUST return a normalized `unsupported` result or use an explicitly specified application fallback; it MUST NOT fake success or silently skip required verification. Manual refunds in v1 occur outside the application and do not require a provider refund capability.

Normalized outcomes MUST distinguish at least: `succeeded` (server-verified), `failed` (definitively failed), `cancelled` (definitively cancelled), `pending` (provider confirms still in progress), `unknown` (evidence is insufficient), and `unsupported` (the adapter cannot perform a requested optional capability). Results MUST include the internal payment/attempt identifier, provider identifier, applicable provider reference(s), expected/verified amount in integer Toman where known, and a safe diagnostic code. Never expose or persist raw secrets or unnecessary raw provider payloads. Only a verified `succeeded` result with matching payment identity and amount can settle an order or credit a wallet.

#### Scenario: Checkout starts a Zarinpal payment

- **WHEN** the application initiates a v1 hosted payment
- **THEN** it calls the provider contract and receives a normalized initiation result and redirect URL; no route or client component calls Zarinpal directly

#### Scenario: Another provider lacks an optional capability

- **WHEN** a future adapter does not support an optional provider operation
- **THEN** it declares the unsupported capability and the application uses an explicitly documented fallback or returns a normalized unsupported result without bypassing required verification

### Requirement: Zarinpal uses hosted redirect, callback, then server verification

For v1, the application MUST create a Zarinpal payment request server-side, persist the returned authority/reference with the payment attempt, and redirect the browser to the hosted Zarinpal checkout using the returned redirect URL. The request MUST include the configured server-owned callback URL. When Zarinpal redirects the shopper back to that callback, the server MUST treat callback query parameters only as a correlation/result signal and MUST make a server-to-server verification API call before marking the order paid or crediting a wallet.

The callback MUST correlate to the payment attempt and expected amount. The verified provider result MUST match the expected order or wallet-charge identity and amount. The browser's reported status alone MUST never prove payment. A Zarinpal response that definitively reports failure is normalized to `failed`; a response that is ambiguous or cannot be safely matched is normalized to `unknown` and routed to reconciliation. The shopper may initiate up to three redirects per order. Each newly initiated redirect extends the order's payment deadline by 10 minutes. There MUST be no automatic provider-call retries and no automatic payment-status polling. For a payment attempt, the first processable callback triggers exactly one server-side verification request. Duplicate callbacks for an already-processed attempt MUST be answered idempotently and MUST NOT trigger another verification request. An ambiguous response goes to manual reconciliation and is not verified again by an automated or admin-triggered provider API call.

#### Scenario: Shopper returns with a successful-looking callback

- **WHEN** the browser returns with a provider status that appears successful
- **THEN** the server verifies the transaction with Zarinpal, matches the expected reference and amount, and only then returns normalized `succeeded`; the order remains unpaid until settlement commits

#### Scenario: Verification is ambiguous

- **WHEN** callback verification returns an inconclusive response or cannot be matched safely
- **THEN** the result is recorded as `unknown`, the order is not marked paid, and the case is made visible for manual reconciliation; the application does not automatically retry verification

### Requirement: Provider callbacks and settlement are idempotent

Handling the same callback more than once MUST NOT debit a wallet twice, credit a wallet twice, create multiple successful redemptions, or transition/fulfill an order more than once. Provider-reference uniqueness and database transactions MUST protect this invariant. A provider response that says the transaction was already verified may be treated as a duplicate only after it is matched to the previously recorded attempt/payment. Zarinpal-specific codes remain inside the adapter.

#### Scenario: Duplicate order-payment callback

- **WHEN** the provider callback for an already-settled order payment is received again
- **THEN** the handler returns a safe duplicate outcome and makes no second ledger or order-state change

#### Scenario: Duplicate wallet-top-up callback

- **WHEN** the callback for an already-credited wallet top-up is received again
- **THEN** the wallet receives no second credit

### Requirement: Money is stored in integer Toman and converted only at provider boundaries

All application money values MUST be integer Toman. Each provider adapter MUST convert Toman to the provider's required unit when initiating payment and MUST use a consistent conversion when verifying it. The original Toman amount MUST be persisted with the payment attempt. Client-provided totals MUST NOT be used as payment amounts.

#### Scenario: Payment is requested and verified

- **WHEN** an amount is sent to Zarinpal and later verified
- **THEN** both operations use the same persisted order/wallet amount and the adapter consistently converts provider units at the boundary

### Requirement: Provider credentials remain server-only

Zarinpal merchant credentials and other provider secrets MUST be supplied through server-only runtime configuration. They MUST NOT appear in public runtime config, client bundles, source control, or logs. Callback URLs MUST be built from validated deployment configuration, not from an untrusted Host header.

### Requirement: Hosted checkout never handles card authentication data

V1 MUST redirect the shopper to the provider's hosted checkout. Card number, CVV, and card-authentication data entered for the gateway payment MUST be collected by Zarinpal hosted checkout and MUST NOT pass through Nitro routes or be persisted by the shop. This restriction does not prohibit collecting a card number solely as a refund payout destination in the authenticated refund workflow; that value is sensitive financial data and is governed by the refund destination storage controls below. The app MUST never request or store CVV, PIN, expiry/authentication codes, or other card-authentication data for a refund transfer. Embedded/iframe payment MUST NOT be added without a separate security review.

### Requirement: Wallet top-ups use the provider contract

Wallet top-ups MUST use the same provider interface. Wallet credit MUST be written only after a server-verified successful result matches the expected user, payment attempt, provider reference, and amount. Failed, cancelled, or unknown outcomes MUST NOT create wallet credit. A unique provider reference plus an idempotent transaction MUST prevent duplicate credits.

### Requirement: Combined order payment applies spendable wallet funds first

The system MUST apply the order owner's available-to-spend wallet amount first, up to the order payable total. If it covers the total, the order may be settled without a gateway redirect. Otherwise, the gateway is asked only for the remainder. For example, for a 2,000,000-Toman order with 500,000 Toman available to spend, 500,000 Toman is held and the gateway amount is 1,500,000 Toman.

Before gateway redirect, the wallet contribution MUST be held against the order. A hold reduces available-to-spend balance but does not change posted balance. It MUST be protected by a database transaction or equivalent concurrency-safe mechanism so concurrent orders cannot over-reserve funds. A pending order reuses its existing hold; it MUST NOT create duplicate holds. A definitive failed or cancelled gateway result leaves the order `pending_payment` until it is paid, cancelled, or expired and leaves the hold in place while that order remains pending. On successful verified settlement, the held amount becomes one wallet debit atomically with the order's `paid` transition.

When the order reaches `expired` or is cancelled, release an active wallet hold atomically with the terminal order transition only when the provider result is not uncertain. If the result is `unknown`, keep the hold and the related discount reservation (if any) until manual reconciliation resolves the case. No automatic verification retries/polling are performed in v1.

#### Scenario: Wallet and gateway are combined

- **WHEN** a 2,000,000-Toman order is paid with 500,000 Toman available to spend
- **THEN** 500,000 Toman is held for this order and Zarinpal is asked to collect 1,500,000 Toman

#### Scenario: Concurrent order cannot reuse held funds

- **WHEN** 500,000 Toman is held for one pending order and another tab attempts a 200,000-Toman order
- **THEN** the held 500,000 Toman is excluded from the second order's spendable amount

#### Scenario: Verified settlement succeeds

- **WHEN** the gateway verifies the remaining amount and the order is still eligible for settlement
- **THEN** one wallet debit and the order's `paid` transition are committed exactly once

### Requirement: Uncertain and late payment results enter manual reconciliation

A callback that produces `unknown`, or a verified success received after the payment deadline or after order cancellation/expiry, MUST be recorded against the payment attempt and surfaced in an admin reconciliation queue. It MUST NOT be discarded, treated as a normal duplicate without matching, or automatically cause fulfillment of an expired/cancelled order. The admin's resolution MUST be audited. Active wallet holds and discount reservations remain held while the financial outcome is uncertain. Reconciliation is manual: an authorized admin inspects the provider's merchant portal or other authoritative evidence and records the observed outcome, evidence/reference, decision, and reason in the app. The app MUST NOT call the provider verification endpoint again during reconciliation in v1. No automatic retry or polling is allowed.

#### Scenario: Late verified payment arrives

- **WHEN** Zarinpal verification succeeds after the order is `expired` or `cancelled`
- **THEN** the successful receipt is persisted and flagged for admin reconciliation; the order does not automatically become `paid` or trigger fulfillment

### Requirement: Refunds are full-order and admin-controlled in v1

V1 supports full refunds only; partial refunds are out of scope. Refunds are initiated and completed by an authorized admin. The refund destination may be the user's wallet or a bank card/IBAN provided by the user for the transfer. For a wallet refund, one credit ledger entry MUST be created exactly once. For an external bank transfer, the admin performs the transfer manually outside the application and then records completion and an external transaction/reference identifier. The order MUST NOT transition to `refunded` until the transfer is confirmed completed. No provider-specific refund API is required in v1.

There is no separate refund state machine in v1. The order's existing lifecycle states are used: after approval/cancellation, the order remains in its current state while an external refund is being carried out; when the full refund is completed and recorded, the order transitions to `refunded`. The refund destination type, completion timestamp, amount, admin actor, and reference/audit details MUST be recorded. The user provides either a card number or Iranian IBAN/Sheba destination only after a refund is approved; no destination is required on an initial cancellation request. A card number or IBAN/Sheba is sensitive financial data: encrypt the full value at rest using server-side field encryption/key management, restrict full-value reads to admins with `view-refund-destinations`, audit every read without copying the full value into the audit event, and never place it in application logs, analytics, error reports, URLs, or general audit payloads. Retain the encrypted destination with the order/refund record for future operational reference; do not automatically mask/delete it after completion in v1. The app MUST NOT collect CVV, PIN, expiry/authentication codes, or gateway card-authentication data for a refund.

#### Scenario: Admin issues a wallet refund

- **WHEN** an admin with refund permission completes a full wallet refund
- **THEN** one wallet credit and the order's `refunded` transition commit atomically, and duplicate submissions cannot credit the wallet twice

#### Scenario: Admin performs an external bank transfer

- **WHEN** an admin transfers the full refund manually outside the app and records successful completion with a reference
- **THEN** the order transitions to `refunded` and the refund details are auditable without logging the full destination

#### Scenario: Refund has not been transferred yet

- **WHEN** an admin approves a refund but has not completed the wallet credit or external transfer
- **THEN** the order MUST NOT be marked `refunded`

## Implementation notes

- Keep provider-specific request/response contracts inside adapters under the server payment integration area defined by the architecture.
- Persist each user-initiated payment attempt before redirecting so the authority/reference, expected Toman amount, provider, redirect count, extended deadline, and callback correlation key exist before any callback arrives.
- Use database constraints and transactions for callback idempotency, wallet-ledger writes, wallet holds, discount reservations, redirect caps, deadline extensions, and order state transitions.
- Do not add additional provider integrations, provider refund APIs, automatic verification retry loops, or background payment-status polling in v1.
- Enforce at most three shopper-initiated redirects per order and add 10 minutes to the server-side deadline for each new redirect. No automated provider verification retry is allowed.
- For an `unknown` result, an authorized admin inspects authoritative provider evidence outside the app and records the decision/evidence in the reconciliation workflow. The app must not call the provider verification endpoint again during reconciliation.
