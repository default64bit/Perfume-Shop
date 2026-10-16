# payments

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Payment-provider abstraction, v1 Zarinpal verification, idempotency, currency consistency, server-only secrets, hosted checkout, wallet charging, and combined wallet-plus-gateway order payment. Order deadlines and order states are specified in `.specs/orders/spec.md`.

## Requirements

### Requirement: Payment provider interface

All gateway calls MUST go through an internal `PaymentProvider` interface (`createPayment`, `verifyPayment`, `handleCallback`). Route handlers and frontend components MUST NOT call Zarinpal's API directly. Zarinpal is the only v1 implementation; the interface prevents provider-specific behavior from leaking across checkout, wallet, and order code.

#### Scenario: Checkout starts a payment

- **WHEN** checkout creates, verifies, or handles a gateway callback
- **THEN** it uses `PaymentProvider` rather than calling Zarinpal from a handler or component

### Requirement: Server-side payment verification

A gateway redirect or client-supplied status MUST NOT prove payment. The server MUST verify each payment with the provider and MUST match the verified transaction to the expected order/wallet charge and amount before applying it.

#### Scenario: Shopper returns from the gateway

- **WHEN** the browser returns with `Status=OK`
- **THEN** the order is not treated as paid until server-to-server verification succeeds and the verified amount matches the expected amount

### Requirement: Idempotent gateway callbacks

Callback handling and payment settlement MUST be idempotent. A duplicate callback, repeated verification, or provider response indicating an already-verified transaction MUST NOT debit a wallet twice, add wallet credit twice, or transition/fulfill an order twice. The provider's duplicate-verification response (including Zarinpal code `101` where applicable) MUST be treated as an already-processed case only after the transaction is matched to the previously recorded payment.

#### Scenario: Duplicate order-payment callback

- **WHEN** the provider callback for an already-settled order payment is received again
- **THEN** the handler returns a safe duplicate outcome and makes no second ledger or order-state change

#### Scenario: Duplicate wallet-charge callback

- **WHEN** a previously verified wallet charge callback is received again
- **THEN** the wallet balance is not increased a second time

### Requirement: Consistent currency unit

The application MUST store and calculate money in integer Toman units, consistent with `CONTEXT.md`. The Zarinpal adapter MUST convert to the provider's required unit at the integration boundary, and the exact conversion MUST be applied consistently for both payment request and verification. The provider amount MUST be derived from server-calculated order totals, never from client input.

#### Scenario: Payment is requested and verified

- **WHEN** an amount is sent to Zarinpal's request endpoint and later to verification
- **THEN** both operations refer to the same persisted payment amount and use a consistent provider-unit conversion

### Requirement: Server-only merchant secret

The Zarinpal merchant identifier/secret and other payment credentials MUST be available only to server runtime code, through server-only environment variables. They MUST NOT appear in client bundles, public runtime config, source control, or logs.

#### Scenario: Client bundle is built

- **WHEN** the client bundle is produced
- **THEN** it contains no payment secret or private merchant credential

### Requirement: No card data on our servers

Card number, CVV, and other card authentication data MUST be collected by Zarinpal's hosted payment page and MUST NOT be submitted to Nitro routes or persisted by the shop. An embedded/iframe flow MUST NOT be introduced without a separate security and PCI-scope review.

#### Scenario: Checkout redirects to the gateway

- **WHEN** a shopper pays in v1
- **THEN** the shopper is redirected to Zarinpal's hosted flow and card data does not pass through the shop's server

### Requirement: Wallet charges use the payment provider

Adding money to the wallet MUST use `PaymentProvider`. Wallet credit MUST be written only after successful server-side verification, and a unique provider transaction/reference MUST prevent duplicate credits.

#### Scenario: Wallet charge is verified

- **WHEN** a wallet charge is verified server-to-server and matches the expected amount and user
- **THEN** one credit transaction is committed to that user's wallet

#### Scenario: Wallet charge is not verified

- **WHEN** a wallet charge is failed, cancelled, or cannot be verified
- **THEN** no wallet credit is created

### Requirement: Combined wallet and Zarinpal order payment

The system MUST always apply the order owner's spendable wallet funds first, up to the order's full payable total. If the spendable wallet balance covers the full total, the order can be settled from the wallet without a Zarinpal redirect. If the wallet does not cover the full total, only the remaining amount is requested from Zarinpal. For an order total of 2,000,000 Toman and 500,000 Toman spendable in the wallet, 500,000 Toman is the wallet contribution and Zarinpal is asked to collect 1,500,000 Toman. Amounts MUST be calculated server-side and persisted against the order/payment attempt.

Before the shopper is redirected to Zarinpal, the wallet portion MUST be placed on an active hold linked to that order. The hold MUST reduce the amount available for other purchases. It MUST NOT itself change the wallet's posted ledger balance. If the Zarinpal attempt fails, the order MUST remain `pending_payment` and the active wallet hold MUST remain in place, so the held funds cannot be spent on another order. This prevents a second tab or concurrent request from spending the same funds twice.

Once full payment is verified, the held wallet amount MUST be converted exactly once into a wallet debit transaction as part of atomic order settlement. The implementation MUST use a database transaction or equivalent concurrency-safe mechanism so that two simultaneous checkouts cannot hold more than the wallet's spendable funds. A retry for the same pending order MUST reuse its existing active hold rather than creating another hold.

If Zarinpal fails or the shopper abandons a gateway attempt, the order MUST remain `pending_payment`, the wallet's posted balance MUST remain unchanged, and the wallet contribution MUST remain held. The hold prevents a second tab or concurrent order from spending those funds. When the order reaches `expired` or is cancelled, its hold MUST be released atomically with the terminal transition if there is no uncertain gateway result. If a payment result remains uncertain, the hold MUST remain until reconciliation establishes whether the payment succeeded or failed. Whether the UI shows posted, held, and spendable balances separately is still open in `.specs/decision-log.md`. A maximum of three Zarinpal redirects may be created for one order; each newly created redirect adds ten minutes to the stored deadline.

#### Scenario: Wallet and gateway are combined

- **WHEN** a 2,000,000-Toman order is paid with 500,000 Toman available in the wallet
- **THEN** 500,000 Toman is held for this order and the Zarinpal request is for 1,500,000 Toman

#### Scenario: Shopper starts another order while funds are held

- **WHEN** a 500,000-Toman wallet amount is held for a pending Zarinpal payment and the shopper opens another tab to place a 200,000-Toman order
- **THEN** the 500,000 Toman cannot be reused; the second order can use only the remaining spendable wallet amount and must not overspend the wallet

#### Scenario: Gateway attempt fails

- **WHEN** the Zarinpal attempt for a combined payment fails
- **THEN** the order remains `pending_payment`, the wallet's posted balance is not debited, and the hold remains active while the order is pending

#### Scenario: Combined payment succeeds

- **WHEN** the gateway verifies the remaining amount successfully
- **THEN** the wallet hold is converted into one wallet debit and the order becomes `paid` exactly once

### Requirement: Refunds are admin-controlled

Refunds MUST be initiated and processed through an authenticated admin action with the required permission and MUST be associated with the original order/payment. The confirmed destinations are the user's wallet or a bank card provided for the refund. The application MUST record the chosen destination and the refund outcome, and MUST NOT mark an order as refunded before the outcome is known. Full card numbers, CVV, and other card-authentication data MUST NOT be submitted to Nitro, logged, or stored by the shop. If a card refund is performed manually outside an approved provider integration, it MUST be handled through a secure operational process outside the application; the app may retain only masked/reference information needed for audit. Whether refunds can be partial, whether “provided bank card” means the original or another card, and the exact card-refund and audit workflow remain unresolved in `.specs/decision-log.md`.

#### Scenario: Admin issues a wallet refund

- **WHEN** an admin with refund permission approves a refund to the user's wallet
- **THEN** one wallet credit is recorded against the original order and repeated submissions cannot credit the wallet twice

#### Scenario: Admin chooses a bank-card refund

- **WHEN** an admin chooses a bank-card refund
- **THEN** the selected destination and refund outcome are auditable without storing full card details or marking the order refunded before the outcome is known

### Requirement: Late payment successes require reconciliation

A server-verified Zarinpal success received after the order's deadline or after the order is cancelled MUST be stored as a verified gateway receipt and flagged for admin reconciliation. It MUST NOT automatically transition an expired/cancelled order to `paid`, trigger fulfillment, or be discarded as a duplicate solely because the order is terminal. The reconciliation flow must determine the safe settlement or refund outcome. Any active wallet hold MUST remain until the uncertain gateway result is resolved; after the resolution, the hold is either consumed as part of a valid settlement or released.

#### Scenario: Verified payment arrives after expiry

- **WHEN** Zarinpal verification succeeds for an order that is already `expired`
- **THEN** the verified receipt is recorded and flagged for admin reconciliation; the order is not automatically fulfilled and any relevant wallet hold is not released until reconciliation resolves the result

#### Scenario: Redirect limit is reached

- **WHEN** three Zarinpal redirects have already been created for an order
- **THEN** another payment redirect is rejected, even if the order deadline has not yet elapsed

### Requirement: Payment attempt history is distinct from order state

Each attempt to pay an order MUST be recorded separately from the order's state. A failed attempt MUST NOT move the order to a `payment_failed` order state; the order remains `pending_payment` until successful payment, cancellation, or its deadline outcome. Each attempt MUST be correlated to its expected amount, provider reference, creation time, and outcome.

#### Scenario: Retry follows a failed attempt

- **WHEN** an order has a failed Zarinpal attempt
- **THEN** the failed attempt is retained for audit, while the order's state stays `pending_payment`

## Implementation note

Before implementation, resolve the remaining bank-card refund operations, partial-refund policy, refund/order-status modeling, and wallet balance UI policies in `.specs/decision-log.md`. Delivery threshold behavior is confirmed in `.specs/orders/spec.md`: both fee and threshold are admin-configured before orders are accepted, and the basis is merchandise subtotal after discounts excluding gift wrap and delivery. Implement hold release and settlement in a single payment/order state transition path rather than independently in multiple routes.
