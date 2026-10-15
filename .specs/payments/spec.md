# payments

## Purpose

Payment-provider abstraction and the v1 Zarinpal rules for verify, duplicate callbacks, currency units, secrets, and PCI scope. Wallet charges use the same provider. Relocated from constitution 1.0.0 Principle V and the payment clauses of Principle VII. The profile spec owns the balance display.

## Requirements

### Requirement: Payment provider interface

All gateway calls MUST go through an internal `PaymentProvider` interface (`createPayment`, `verifyPayment`, `handleCallback`) — route handlers and components MUST NOT call Zarinpal's API directly. Zarinpal is the only implementation in v1; this interface exists specifically so additional gateways can be added later (per the project owner's stated intent) without touching checkout or order code.

#### Scenario: Checkout starts a payment

- **WHEN** checkout creates, verifies, or handles a callback for a payment
- **THEN** it calls `PaymentProvider` and does not call Zarinpal from a route handler or component

### Requirement: Server-side payment verification

Payment MUST be verified server-to-server via the `verify` call; the client-side redirect (`Status=OK`) is never trusted on its own.

#### Scenario: Shopper returns from the gateway

- **WHEN** the browser returns with `Status=OK`
- **THEN** the order is not treated as paid until the server-to-server `verify` call succeeds

### Requirement: Idempotent payment callback

The callback handler MUST be idempotent — Zarinpal returns code `101` for a transaction that was already verified; this MUST be treated as a normal duplicate-callback case, not an error, and MUST NOT re-fulfill the order.

#### Scenario: Duplicate verify callback

- **WHEN** Zarinpal returns code `101` for a transaction that was already verified
- **THEN** the handler treats it as a duplicate and does not fulfill the order again

### Requirement: Consistent currency unit

The amount sent to `request` and later to `verify` MUST reference one consistently stored currency unit end-to-end (Zarinpal distinguishes Rial and Toman; mixing them silently fails verification).

#### Scenario: Payment is requested and verified

- **WHEN** an amount is sent to `request` and later to `verify`
- **THEN** both calls use the same stored currency unit

### Requirement: Server-only merchant secret

The merchant ID/secret MUST live server-side only, never in client code.

#### Scenario: Client bundle is built

- **WHEN** the client bundle is produced
- **THEN** it does not contain the Zarinpal merchant ID or secret

### Requirement: No card data on our servers

No card data ever touches our servers — Zarinpal's hosted redirect flow keeps PCI scope minimal by construction; this MUST NOT be undermined by later adding an embedded/iframe checkout without re-evaluating PCI scope.

#### Scenario: Checkout redirects to the gateway

- **WHEN** a shopper pays in v1
- **THEN** card data is collected by Zarinpal's hosted flow and is not posted to our Nitro routes

### Requirement: Wallet charges use the payment provider

Adding funds to a shopper's wallet MUST go through `PaymentProvider`. The wallet balance MUST increase only after server-side verification succeeds. A duplicate callback MUST NOT increase the balance twice. Card data MUST NOT be posted to our Nitro routes.

The profile spec owns where the balance is shown and how the shopper starts a charge.

#### Scenario: Wallet charge is verified

- **WHEN** a wallet charge is verified server-to-server
- **THEN** that shopper's wallet balance increases by the verified amount

#### Scenario: Wallet charge callback is duplicated

- **WHEN** a wallet charge that was already verified is verified again
- **THEN** the wallet balance does not increase a second time
