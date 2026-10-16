# orders

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

The order state machine and the data captured at checkout: contact, saved Iranian delivery address, discount code and reservation, gift-wrap choice and fee, threshold-based delivery charge, item prices, payable amount, and payment deadline. V1 serves Iran only and fulfillment is handled manually by the shop; no shipping-provider integration is required. Authorized admins may optionally record a carrier name and tracking/reference number when marking an order shipped. Orders never reserve product stock. Wallet holds are payment funds and are distinct from inventory reservations; their lifecycle is specified in `.specs/payments/spec.md` and `.specs/wallet/spec.md`. For v1, a new pending order has a base payment deadline 15 minutes after server-side order creation. The shopper may initiate at most three gateway redirects for that order. Each user-initiated redirect extends the order deadline by 10 minutes; there are no automatic provider-call retries or payment-status polling. See `.specs/payments/spec.md` for the provider flow.

## Requirements

### Requirement: Central order state machine

Every order MUST use one centrally defined state machine. All state changes MUST pass through one server-side transition function; feature handlers MUST NOT write order state directly.

The normal fulfillment path is `pending_payment → paid → processing → shipped → delivered`. A `pending_payment` order may terminate as `expired` when its extended server-side deadline passes. A shopper may request cancellation of a `paid` or `processing` order before it transitions to `shipped`; an admin approves or rejects the request. A request does not itself change the order state. An approved request transitions the order to `cancelled`. V1 supports full refunds only and has no separate refund state machine: after a full wallet credit or manual external transfer is completed and recorded, the order transitions to `refunded`. An authorized admin may also move a delivered order to `refunded` after completing and recording an approved full-refund exception. A failed individual gateway attempt MUST NOT transition an order out of `pending_payment`.

One central state-transition function MUST enforce the confirmed lifecycle. Do not invent new terminal transitions in feature handlers.

#### Scenario: Order advances

- **WHEN** an order changes state
- **THEN** the change passes through the central transition function and the requested transition is allowed by the state machine

#### Scenario: Gateway attempt fails

- **WHEN** a Zarinpal attempt for a `pending_payment` order fails verification or is abandoned
- **THEN** the order remains `pending_payment`, the failed attempt is recorded separately, and the shopper may not be told that the order is paid

### Requirement: Payment deadline

A newly created order in `pending_payment` MUST have a base deadline 15 minutes after its creation time. The shopper may initiate at most three gateway redirects for the same order. Each newly initiated redirect extends the deadline by 10 minutes. The server MUST enforce the authoritative deadline, redirect count, and extensions atomically; client clocks/counters MUST NOT determine whether an order is payable. There are no automatic provider verification retries or payment-status polling.

#### Scenario: Initial order deadline

- **WHEN** a new order enters `pending_payment`
- **THEN** its initial payment deadline is 15 minutes after server-side creation time

#### Scenario: Payment deadline passes

- **WHEN** a pending order reaches its payment deadline without a successfully verified payment
- **THEN** it can no longer start a new payment attempt and it enters the terminal `expired` state, with wallet-hold release governed by `.specs/payments/spec.md`

The server MUST record every payment attempt separately. A shopper may initiate up to three redirects for the same pending order; every newly initiated redirect extends the server-side deadline by 10 minutes and reuses the existing wallet hold and discount reservation. This is a user-initiated action, not an automatic retry. No automatic provider verification retries or payment-status polling are allowed. A late verified callback is recorded and flagged for admin reconciliation; it MUST NOT automatically fulfill an expired or cancelled order. See `.specs/payments/spec.md` for the canonical provider contract.

### Requirement: Orders do not reserve product stock

Entering or leaving any order state MUST NOT reserve, commit, or release perfume stock, bottle counts, millilitre balances, or stock movements. Wallet holds are a separate payment mechanism and MUST NOT be represented as inventory.

#### Scenario: Payment does not complete

- **WHEN** an order remains pending after a failed payment attempt or is later cancelled/expired
- **THEN** no product-stock data is reserved, changed, or released

### Requirement: Order contact

Placing an order MUST collect the logged-in user's given name, family name, and phone number for this order. It MUST offer a separate telephone number, which may be omitted. The server MUST reject order creation if a required contact field is missing.

#### Scenario: Required contact field is missing

- **WHEN** a shopper submits an order without a given name, family name, or phone number
- **THEN** the order is not created

#### Scenario: Telephone is omitted

- **WHEN** a shopper supplies the required contact fields but no telephone number
- **THEN** the order is still created if its other requirements are satisfied

### Requirement: An address is created, then selected

An address MUST be saved to the logged-in user before it can be used at checkout. V1 accepts Iranian delivery addresses only. Creating an address MUST collect a province, city, a postal code containing exactly 10 digits, full street/address text, a valid recipient phone number, and MAY include a user-facing label such as 'Home' or 'Office'. The recipient phone is required on a saved address. Checkout copies it to the order snapshot and permits an optional order-specific recipient-phone override without editing the saved address. The logged-in user's own order-contact phone remains separate from the recipient phone. Checkout MUST list only the current user's saved addresses, MUST allow adding an address, and MUST require selecting one before order creation. If the user has a default address, checkout MUST preselect it. The order's delivery destination and recipient phone MUST remain stable after order placement by storing an order-time snapshot; later edits to a saved address MUST NOT alter an existing order.

#### Scenario: Shopper selects a saved address

- **WHEN** a shopper selects one of their saved addresses and places an order
- **THEN** the order stores a snapshot of the selected address and captures the delivery details as they were at order placement

#### Scenario: Shopper has not selected an address

- **WHEN** a shopper submits an order without a selected saved address
- **THEN** the order is not created

#### Scenario: Shopper adds an address from checkout

- **WHEN** a shopper uses the add-address control
- **THEN** the address form opens and the address is saved only after all required address fields validate

### Requirement: Server-calculated and immutable order totals

The server MUST calculate the order amount from authoritative product/size prices, cart lines with validated integer quantities from 1 through 5, the threshold-based delivery policy, the gift-wrap fee when selected, and the discount rules. Client-calculated totals MUST NOT be trusted. At order creation, the server MUST persist a commercial snapshot including each line's perfume identity, bottle size, unit price, validated quantity (1–5), item subtotal, delivery threshold/value used, whether free delivery applied, delivery charge, gift-wrap selection and fee, applied discount and amount, and final payable total. Later changes to product prices, discount configuration, saved addresses, delivery configuration, or gift-wrap fees MUST NOT alter the snapshot for an existing order. The delivery fee and free-delivery threshold are admin-configurable integer-Toman settings. They MUST both be explicitly configured before the shop accepts order creation; the application MUST NOT invent default values. Free delivery qualifies when the merchandise subtotal after discount is greater than or equal to the configured threshold. Gift-wrap and delivery charges are excluded from the qualifying subtotal. Discount rules and reservation lifecycle are defined in `.specs/discounts/spec.md`.

#### Scenario: Product price changes after order creation

- **WHEN** an admin changes a perfume price after an order is created
- **THEN** the existing order and its payment amount remain unchanged

#### Scenario: Client submits a modified total

- **WHEN** a client submits an order total that differs from the server calculation
- **THEN** the server ignores the submitted total and uses its own calculation

#### Scenario: Delivery configuration is incomplete

- **GIVEN** the delivery fee or free-delivery threshold has not been configured by an authorized admin
- **WHEN** a shopper attempts to create an order
- **THEN** order creation is rejected with a clear configuration-unavailable error and no order or payment attempt is created

### Requirement: Discount code

The order form MUST provide an optional discount-code field. The server MUST validate and calculate the discount under `.specs/discounts/spec.md`; it MUST NOT trust client totals. The order MUST snapshot the canonical code, percentage, qualifying merchandise subtotal, and applied amount. Discount reservation creation/release/consumption MUST be transactionally coordinated with order/payment state. An unknown or ineligible code MUST NOT reduce the amount.

#### Scenario: Eligible code is applied

- **WHEN** checkout submits a valid eligible discount code
- **THEN** the server applies the discount according to the discount spec, snapshots the result, and uses the resulting payable amount for payment

#### Scenario: Discount is invalid

- **WHEN** checkout submits an ineligible or unknown code
- **THEN** the order is not created with that discount and the API returns a stable validation error; no reservation is created

### Requirement: Manual delivery fulfillment

V1 MUST use manual shop fulfillment and MUST NOT require a shipping-provider integration. Authorized admins MUST be able to advance an order through the defined fulfillment states using the central order transition function. Carrier name and tracking/reference number are optional admin-entered fields; neither is required to mark an order shipped. Delivery pricing is threshold-based: the configured fee applies below the free-delivery threshold, and delivery is free when the qualifying order value meets or exceeds it. The delivery fee and threshold MUST be configured by an authorized admin before the shop accepts order creation. The qualifying value is the merchandise subtotal after discounts and excludes gift wrap and delivery. The applied threshold, calculated qualifying value, free-delivery decision, and resulting charge MUST be snapshotted so subsequent configuration changes cannot alter an existing order's total.

#### Scenario: Admin marks an order shipped

- **WHEN** an authorized admin marks a paid/processing order as shipped through an allowed transition
- **THEN** the central state machine records the shipped state and transition timestamp without calling an external shipping provider

#### Scenario: Delivery fee changes after order creation

- **WHEN** an admin changes the configured delivery charge after an order is created
- **THEN** the existing order total remains unchanged

### Requirement: Paid gift wrap

Checkout MUST let the shopper choose whether the order is gift wrapped and MUST store that choice on the order. Gift wrapping is an optional paid service. The fee MUST be configurable by an authorized admin and MUST be added to the order total when the shopper selects gift wrap. The fee and choice MUST be snapshotted on the order so later configuration changes cannot alter an existing order. If gift wrap is not selected, no gift-wrap fee is charged. Discounts apply to merchandise subtotal only; delivery and gift wrapping are excluded as specified in `.specs/discounts/spec.md`.

#### Scenario: Shopper requests gift wrap

- **WHEN** a shopper selects gift wrap and places an order
- **THEN** the server adds the configured gift-wrap fee to the order calculation and stores the selected option and exact fee on the order

#### Scenario: Shopper declines gift wrap

- **WHEN** a shopper declines gift wrap and places an order
- **THEN** the order records that choice and no gift-wrap fee is applied

#### Scenario: Gift-wrap fee changes later

- **WHEN** an admin changes the configured gift-wrap fee after an order is created
- **THEN** the existing order total remains unchanged and only subsequently created orders use the new fee

### Requirement: Cancellation before shipment

A shopper MUST be able to request cancellation of a paid or `processing` order that has not transitioned to `shipped`. An admin MUST approve or reject the request. The request itself does not change the order state; an approved request transitions the order through the central state machine to `cancelled`. Refunds MUST be initiated and processed through an admin-controlled action. V1 supports full refunds only, performed to the wallet or through a manual bank-card/IBAN transfer. No separate refund state machine is used. The order remains in its current state while a manual transfer is pending and transitions to `refunded` only after the full refund has been completed and recorded. For an external bank transfer, the user provides a card or IBAN/Sheba destination after refund approval. The full destination is encrypted at rest and retained with the order/refund record for future operational reference; reads are limited to and audited for admins with `view-refund-destinations`. The value must never be logged or copied into audit payloads. An order MUST NOT be marked refunded before the transfer result and its transaction/reference are recorded.

#### Scenario: Shopper requests cancellation before shipment

- **WHEN** a shopper requests cancellation of a paid or processing order that has not shipped
- **THEN** a cancellation request is recorded for admin review and the order remains in its current state until the request is approved or rejected

#### Scenario: Admin approves cancellation before shipment

- **WHEN** an authorized admin approves a cancellation request for a paid or processing order that has not shipped
- **THEN** the order transitions to `cancelled` through the central transition function and any refund is handled separately through the admin-controlled refund workflow

#### Scenario: Cancellation requested after shipment

- **WHEN** a shopper requests cancellation after the order has shipped
- **THEN** the system MUST NOT treat it as a pre-shipment cancellation or create a self-service return workflow; the shopper is directed to contact the shop, and any exception is handled manually by an admin
