# shop-settings

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Admin-managed commercial settings required by checkout. The application must never invent delivery or gift-wrap amounts. Delivery fee and free-delivery threshold are required global settings; both must be configured before new orders can be accepted. Values use integer Toman and are snapshotted onto orders at creation.

## Requirements

### Requirement: Admins configure delivery pricing

An admin with the `manage-delivery-settings` permission MUST be able to configure the base delivery fee and free-delivery threshold in integer Toman. The delivery fee MUST be a non-negative integer. The free-delivery threshold MUST be a positive integer. The system MUST NOT supply hidden or hardcoded business defaults for either value. The admin settings UI MUST show whether both settings are configured and valid.

The qualifying amount is the merchandise subtotal after discounts. Gift-wrap charges and the delivery charge itself MUST be excluded from that amount. Delivery is free when the qualifying amount is greater than or equal to the configured threshold; otherwise, the configured base delivery fee is charged. The currently configured values MUST be used by the server when calculating a newly created order.

#### Scenario: Admin saves valid delivery settings

- **WHEN** an authorized admin saves a non-negative integer delivery fee and positive integer free-delivery threshold
- **THEN** the settings are stored and order creation can use them

#### Scenario: Invalid delivery settings are submitted

- **WHEN** an admin submits a negative, fractional, malformed, or otherwise invalid delivery amount or a non-positive threshold
- **THEN** the settings are rejected and the previous valid configuration remains active

#### Scenario: Delivery settings are incomplete

- **GIVEN** either required delivery setting is missing or invalid
- **WHEN** a shopper attempts to create an order
- **THEN** order creation is rejected with a clear configuration-unavailable error, and no order, wallet hold, or payment attempt is created

#### Scenario: Merchandise reaches threshold

- **GIVEN** the delivery settings are configured
- **WHEN** merchandise subtotal after discount is greater than or equal to the configured threshold
- **THEN** the order has zero delivery charge, regardless of gift-wrap fee

#### Scenario: Merchandise is below threshold

- **GIVEN** the delivery settings are configured
- **WHEN** merchandise subtotal after discount is below the configured threshold
- **THEN** the configured base delivery fee is added to the order total

### Requirement: Delivery settings are snapshotted on orders

At order creation the server MUST snapshot the current base fee, free-delivery threshold, qualifying merchandise subtotal after discount, whether free delivery applied, and final delivery charge. Changing global delivery settings MUST NOT modify any existing order or payment amount. An order MUST be calculated using one consistent settings snapshot, not values read at different points during the same calculation.

#### Scenario: Settings change after order creation

- **WHEN** an admin changes the fee or threshold after an order has been created
- **THEN** existing orders retain their original setting snapshot and totals; only new orders use the updated settings

### Requirement: Admins configure gift-wrap fee

An admin with the `manage-gift-wrap-settings` permission MUST be able to configure the optional gift-wrap fee as a non-negative integer Toman amount. The application MUST NOT invent a fee. When the shopper selects gift wrap, order creation MUST use the configured amount and snapshot it on the order. If the fee is absent or invalid, the storefront MUST hide or disable the gift-wrap choice, while checkout without gift wrap remains available when the required delivery settings are valid. The server MUST reject any tampered request that selects gift wrap without a valid configured fee, and MUST NOT calculate a gift-wrap charge from a fallback value. Missing gift-wrap configuration MUST NOT by itself block the entire shop from accepting orders.

#### Scenario: Shopper chooses configured gift wrap

- **GIVEN** a valid gift-wrap fee is configured
- **WHEN** a shopper chooses gift wrap at checkout
- **THEN** the configured fee is added to the server-calculated total and stored on the order snapshot

#### Scenario: Gift-wrap fee is unavailable

- **GIVEN** the gift-wrap fee is missing or invalid
- **WHEN** a client attempts to submit an order with gift wrap selected
- **THEN** the server rejects the gift-wrap selection without inventing a fee or creating a mispriced order; checkout without gift wrap remains available if delivery configuration is valid

#### Scenario: Gift-wrap fee changes after order creation

- **WHEN** an admin changes the gift-wrap fee after an order is created
- **THEN** the existing order total remains unchanged

### Requirement: Settings changes are permission-protected and auditable

Only admins with the corresponding seeded permission MUST be able to read or change each sensitive setting through the admin API. The server MUST enforce permissions even when an admin UI control is hidden. Successful setting changes MUST record the acting admin, setting changed, timestamp, and old/new numeric values in the approved audit mechanism; logs MUST NOT include secrets or payment credentials.
