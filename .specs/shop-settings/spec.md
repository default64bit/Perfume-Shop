# shop-settings

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Admin-managed commercial settings required by checkout. The application must never invent delivery or gift-wrap amounts. Delivery fee and free-delivery threshold are required global settings; both must be configured before new orders can be accepted. Values use integer Toman and are snapshotted onto orders at creation. The admin page for the four checkout settings (cards, permissions, clearing rules, `revision`, `409 stale_settings`, audit and API) is `.specs/admin-shop-settings/spec.md`; once configured, delivery can be changed but never cleared, and gift wrap is turned off by clearing its fee.

## Requirements

### Requirement: Admins configure delivery pricing

An admin with the `manage-delivery-settings` permission MUST be able to configure the base delivery fee and free-delivery threshold in integer Toman. The delivery fee MUST be a non-negative integer. The free-delivery threshold MUST be a positive integer. The system MUST NOT supply hidden or hardcoded business defaults for either value. The admin settings UI MUST show whether both settings are configured. An explicitly saved delivery fee of `0` is valid and means delivery is free below the threshold as well; it MUST be distinguished from a missing/unconfigured value. A missing value MUST never be interpreted as zero.

The qualifying amount is the merchandise subtotal after discounts. Gift-wrap charges and the delivery charge itself MUST be excluded from that amount. Delivery is free when the qualifying amount is greater than or equal to the configured threshold; otherwise, the configured base delivery fee is charged. The currently configured values MUST be used by the server when calculating a newly created order.

#### Scenario: Admin saves valid delivery settings

- **WHEN** an authorized admin saves a non-negative integer delivery fee and positive integer free-delivery threshold
- **THEN** the settings are stored and order creation can use them

#### Scenario: Admin explicitly configures zero delivery fee

- **GIVEN** an admin explicitly saves delivery fee `0` and a valid positive threshold
- **WHEN** the configuration is saved
- **THEN** the zero fee is treated as a configured value and charged as zero below the threshold; it is not treated as a missing setting

#### Scenario: Invalid delivery settings are submitted

- **WHEN** an admin submits a negative, fractional, malformed, or otherwise invalid delivery amount or a non-positive threshold
- **THEN** the settings are rejected and the previous valid configuration remains active

#### Scenario: Delivery settings are incomplete

- **GIVEN** either required delivery setting is missing or invalid
- **WHEN** a shopper attempts to create an order
- **THEN** order creation is rejected with a `409 checkout_unavailable` error (`.specs/checkout/spec.md`), and no order, wallet hold, or payment attempt is created

#### Scenario: Merchandise reaches threshold

- **GIVEN** the delivery settings are configured
- **WHEN** merchandise subtotal after discount is greater than or equal to the configured threshold
- **THEN** the order has zero delivery charge, regardless of gift-wrap fee

#### Scenario: Merchandise is below threshold

- **GIVEN** the delivery settings are configured
- **WHEN** merchandise subtotal after discount is below the configured threshold
- **THEN** the configured base delivery fee is added to the order total

### Requirement: Delivery settings are snapshotted on orders

At order creation the server MUST snapshot the current base fee, free-delivery threshold, qualifying merchandise subtotal after discount, whether free delivery applied, and final delivery charge. Changing global delivery settings MUST NOT modify any existing order or payment amount. Any unconsumed five-minute checkout quote calculated against the previous delivery fee or threshold MUST become invalid; order creation must reject it and require recalculation plus fresh explicit customer confirmation. Gift-wrap fee changes follow the same quote invalidation rule. An order MUST be calculated using one consistent settings snapshot, not values read at different points during the same calculation.

#### Scenario: Settings change after order creation

- **WHEN** an admin changes the fee or threshold after an order has been created
- **THEN** existing orders retain their original setting snapshot and totals; only new orders use the updated settings

#### Scenario: Delivery settings change after a checkout quote is issued

- **GIVEN** an unconsumed checkout quote was calculated using the current fee/threshold/gift-wrap configuration
- **WHEN** an authorized admin changes any of those settings before order creation
- **THEN** the old quote is rejected, a fresh quote is calculated, and the shopper must confirm the new complete total before an order can be created

### Requirement: Admins configure gift-wrap fee

An admin with the `manage-gift-wrap-settings` permission MUST be able to configure the optional gift-wrap fee as a positive integer Toman amount. Zero, negative, fractional or malformed fee values are invalid; a missing fee means gift wrap is Off; the application MUST NOT invent a fee. When the shopper selects gift wrap, order creation MUST use the configured positive amount and snapshot it on the order. If the fee is absent or invalid, the storefront MUST hide or disable the gift-wrap choice, while checkout without gift wrap remains available when the required delivery settings are valid. The server MUST reject any tampered request that selects gift wrap without a valid configured fee, and MUST NOT calculate a gift-wrap charge from a fallback value. Missing gift-wrap configuration MUST NOT by itself block the entire shop from accepting orders.

#### Scenario: Shopper chooses configured gift wrap

- **GIVEN** a valid gift-wrap fee is configured
- **WHEN** a shopper chooses gift wrap at checkout
- **THEN** the configured fee is added to the server-calculated total and stored on the order snapshot

#### Scenario: Gift-wrap fee is zero or unavailable

- **GIVEN** the gift-wrap fee is zero, missing, or invalid
- **WHEN** a client attempts to submit an order with gift wrap selected
- **THEN** the server rejects the gift-wrap selection without inventing a fee or creating a mispriced order; checkout without gift wrap remains available if delivery configuration is valid

#### Scenario: Gift-wrap fee changes after order creation

- **WHEN** an admin changes the gift-wrap fee after an order is created
- **THEN** the existing order total remains unchanged

### Requirement: Settings changes are permission-protected and auditable

Only admins with the corresponding seeded permission MUST be able to read or change each sensitive setting through the admin API. The server MUST enforce permissions even when an admin UI control is hidden. The admin `status` read is the one exception: it exposes only whether delivery is configured. Successful setting changes MUST record the acting admin, setting changed, timestamp, and old/new numeric values in the approved audit mechanism; logs MUST NOT include secrets or payment credentials.


### Requirement: Configure optional public contact and postal-tracking information

An admin with `manage-shop-content` MUST be able to configure optional public contact fields defined in `.specs/shop-content/spec.md`, including support phone/email, business hours, physical address, messaging links, and social profiles. Unconfigured fields MUST not be exposed as placeholders on the public site. Configuration changes MUST be validated and audited. An admin with `manage-delivery-settings` MAY configure one global Iran Post tracking URL prefix. The common example is `https://tracking.post.ir/q=`; when an order has a tracking code, the application appends its URL-encoded value to this prefix to form the external link. The setting requires basic URL syntax and an `http` or `https` scheme, but v1 MUST NOT make outbound requests, check TLS certificates, verify external availability, or attempt to confirm the destination's live behavior. The shop MUST NOT call a postal-service API or retrieve shipment status automatically. The tracking code is optional, and if the global tracking prefix is not configured, show a copyable tracking code without a link. The system MUST NOT invent a tracking code or fallback URL.

#### Scenario: Tracking code exists

- **WHEN** an order has a tracking code and the approved postal tracking URL is configured
- **THEN** the order details show a copyable tracking code and an external link to the postal tracking page without claiming live status integration

#### Scenario: Postal tracking URL is unavailable

- **WHEN** an order has a tracking code but no validated tracking page URL is configured
- **THEN** the code remains visible/copyable and no broken or invented link is shown
