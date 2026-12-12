# payments

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Provider-agnostic hosted payments with Zarinpal and standard Zibal IPG, server-side verification, normalized results, idempotent settlement, integer-Toman accounting, wallet-first combined checkout, and admin reconciliation for uncertain or late results.

Order deadlines, order transitions, and cancellation eligibility are defined in `.specs/orders/spec.md`. Wallet accounting is defined in `.specs/wallet/spec.md`.

## Requirements

### Requirement: Existing payments keep their original gateway

The first recorded attempt, including failed initiation, fixes the gateway for its order payment or wallet top-up. A payment with no attempt uses the active gateway on its first start. Continuations and callbacks use the original gateway after a switch or rollback. Correlation and reference uniqueness are scoped to that provider. Switching never resets amounts, deadlines, redirect counts or verification history.

- **GIVEN** an order started on Zarinpal, **WHEN** the operator switches to Zibal, **THEN** permitted continuations and eligible returns still use Zarinpal while new payments use Zibal.
- **GIVEN** an original gateway cannot verify an eligible correlated receipt because its credentials are unavailable, **WHEN** the shopper returns, **THEN** the shop opens individual reconciliation and routes the shopper to the payment’s localized result. Neither automatic settlement nor gateway fallback occurs.
- **GIVEN** the original gateway cannot start a continuation, **WHEN** the owner tries again, **THEN** the shop explains that the link could not be started, leaves the existing payment intact and consumes no redirect.

### Requirement: All gateways implement one provider contract or explicitly declare unsupported capabilities

All gateway interactions MUST go through the internal provider contract defined by the accepted payment-provider ADR. Route handlers, order services, wallet services, and frontend components MUST NOT call a vendor API directly. One gateway is configured for new payments.

The provider contract MUST cover hosted-payment initiation, callback parsing/handling, and server-side verification. Provider adapters MUST return a normalized application result and MUST keep vendor-specific status codes, payload shapes, amount units, authority/reference formats, and error bodies within the adapter boundary. Each adapter MUST explicitly declare which optional capabilities it supports, whether the provider itself invalidates a previously issued hosted-payment authority. Zarinpal cannot invalidate an authority (in its sandbox an older and a newer authority for the same intent were both payable), so v1 enforces latest-authority-wins **locally**: every new shopper-initiated redirect creates a new authority and marks the previous attempt `superseded`, only the most recently issued authority may be verified or settle, and a payment made on a superseded authority is never verified (see the callback requirement below). Standard Zibal IPG permits one issued link per intent because safe replacement and reuse are unconfirmed. Each adapter MUST document the fallback when its stale authorities could still capture money. An unsupported operation MUST return a normalized `unsupported` result or use an explicitly specified application fallback; it MUST NOT fake success or silently skip required verification. Manual refunds in v1 occur outside the application and do not require a provider refund capability.

Normalized outcomes MUST distinguish at least: `succeeded` (server-verified), `failed` (definitively failed), `cancelled` (definitively cancelled), `pending` (provider confirms still in progress), `unknown` (evidence is insufficient), and `unsupported` (the adapter cannot perform a requested optional capability). Results MUST include the internal payment/attempt identifier, provider identifier, applicable provider reference(s), expected/verified amount in integer Toman where known, and a safe diagnostic code. Never expose or persist raw secrets or unnecessary raw provider payloads. Only a verified `succeeded` result with matching payment identity and amount can settle an order or credit a wallet.

#### Scenario: Checkout starts a Zarinpal payment

- **WHEN** the application initiates a v1 hosted payment
- **THEN** it calls the provider contract and receives a normalized initiation result and redirect URL; no route or client component calls Zarinpal directly

#### Scenario: Another provider lacks an optional capability

- **WHEN** a future adapter does not support an optional provider operation
- **THEN** it declares the unsupported capability and the application uses an explicitly documented fallback or returns a normalized unsupported result without bypassing required verification

### Requirement: Zarinpal uses hosted redirect, callback, then server verification

For v1, the application MUST create a Zarinpal payment request server-side, persist the returned authority/reference with the payment attempt, and redirect the browser to the hosted Zarinpal checkout using the returned redirect URL. The request MUST include the configured server-owned callback URL. When Zarinpal redirects the shopper back to that callback, the server MUST treat callback query parameters only as a correlation/result signal and MUST make a server-to-server verification API call before marking the order paid or crediting a wallet.

The callback MUST correlate to the payment intent and its specific payment attempt and expected amount. The verified provider result MUST match the expected order/top-up identity, current authority/reference and amount. The browser's reported status alone MUST never prove payment. A Zarinpal response that definitively reports failure is normalized to `failed`; a response that is ambiguous or cannot be safely matched is normalized to `unknown` and routed to reconciliation. The shopper may initiate up to three redirects per order or wallet top-up. Every shopper-initiated redirect, including the first, extends the relevant payment deadline by 10 minutes: after n redirects the deadline is the creation time plus 15 minutes plus 10 minutes times n, at most 45 minutes (this is the single shared rule for orders and wallet top-ups; the Orders effort confirms it for orders). There MUST be no automatic provider-call retries and no automatic payment-status polling. For a current payment attempt, the first processable callback triggers exactly one server-side verification request. When a new authority is created, the previous attempt is marked `superseded` locally and MUST NOT be settled. A callback for a superseded authority is recorded/handled idempotently as stale, MUST NOT be verified and MUST NOT settle the payment intent; if its status reports success a reconciliation case (`superseded_success`) is opened and the shopper is told the link was replaced and any charge is returned automatically. A `NOK` callback marks its attempt `failed`, final and unverified; a later OK on the same authority is handled like a superseded one. A callback for the current attempt that arrives after the payment deadline is verified once; a verified success opens a `late_success` case and never settles or credits automatically. An attempt whose verification started without a recorded outcome after its deadline is given an `unknown` case and is never re-verified automatically. Duplicate callbacks for an already-processed attempt MUST be answered idempotently and MUST NOT trigger another verification request. An ambiguous response goes to manual reconciliation and is not verified again by an automated or admin-triggered provider API call.

#### Scenario: Shopper returns with a successful-looking callback

- **WHEN** the browser returns with a provider status that appears successful
- **THEN** the server verifies the transaction with Zarinpal, matches the expected reference and amount, and only then returns normalized `succeeded`; the order remains unpaid until settlement commits

#### Scenario: Verification is ambiguous

- **WHEN** callback verification returns an inconclusive response or cannot be matched safely
- **THEN** the result is recorded as `unknown`, the order is not marked paid, and the case is made visible for manual reconciliation; the application does not automatically retry verification

### Requirement: Zarinpal request, verification and result mapping

The Zarinpal adapter MUST use the Rial path: it sends `amount` as integer Toman times 10 on both the payment request and the verify call, with no `currency` field, and it declares `minAmountToman = 1,000` and `maxAmountToman = 100,000,000`, which the server enforces for top-ups (these are not shop settings). Every payment request MUST send `metadata.auto_verify: false` so the application's single server-side verification is the only finalization. HTTP calls use a 10-second timeout (`NUXT_ZARINPAL_TIMEOUT_MS`) and are never retried automatically. The merchant id (`NUXT_ZARINPAL_MERCHANT_ID`) is server-only and MUST NOT be logged, audited or exposed; the adapter MUST NOT store `card_pan` or `card_hash`, only the provider reference (`ref_id`) and a safe response code. The sandbox host is selected only by the explicit `NUXT_ZARINPAL_SANDBOX` flag, which production configuration MUST refuse. The callback URL is built from `NUXT_PUBLIC_SITE_URL`, never from the Host header.

Each callback triggers exactly one verify request, whose result maps to the normalized outcomes: code `100` with user, intent, current attempt, amount and `ref_id` matching is `succeeded`; `101` is `unknown` (it can only mean something else finalized the payment, so it never credits) and opens an `unknown` case; `-50` (amount mismatch) is `unknown` with an `amount_mismatch` case; `-51`, `-54` and `Status=NOK` are `failed`; every other code, a timeout, a 5xx or an unreadable body is `unknown` with an `unknown` case and no retry. If the provider's request call fails, no authority exists and no redirect is consumed.

#### Scenario: Verify returns already-verified

- **WHEN** the single verify for a current attempt returns code 101
- **THEN** no credit or settlement happens and an `unknown` reconciliation case opens

#### Scenario: Amount mismatch

- **WHEN** verify reports that the paid amount differs from the expected one
- **THEN** the result is `unknown` with an `amount_mismatch` case and nothing is credited

#### Scenario: Payment on a superseded authority

- **GIVEN** a shopper started a second redirect and then paid on the first authority
- **WHEN** the callback for the first authority arrives
- **THEN** it is recorded, not verified, and a `superseded_success` case opens if the status says OK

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

### Requirement: Wallet top-ups use the provider contract and the shared redirect policy

Wallet top-ups MUST use the same provider interface. A user MAY have multiple pending or unknown top-up intents simultaneously; each intent has its own amount, deadline, redirect count, current authority, provider references, and reconciliation case. The wallet UI MUST prominently show pending/unknown top-ups to discourage accidental duplicate requests; intents MUST NOT be merged. Wallet credit MUST be written only after a server-verified successful result matches the expected user, payment intent, current payment attempt, provider reference, and amount. Failed, cancelled, expired, unknown, superseded, or duplicate outcomes MUST NOT create wallet credit automatically. A unique provider reference plus an idempotent transaction MUST prevent duplicate credits. A new top-up attempt starts with a 15-minute deadline; the shopper may initiate at most three redirects for that top-up, with each new redirect extending the deadline by 10 minutes. The latest authority supersedes the previous authority. No automatic verification retries or status polling are performed. When a top-up expires without a verified success, it receives no automatic wallet credit and any unknown outcome remains visible in manual reconciliation. If an authorized admin later confirms from authoritative provider-portal evidence that the top-up was received, the admin MAY resolve the case by posting exactly one wallet credit linked to that top-up, user, provider reference, and confirmed actual amount. If the actual received amount differs from the requested amount, the admin MUST explicitly confirm the actual received amount and record the mismatch reason; the ledger credits exactly that confirmed actual amount, not the requested amount by assumption. The credit MUST be an immutable ledger entry and MUST be committed atomically with the reconciliation resolution and audit event. Duplicate admin submissions MUST NOT credit the wallet twice. A browser return or unknown callback alone MUST never authorize the credit. The resolution, evidence/reference, reason, actor, and amount are audited; the system MUST NOT silently select or assume an amount.

### Requirement: Order payment flow

The order surfaces and endpoints (first redirect after the order commits, continue payment, shopper cancel, the result page and its outcomes) are specified in `.specs/checkout/spec.md`. The callback route `GET /api/v1/payments/callback/{provider}` handles order authorities with the same classify → single verify → settle steps as top-ups and redirects to `/checkout/result/{orderId}`. Settlement, under the intent lock, of a verified on-time success with matching intent, current attempt, amount and an unused reference commits once: hold consumed into one `order_debit` ledger entry, discount reservation consumed, order → `paid` with `paid_at` (history actor `system`), attempt succeeded, and the paid notification rows. `expireDueIntents()` covers order intents, one transaction per order: intent and order → `expired`, current attempt → `superseded`, hold and reservation released, `no_callback`/`unknown` case as for top-ups; `openExpiryCase` takes the intent kind instead of hard-coding `wallet_topup`.

### Requirement: Combined order payment applies spendable wallet funds first

The system MUST apply the order owner's available-to-spend wallet amount first, up to the order payable total. If it covers the total, the order MUST settle immediately from the wallet alone without a gateway redirect; the order creation, single wallet debit, any discount redemption, state history, and logical notification/outbox entries MUST commit atomically. Otherwise, the gateway is asked only for the remainder. For example, for a 2,000,000-Toman order with 500,000 Toman available to spend, 500,000 Toman is held and the gateway amount is 1,500,000 Toman.

Before the first gateway redirect, the wallet contribution MUST be held against the order. A hold reduces available-to-spend balance but does not change posted balance. It MUST be protected by a database transaction or equivalent concurrency-safe mechanism so concurrent orders cannot over-reserve funds. A pending order reuses its existing hold; it MUST NOT create duplicate holds. A definitive failed or cancelled gateway attempt leaves the order `pending_payment` and leaves the hold active while the order remains pending. On successful verified settlement, the held amount becomes one wallet debit atomically with the order's `paid` transition.

When the shopper directly cancels a `pending_payment` order, or its deadline expires, release an active wallet hold atomically with the terminal order transition even if an external payment outcome remains unknown. Expiry/cancellation MUST NOT keep the user's funds held while awaiting admin reconciliation. If the outcome is uncertain, preserve the reconciliation case separately, but release the hold. No automatic verification retries/polling are performed in v1.

#### Scenario: Wallet covers the complete payable total

- **GIVEN** the shopper's available-to-spend wallet balance is greater than or equal to the complete server-calculated payable total
- **WHEN** the authenticated shopper confirms checkout
- **THEN** the order is created and immediately marked `paid` with one atomic wallet debit and any discount redemption; no gateway payment attempt or redirect is created

#### Scenario: New Zarinpal authority supersedes the previous authority

- **GIVEN** an order has a current Zarinpal authority
- **WHEN** the shopper explicitly starts another allowed redirect for the same pending order
- **THEN** a new authority is persisted, the prior attempt is marked `superseded`, the new attempt is the only current authority, and a callback for the prior authority cannot settle the order

#### Scenario: Wallet and gateway are combined

- **WHEN** a 2,000,000-Toman order is paid with 500,000 Toman available to spend
- **THEN** 500,000 Toman is held for this order and Zarinpal is asked to collect 1,500,000 Toman

#### Scenario: Concurrent order cannot reuse held funds

- **WHEN** 500,000 Toman is held for one pending order and another tab attempts a 200,000-Toman order
- **THEN** the held 500,000 Toman is excluded from the second order's spendable amount

#### Scenario: Verified settlement succeeds

- **WHEN** the gateway verifies the remaining amount and the order is still eligible for settlement
- **THEN** one wallet debit and the order's `paid` transition are committed exactly once

### Requirement: Redirected attempts without a callback are reconciled on terminal expiry/cancellation

If a payment redirect was created but no processable callback/result is recorded by the time the order expires or is directly cancelled, the system MUST create or retain a reconciliation case for that attempt. The order MUST still become terminal and release its active wallet hold and unused discount reservation. The reconciliation case does not reserve funds or redemption capacity. If authoritative evidence later confirms that the provider received money for an expired/cancelled order, the admin MUST record a manual external refund of the actual amount received by the gateway. The order remains terminal and MUST NOT reopen or fulfill; released wallet holds and discount reservations MUST NOT be recreated.

#### Scenario: Redirected payment has no callback by expiry

- **GIVEN** a shopper has been redirected to the gateway but no processable callback has been recorded
- **WHEN** the pending order reaches its deadline or the shopper directly cancels it
- **THEN** the order becomes terminal, the active wallet hold and unused discount reservation are released, and an admin reconciliation case remains visible without holding customer funds

### Requirement: Uncertain, superseded, duplicate, and late payment results enter manual reconciliation

A callback that produces `unknown`, a verified success received after the payment deadline or after order cancellation/expiry, an unexpected success for a superseded authority, or a second verified successful receipt after the order has already settled MUST be recorded against the payment attempt and surfaced in an admin reconciliation queue. A repeated callback for the same provider transaction is an idempotent no-op after provider transaction/reference matching. A distinct second successful gateway transaction is an overpayment: it MUST NOT cause another order settlement, wallet debit, discount redemption, or fulfillment; an authorized admin MUST arrange and record a manual external return of the actual extra gateway-received amount, with evidence and transfer reference. This does not change the state of the original paid order. Such results MUST NOT be discarded, treated as a normal duplicate without matching, or automatically cause fulfillment or a second settlement. The admin's resolution MUST be audited. Wallet holds and discount reservations exist only while the order remains `pending_payment`; when the shopper cancels that pending order or it expires, active holds and reservations MUST be released atomically regardless of an unresolved provider result. An unresolved reconciliation case remains separate from the released hold/reservation. A late verified gateway receipt for an expired/cancelled order does not automatically reopen/fulfill the order. After confirming receipt from authoritative provider evidence, an authorized admin MUST arrange and record an external refund of the actual amount received by the gateway, using the approved card/IBAN refund destination workflow. For combined wallet/gateway checkout, do not refund the full order total unless that full amount was actually received by the gateway; the wallet hold has already been released and MUST NOT be debited again. This is a reconciliation-only return of an orphaned gateway payment, not a general partial-refund capability. Reconciliation is manual: an authorized admin inspects the provider's merchant portal or other authoritative evidence and records the observed outcome, evidence/reference, decision, and reason in the app. The app MUST NOT call the provider verification endpoint again during reconciliation in v1. No automatic retry or polling is allowed.

**Orders are never verified late (Orders effort, confirmed 2026-10-24).** When an order expires or its owner cancels it, the current attempt is marked `superseded` in the same transaction. A later order callback, or one that arrives at or after the deadline before expiry has run, is recorded and **not verified**: Zarinpal returns an unverified payment to the payer automatically. An `OK` status opens a `superseded_success` case for admin visibility, and the result page tells the shopper "This order had ended, so the payment wasn't taken. The bank returns any charge automatically." A verification claimed before the deadline still completes within the 120 s grace, so an order `late_success` case arises only in that window. Wallet top-ups keep the verify-once-then-`late_success` rule.

#### Scenario: Callback arrives after an order ended

- **GIVEN** an order expired with a redirected attempt
- **WHEN** the shopper's browser returns with `Status=OK` for that authority
- **THEN** no verification call is made, a `superseded_success` case is opened, the order stays `expired`, and the result page shows the ended outcome

#### Scenario: Late verified payment arrives for a terminal order

- **WHEN** a verification claimed before the deadline succeeds after the order became `expired` or `cancelled` (the grace window)
- **THEN** the successful receipt is persisted and flagged for admin reconciliation; the order does not become `paid` or trigger fulfillment, and after external receipt is confirmed the admin records the completed manual return of the actual gateway-received amount

#### Scenario: Merchant portal confirms an expired wallet top-up was paid

- **GIVEN** an expired or unknown wallet top-up has an open reconciliation case
- **WHEN** an authorized admin confirms from the provider portal that the expected amount was received and resolves the case as wallet credit
- **THEN** exactly one wallet ledger credit linked to the top-up is posted atomically with the audited resolution; repeated resolution cannot create a second credit

#### Scenario: Merchant confirms a late top-up with a different received amount

- **GIVEN** an expired or unknown top-up has an open reconciliation case
- **WHEN** an authorized admin confirms authoritative evidence of a received amount that differs from the requested amount and explicitly confirms that actual amount with a reason
- **THEN** exactly one immutable ledger credit is posted for the confirmed actual received amount; the mismatch, evidence/reference, actor, and reason are audited, and a repeat action cannot credit the wallet again

#### Scenario: A second distinct successful gateway charge arrives after order settlement

- **GIVEN** an order is already paid and a second distinct successful provider transaction is established by authoritative evidence
- **WHEN** the second receipt is recorded
- **THEN** no second order settlement, wallet debit, discount redemption, or fulfillment occurs; an overpayment case is opened and an authorized admin records a manual return of the actual extra amount without changing the original order's state

### Requirement: Reconciliation resolutions by subject

The admin surface is `.specs/admin-payment-reconciliation/spec.md`. A **top-up** case resolves only as **Credit wallet** (`wallet_credit`, one `late_topup_credit` ledger entry with idempotency key `reconciliation:<caseId>`) or **No money received**; there is no manual return for a top-up. An **order** case resolves only as **Return to customer** (`manual_return`, which needs a shopper-supplied destination, a confirmed amount, an external transfer reference and a transfer date) or **No money received**; an order case is never settled. A case MUST NOT be resolved while its subject is still live (order `pending_payment`, top-up `open`). Zarinpal’s `no_callback` and `superseded_success` cases are eligible for bulk dismissal because it returns unverified payments automatically. Uncertain standard Zibal IPG receipts require individual review with merchant evidence. Every resolution records an evidence reference and an internal reason; reconciliation never calls the provider.

### Requirement: Refunds are full-order and admin-controlled in v1

The refund flow (method choice, the shopper's destination form, encryption, reveal and completion) is specified in `.specs/refunds/spec.md`.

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
- Persist every user-initiated payment attempt before redirecting so authority/reference, expected Toman amount, provider, redirect sequence, current/superseded state, extended deadline, and callback correlation key exist before a callback arrives.
- Use database constraints and transactions for callback idempotency, wallet-ledger writes, wallet holds, discount reservations, redirect caps, deadline extensions, latest-authority replacement, and order state transitions.
- Do not add providers beyond Zarinpal and Zibal, provider refund APIs, automatic verification retry loops, or background payment-status polling in v1.
- Enforce at most three Zarinpal redirects or one Zibal redirect per order or wallet top-up. Add 10 minutes to the server-side deadline for each issued redirect. For Zarinpal, only the latest authority is valid; a new redirect marks the previous attempt superseded. No automated provider verification retry is allowed.
- For an `unknown`, late, superseded-but-reported-successful, duplicate success, or overpayment result, an authorized admin inspects authoritative provider evidence outside the app and records the decision/evidence in the reconciliation workflow. For a merchant-confirmed late top-up, the admin may post one linked wallet credit; for a verified payment received for an expired/cancelled order, the admin records the manual external refund of the actual gateway-received amount. Neither operation reopens the original order or reruns settlement. The app must not call the provider verification endpoint again during reconciliation.


### Requirement: Ordinary refunds and reconciliation-only returns are distinct

Ordinary in-app full refunds are available only for orders cancelled before shipment. The application MUST NOT provide an ordinary refund transition or refund action for `shipped` or `delivered` orders. Damage/replacement/support cases after shipment/delivery are handled outside the application in v1. This does not prohibit a reconciliation-only external return of money actually received by the gateway for a terminal expired/cancelled order, or return of a distinct duplicate gateway charge. Reconciliation-only returns are limited to the actual gateway-received amount, MUST NOT reopen/fulfill an order, and MUST NOT re-debit a released wallet contribution or transition the original order to `refunded`.

