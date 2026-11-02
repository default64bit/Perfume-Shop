# discounts

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Admin-managed percentage discount codes with authoritative server calculation, eligibility validation, concurrency-safe reservations, and idempotent redemption integrated with order/payment state transitions.

## Requirements

### Requirement: Discount code configuration

An admin with `manage-discounts` permission MUST be able to create, edit, enable/disable, and inspect discount codes. V1 supports percentage codes only. The percentage MUST be an integer from 1 through 99. Each code MUST have start and end timestamps and MUST be active only when the current time is within the configured validity window, using the single explicitly `Asia/Tehran` shop timezone. Both start and end are required, and start MUST be before end. Persist validity timestamps as UTC instants and render/interpret configured business times in `Asia/Tehran`; do not use the server or browser local timezone to evaluate eligibility.

A code MAY configure a minimum qualifying merchandise subtotal and a global redemption limit. The redemption limit counts pending reservations plus paid redemptions (the stored `used_count`), so a code can be "used up" while some of its orders are still pending; a released reservation frees its unit again. The minimum is evaluated against merchandise subtotal before discount, excluding delivery and gift wrap. No configured redemption limit means no global numeric cap. The admin surface (list, dialog, derived status, locked fields once used, delete only when never used) is specified in `.specs/admin-discounts/spec.md`. V1 has no fixed/top-up-like code min/max settings beyond the percentage bounds. Automatic markdowns are Promotions (`.specs/promotions/spec.md`), not discount codes. A code never reduces a promoted line, and its minimum and amount use only the non-promoted subtotal. Multiple discount codes MUST NOT be stacked.

Codes MUST be normalized by trimming leading/trailing whitespace and matching case-insensitively. The stored canonical value MUST be unique under this normalization.

### Requirement: Discount calculation

A code applies only to merchandise subtotal. It MUST NOT discount delivery or gift wrapping. The discount amount is `floor(eligibleMerchandiseSubtotalToman * percentage / 100)` as an integer Toman value. It MUST be calculated on the server from authoritative line prices and quantity. Client-supplied totals or discounts MUST be ignored. One order may use at most one code.

#### Scenario: Eligible code applies

- **WHEN** a logged-in shopper applies an enabled code within its validity window, meets its minimum if configured, and usage limits permit it
- **THEN** the server calculates the discount from the authoritative pre-discount merchandise subtotal and snapshots the code, percentage, qualifying subtotal, and discount amount on the order

#### Scenario: Ineligible or unknown code

- **WHEN** a code is unknown, disabled, not yet valid, expired, below its minimum, or at its usage limit
- **THEN** it is not applied, the server returns a stable validation error, and no discount reservation is created

#### Scenario: Client changes the discount amount

- **WHEN** a client submits a manipulated subtotal or discount value
- **THEN** the server recalculates the order and discount using authoritative data

### Requirement: Successful redemption limit is per user and per code

A logged-in user MUST NOT have more than one successfully paid order using the same code. For a user whose order is pending payment, an active reservation for that code MUST block applying that code to a second pending order for the same user. The application MUST enforce this rule server-side with concurrency-safe persistence, not by a client check.

### Requirement: Reservations protect global and per-user limits

When an eligible order is created with a code, the order MUST reserve one unit of global redemption capacity (if a global limit is configured) and the user's one-use eligibility while the order is pending payment. Creating a reservation MUST be atomic with order creation. Concurrent order creation MUST NOT exceed the global limit or allow the same user to reserve the same code for multiple orders.

A reservation becomes a successful redemption when payment is successfully settled, including an order paid entirely by wallet. Successful redemptions remain consumed if the order is later cancelled or fully refunded. An unconsumed reservation MUST be released atomically when the pending order is directly cancelled by the shopper or reaches `expired`, even if an external payment outcome remains unknown. Unresolved/late/duplicate successful receipts are tracked separately for manual reconciliation and do not keep discount capacity reserved after the order becomes terminal. Once an order has been created with a valid discount reservation, later edits, disabling, or expiry of the code MUST NOT change that order's snapshotted percentage, qualifying subtotal, discount amount, or eligibility to settle before the order's own payment deadline. These changes apply to new quotes and orders only. A pending order that expires or is cancelled releases the reservation according to the terminal transition rules.

#### Scenario: Wallet-only order uses a code

- **GIVEN** the shopper's available-to-spend wallet funds cover the entire server-calculated total and a valid discount code is applied
- **WHEN** checkout confirms the order
- **THEN** the code's global/per-user limits are checked under the same transaction and its redemption is consumed atomically with the wallet debit and the order's `paid` transition; no visible pending reservation remains

#### Scenario: Payment succeeds

- **WHEN** an order with a reserved code becomes paid through verified gateway payment or a complete wallet payment
- **THEN** its reservation becomes one successful redemption and cannot be consumed again

#### Scenario: Order expires while payment outcome is unknown

- **WHEN** an order using a code reaches `expired` without successful settlement, including when the latest provider outcome is unknown
- **THEN** its reservation is released atomically, restoring global capacity and per-user eligibility; a separate payment-reconciliation case remains open if needed

#### Scenario: Code is edited or disabled while an order is pending

- **GIVEN** an order was created with a valid discount reservation
- **WHEN** an admin later edits, disables, or the code's validity window ends before the order is paid
- **THEN** the pending order retains its snapshotted discount and may settle before its own deadline; new quotes/orders follow the updated code configuration

#### Scenario: Later refund

- **WHEN** an order with a successful discount redemption is subsequently refunded
- **THEN** the code redemption remains consumed

### Requirement: Discount management is permission-protected and auditable

Only admins with the relevant permission may manage codes. Code creation, changes to percentage, validity window, minimum, limit, and enabled status MUST be audit logged with actor and timestamp. Existing orders MUST retain their immutable discount snapshots when a code changes later.

### Requirement: Discount data uses stable outcomes

The application MUST return a stable validation error for each code failure reason needed by the UI (for example unknown/disabled, not active, below minimum, already redeemed/reserved by user, or usage limit reached). It MUST NOT reveal information about another user's orders; user-specific redemption details must be phrased without exposing other customers' data.
