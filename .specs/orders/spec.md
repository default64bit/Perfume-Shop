# orders

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

The order state machine and the data captured at checkout: contact, saved Iranian delivery address, discount code, gift-wrap choice and fee, threshold-based delivery charge, item prices, payable amount, and payment deadline. V1 serves Iran only and fulfillment is handled manually by the shop; no shipping-provider integration is required. Authorized admins may optionally record a carrier name and tracking/reference number when marking an order shipped. Orders never reserve product stock. Wallet holds are payment funds and are distinct from inventory reservations; their lifecycle is specified in the payments spec. For v1, a new pending order has a 15-minute payment deadline; each newly created Zarinpal redirect adds 10 minutes, and no more than three redirects may be created for one order.

## Requirements

### Requirement: Central order state machine

Every order MUST use one centrally defined state machine. All state changes MUST pass through one server-side transition function; feature handlers MUST NOT write order state directly.

The confirmed fulfillment path is `pending_payment → paid → processing → shipped → delivered`. A `pending_payment` order may terminate as `expired` when its deadline passes or be cancelled through an allowed administrative flow. Expiry is a distinct terminal state. A shopper may request cancellation of a paid or processing order before it transitions to `shipped`; an admin approves or rejects the request. A request does not itself change the order to `cancelled`. Refund status is tracked independently until the refund outcome and relationship to the final order state are decided in `.specs/decision-log.md`. A failed individual gateway attempt MUST NOT transition an order out of `pending_payment`.

One central state-transition function MUST enforce the confirmed lifecycle. Do not invent new terminal transitions in feature handlers.

#### Scenario: Order advances

- **WHEN** an order changes state
- **THEN** the change passes through the central transition function and the requested transition is allowed by the state machine

#### Scenario: Gateway attempt fails

- **WHEN** a Zarinpal attempt for a `pending_payment` order fails verification or is abandoned
- **THEN** the order remains `pending_payment`, the failed attempt is recorded separately, and the shopper may not be told that the order is paid

### Requirement: Payment deadline

A newly created order in `pending_payment` MUST initially expire 15 minutes after its creation time. Each time the server successfully creates a new Zarinpal redirect for that order, the order's deadline MUST be extended by 10 minutes. The server MUST enforce the authoritative deadline; client clocks MUST NOT determine whether an order is payable.

#### Scenario: Initial order deadline

- **WHEN** a new order enters `pending_payment`
- **THEN** its initial payment deadline is 15 minutes after server-side creation time

#### Scenario: Shopper is redirected to Zarinpal

- **WHEN** the server creates a new Zarinpal redirect for a pending order
- **THEN** the payment deadline is extended by 10 minutes and the updated deadline is stored server-side

#### Scenario: Payment deadline passes

- **WHEN** a pending order reaches its payment deadline without a successfully verified payment
- **THEN** it can no longer start a new payment attempt and it enters the terminal `expired` state, with wallet-hold release governed by `.specs/payments/spec.md`

The server MUST record every payment attempt separately, and retries MUST NOT create a duplicate wallet hold for the same order. A maximum of three Zarinpal redirects may be created per order in total; after the third redirect, further attempts MUST be rejected even if the stored deadline has not elapsed. A late verified callback is recorded and flagged for admin reconciliation; it MUST NOT automatically fulfill an expired or cancelled order. See `.specs/payments/spec.md`.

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

The server MUST calculate the order amount from authoritative product/size prices, cart lines (each has quantity one), the threshold-based delivery policy, the gift-wrap fee when selected, and the discount rules. Client-calculated totals MUST NOT be trusted. At order creation, the server MUST persist a commercial snapshot including each line's perfume identity, bottle size, unit price, quantity, item subtotal, delivery threshold/value used, whether free delivery applied, delivery charge, gift-wrap selection and fee, applied discount and amount, and final payable total. Later changes to product prices, discount configuration, saved addresses, delivery configuration, or gift-wrap fees MUST NOT alter the snapshot for an existing order. The delivery fee and free-delivery threshold are admin-configurable integer-Toman settings. They MUST both be explicitly configured before the shop accepts order creation; the application MUST NOT invent default values. Free delivery qualifies when the merchandise subtotal after discount is greater than or equal to the configured threshold. Gift-wrap and delivery charges are excluded from the qualifying subtotal. The exact discount policy remains open in `.specs/decision-log.md`.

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

The order form MUST provide an optional discount-code field. The server MUST calculate discounts using the stored code rules and the order-time authoritative prices; it MUST NOT trust a client-calculated total. An empty or unrecognized code MUST NOT reduce the amount. A recognized and eligible code MUST be stored on the order and MUST reduce the payable amount by its configured percentage. The final amount sent to the payment provider MUST equal the server-calculated payable amount.

A logged-in user MUST NOT successfully redeem the same discount code on more than one order. Whether a pending, expired, or cancelled order consumes that one use is still open. Whether the discount applies to delivery or gift wrapping, the rounding rule, code case sensitivity, and interaction with other promotions MUST be settled before implementation.

#### Scenario: Recognized eligible code is applied

- **WHEN** a shopper submits a recognized and eligible discount code
- **THEN** the server calculates the discount from authoritative prices, stores the applied code and discount amount on the order, and uses the resulting payable amount for payment

#### Scenario: Code is empty or unrecognized

- **WHEN** a shopper leaves the code empty or submits an unrecognized code
- **THEN** the discount is zero and the payable amount is unchanged by a discount

#### Scenario: Client tampers with an amount

- **WHEN** a shopper submits a client-supplied subtotal, discount, or payable amount that differs from the server's calculation
- **THEN** the server ignores the client-calculated amount and calculates the order from authoritative data

### Requirement: Admins define discount codes

An admin with the corresponding permission MUST be able to create and manage a percentage discount code. The code's validity rules and usage limits MUST be represented explicitly; the exact fields and policies are pending the decisions listed in `.specs/decision-log.md`.

#### Scenario: Permitted admin adds a code

- **WHEN** an admin with the required permission creates a valid percentage discount code
- **THEN** it can be applied only to orders that satisfy that code's eligibility rules

### Requirement: Manual delivery fulfillment

V1 MUST use manual shop fulfillment and MUST NOT require a shipping-provider integration. Authorized admins MUST be able to advance an order through the defined fulfillment states using the central order transition function. Carrier name and tracking/reference number are optional admin-entered fields; neither is required to mark an order shipped. Delivery pricing is threshold-based: the configured fee applies below the free-delivery threshold, and delivery is free when the qualifying order value meets or exceeds it. The delivery fee and threshold MUST be configured by an authorized admin before the shop accepts order creation. The qualifying value is the merchandise subtotal after discounts and excludes gift wrap and delivery. The applied threshold, calculated qualifying value, free-delivery decision, and resulting charge MUST be snapshotted so subsequent configuration changes cannot alter an existing order's total.

#### Scenario: Admin marks an order shipped

- **WHEN** an authorized admin marks a paid/processing order as shipped through an allowed transition
- **THEN** the central state machine records the shipped state and transition timestamp without calling an external shipping provider

#### Scenario: Delivery fee changes after order creation

- **WHEN** an admin changes the configured delivery charge after an order is created
- **THEN** the existing order total remains unchanged

### Requirement: Paid gift wrap

Checkout MUST let the shopper choose whether the order is gift wrapped and MUST store that choice on the order. Gift wrapping is an optional paid service. The fee MUST be configurable by an authorized admin and MUST be added to the order total when the shopper selects gift wrap. The fee and choice MUST be snapshotted on the order so later configuration changes cannot alter an existing order. If gift wrap is not selected, no gift-wrap fee is charged. Discount applicability to the gift-wrap fee is governed by the discount policy and remains unresolved.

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

A shopper MUST be able to request cancellation of a paid or `processing` order that has not transitioned to `shipped`. An admin MUST approve or reject the request. The request itself does not change the order state; an approved request transitions the order through the central state machine to `cancelled`. Refunds MUST be initiated and processed through an admin-controlled action. The order/refund relationship and whether a refunded cancelled order transitions to `refunded` or remains `cancelled` are unresolved in `.specs/decision-log.md`. An order MUST NOT be marked refunded before the refund destination and refund result are recorded.

#### Scenario: Shopper requests cancellation before shipment

- **WHEN** a shopper requests cancellation of a paid or processing order that has not shipped
- **THEN** a cancellation request is recorded for admin review and the order remains in its current state until the request is approved or rejected

#### Scenario: Admin approves cancellation before shipment

- **WHEN** an authorized admin approves a cancellation request for a paid or processing order that has not shipped
- **THEN** the order transitions to `cancelled` through the central transition function and any refund is handled separately through the admin-controlled refund workflow

#### Scenario: Cancellation requested after shipment

- **WHEN** a shopper requests cancellation after the order has shipped
- **THEN** the system MUST NOT treat it as a pre-shipment cancellation or create a self-service return workflow; the shopper is directed to contact the shop, and any exception is handled manually by an admin
