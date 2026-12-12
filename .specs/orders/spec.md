# orders

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

The order state machine and the data captured at checkout: contact, saved Iranian delivery address, discount code and reservation, gift-wrap choice and fee, threshold-based delivery charge, item prices, payable amount, and payment deadline. V1 serves Iran only and fulfillment is handled manually by the shop; no shipping-provider integration is required. Authorized admins may optionally record a shipment tracking code when marking an order shipped. The customer sees the copyable code and a link to the configured external Iran Post tracking page; no postal API integration is used. Orders never reserve product stock. Wallet holds are payment funds and are distinct from inventory reservations; their lifecycle is specified in `.specs/payments/spec.md` and `.specs/wallet/spec.md`. For v1, a new pending order has a base payment deadline 15 minutes after server-side order creation. The shopper may initiate at most three gateway redirects for that order. Each user-initiated redirect extends the order deadline by 10 minutes; there are no automatic provider-call retries or payment-status polling. See `.specs/payments/spec.md` for the provider flow.

Surfaces built on these rules (Orders effort, wayfinder map GitHub #213): the cart page, checkout, order creation and the result page in `.specs/checkout/spec.md`; the shopper's orders in `.specs/profile/spec.md` ("Orders"); the admin Orders list and order detail in `.specs/admin-orders/spec.md`; cancellation requests in `.specs/admin-cancellation-requests/spec.md`; refunds in `.specs/refunds/spec.md`; payment reconciliation in `.specs/admin-payment-reconciliation/spec.md`; order notifications in `.specs/notifications/spec.md`.

## Requirements

### Requirement: Central order state machine

Every order MUST use one centrally defined state machine. All state changes MUST pass through one server-side transition function; feature handlers MUST NOT write order state directly.

The normal fulfillment path is `pending_payment → paid → processing → shipped → delivered`. While `pending_payment`, the shopper may directly cancel their own order; no admin approval/request workflow is used for this unpaid order state. A `pending_payment` order may also terminate as `expired` when its extended server-side deadline passes. Direct cancellation or expiry releases active wallet holds and unconsumed discount reservations atomically, even if a provider outcome remains unknown; unknown payment is tracked separately for manual reconciliation. A shopper may request cancellation of a `paid` or `processing` order before it transitions to `shipped`; an admin approves or rejects the request. A request does not itself change the order state. An approved request transitions the order to `cancelled`. V1 supports ordinary full refunds only for orders cancelled before shipment. After the complete refund is actually made and recorded, the eligible cancelled order transitions to `refunded`. The application MUST NOT offer ordinary refunds or transition `shipped`/`delivered` orders to `refunded`. Damage/loss/replacement/compensation after shipment or delivery is handled outside the application through support in v1; the app's order state remains the actual fulfillment state. Payment-reconciliation-only external returns for late or duplicate gateway receipts are separate exceptions and do not change the original order to `refunded`. A failed individual gateway attempt MUST NOT transition an order out of `pending_payment`.

One central state-transition function MUST enforce the confirmed lifecycle. Do not invent new terminal transitions in feature handlers.

#### Scenario: Order advances

- **WHEN** an order changes state
- **THEN** the change passes through the central transition function and the requested transition is allowed by the state machine

#### Scenario: Gateway attempt fails

- **WHEN** a Zarinpal attempt for a `pending_payment` order fails verification or is abandoned
- **THEN** the order remains `pending_payment`, the failed attempt is recorded separately, and the shopper may not be told that the order is paid

### Requirement: Payment deadline

A newly created order in `pending_payment` MUST have a base deadline 15 minutes after its creation time. The shopper may initiate at most three gateway redirects for the same order. Each shopper-initiated redirect, including the first, extends the deadline by 10 minutes (the shared rule in `.specs/payments/spec.md`, confirmed for orders 2026-10-24: at most `created + 45 minutes`). The server MUST enforce the authoritative deadline, redirect count, and extensions atomically; client clocks/counters MUST NOT determine whether an order is payable. There are no automatic provider verification retries or payment-status polling.

#### Scenario: Initial order deadline

- **WHEN** a new order enters `pending_payment`
- **THEN** its initial payment deadline is 15 minutes after server-side creation time

#### Scenario: Payment deadline passes

- **WHEN** a pending order reaches its payment deadline without a successfully settled payment
- **THEN** it can no longer start a new payment attempt and enters terminal `expired`; any active wallet hold and unconsumed discount reservation are released atomically, while unknown provider outcomes remain in a separate reconciliation case

The server MUST record every payment attempt separately. A shopper may initiate up to three Zarinpal redirects or one Zibal redirect for the same pending order; every shopper-initiated redirect, including the first, extends the server-side deadline by 10 minutes (see `.specs/payments/spec.md`) and reuses the existing wallet hold and discount reservation. For Zarinpal, a new authority supersedes the previous authority and only the latest is valid; the previous attempt is marked superseded. This is a user-initiated action, not an automatic retry. No automatic provider verification retries or payment-status polling are allowed. When an order expires or its owner cancels it, its current attempt is marked `superseded` in the same transaction; a later callback for that order is recorded and **never verified**. A reported Zarinpal success opens a `superseded_success` case. A reported Zibal success requires individual reconciliation without any automatic return promise. The same holds for a callback that arrives at or after the deadline before expiry has run. A verification claimed before the deadline still completes within the 120 s grace; Any receipt or uncertain capture for a terminal order requires reconciliation under the payments spec. A recorded case MUST NOT automatically fulfill or reopen an expired or cancelled order. Holds and unconsumed discount reservations are already released on cancellation/expiry and MUST NOT be reactivated by reconciliation. If authoritative provider evidence confirms that money was received for a terminal order, the admin MUST arrange and record a manual external return/refund of the actual amount received by the gateway. For combined wallet/gateway checkout, only the externally received gateway amount is returned; the released wallet contribution is not debited again. This is a payment-reconciliation exception, not an ordinary order refund. See `.specs/payments/spec.md` for the canonical provider contract.

### Requirement: Orders do not reserve product stock

Entering or leaving any order state MUST NOT reserve, commit, or release perfume stock, bottle counts, millilitre balances, or stock movements. Wallet holds are a separate payment mechanism and MUST NOT be represented as inventory.

#### Scenario: Payment does not complete

- **WHEN** an order remains pending after a failed payment attempt or is later cancelled/expired
- **THEN** no product-stock data is reserved, changed, or released

### Requirement: Shopper may directly cancel a pending-payment order

A shopper MUST be able to directly cancel their own `pending_payment` order before it is paid or expired. This is not a cancellation-request workflow and does not require admin approval. The server MUST make the order terminal as `cancelled`, record order-state history, release its active wallet hold and any unconsumed discount reservation atomically, and invalidate the current gateway authority where supported. If a previously initiated attempt is later confirmed paid, it becomes a manual reconciliation case and MUST NOT reopen or fulfill the cancelled order automatically. Another user's order MUST never be cancellable by the shopper.

#### Scenario: Shopper cancels a pending-payment order

- **WHEN** the owner cancels their own pending-payment order
- **THEN** the order becomes `cancelled`, any active wallet hold and unconsumed discount reservation are released exactly once, and the order is no longer payable

#### Scenario: Old authority is reported successful after cancellation

- **WHEN** a provider reports a verified successful receipt for an order already cancelled
- **THEN** the receipt is recorded for manual reconciliation and the order is not automatically paid or fulfilled

### Requirement: Order contact

Placing an order MUST collect the logged-in user's given name and family name and MUST use the user's currently verified canonical account phone as the purchaser phone for that order. The verified purchaser phone MUST be prefilled and MUST NOT be overridden by an unverified order-only value. The server MUST snapshot the purchaser phone on the order at creation; later account phone changes MUST NOT change the notification destination for existing orders. The form MUST offer a separate optional telephone number (an Iranian mobile or landline, normalized) as an additional order-only contact; it MUST NOT replace the verified purchaser phone. The delivery recipient phone is a distinct field sourced from the selected saved address with an optional order-specific override. The order MUST also snapshot the **recipient's given and family name**: the names entered on checkout's Recipient card when "Send to another person" is checked, otherwise the purchaser's names. The server MUST reject order creation if a required contact field is missing.

#### Scenario: Required contact field is missing

- **WHEN** a shopper submits an order without a given name, family name, or phone number
- **THEN** the order is not created

#### Scenario: Purchaser tries to override the verified phone

- **GIVEN** a logged-in shopper has a verified account phone
- **WHEN** checkout submits a different unverified phone as the purchaser SMS destination
- **THEN** the server ignores/rejects the override and snapshots the verified account phone; a separate optional telephone field remains separate

#### Scenario: Account phone changes after order creation

- **GIVEN** an order has snapshotted the purchaser's verified phone at order creation
- **WHEN** the user later verifies and changes the account phone
- **THEN** the existing order's SMS destination remains the snapshotted phone, while new orders use the new verified phone

#### Scenario: Telephone is omitted

- **WHEN** a shopper supplies the required contact fields but no telephone number
- **THEN** the order is still created if its other requirements are satisfied

### Requirement: An address is created, then selected

An address MUST be saved to the logged-in user before it can be used at checkout. V1 accepts Iranian delivery addresses only. Creating an address MUST collect a province, city, a postal code containing exactly 10 digits, full street/address text, a valid recipient phone number, and MAY include a user-facing label such as 'Home' or 'Office'. The recipient phone is required on a saved address and MUST be an Iranian mobile number canonicalized to `+989XXXXXXXXX` (landlines are not accepted in v1); an order-specific recipient-phone override follows the same rule. The province is one of Iran's 31 provinces, stored as its key from `shared/constants/provinces.ts` (the order snapshot stores the key only, and names come from the constant); the city is free text; a user keeps at most 10 saved addresses (see `.specs/profile/spec.md`; checkout reuses the profile's shared address form). Checkout copies it to the order snapshot and permits an optional order-specific recipient-phone override without editing the saved address. The logged-in user's own order-contact phone remains separate from the recipient phone. Checkout MUST list only the current user's saved addresses, MUST allow adding an address, and MUST require selecting one before order creation. If the user has a default address, checkout MUST preselect it. The order's delivery destination and recipient phone MUST remain stable after order placement by storing an order-time snapshot; later edits to a saved address MUST NOT alter an existing order.

#### Scenario: Shopper selects a saved address

- **WHEN** a shopper selects one of their saved addresses and places an order
- **THEN** the order stores a snapshot of the selected address and captures the delivery details as they were at order placement

#### Scenario: Shopper has not selected an address

- **WHEN** a shopper submits an order without a selected saved address
- **THEN** the order is not created

#### Scenario: Shopper adds an address from checkout

- **WHEN** a shopper uses the add-address control
- **THEN** the address form opens and the address is saved only after all required address fields validate

### Requirement: Checkout quote is short-lived and must be explicitly confirmed

The server MUST issue an opaque checkout quote/confirmation token with an expiry exactly five minutes after issuance. The quote is bound to the authenticated shopper, exact cart perfume-size lines and quantities, current authoritative prices, chosen saved-address snapshot and order-specific recipient/contact details, checkout locale, discount-code eligibility/reservation result, delivery fee and threshold evaluation, gift-wrap selection/fee, and complete payable total. A material change to any bound input invalidates the quote. In particular, changes to the configured delivery fee, free-delivery threshold, or gift-wrap fee MUST invalidate every unconsumed quote calculated against the prior settings, even if no value in the shopper's browser changed. Validation at order creation MUST compare the quote's configuration snapshot/revision with current persisted settings as well as recomputing the total. An expired or invalidated quote requires recalculation, display of the new complete total, and explicit shopper confirmation; a client-submitted token or total MUST NOT bypass that confirmation. Order creation MUST validate the token's owner, expiry, binding, and current data and recompute amounts in the same transaction that creates the order and related reservations/holds. A token can create at most one order.

#### Scenario: Checkout quote expires

- **GIVEN** a shopper has a valid unconsumed quote
- **WHEN** five minutes elapse before order creation
- **THEN** order creation using that quote is rejected and the shopper must receive a fresh quote and explicitly confirm the displayed total

#### Scenario: Material checkout input changes

- **GIVEN** a quote was issued for a specific cart, price, address, locale, discount, delivery, and gift-wrap configuration
- **WHEN** any bound input changes before order creation
- **THEN** the prior token cannot create the order; the server calculates a fresh quote and requires explicit confirmation

#### Scenario: Confirmation token is replayed

- **GIVEN** a quote token has already been used to create an order
- **WHEN** the same token is submitted again
- **THEN** no second order is created

### Requirement: Server-calculated and immutable order totals

The server MUST calculate the order amount from authoritative product/size prices, cart lines with validated integer quantities from 1 through 5, the threshold-based delivery policy, the gift-wrap fee when selected, and the discount rules. Client-calculated totals MUST NOT be trusted. At order creation, the server MUST persist a commercial snapshot including the checkout-selected locale (`fa` or `en`) used for transactional SMS templates, each line's perfume identity, bottle size, unit price, validated quantity (1–5), item subtotal, delivery threshold/value used, whether free delivery applied, delivery charge, gift-wrap selection and fee, applied discount and amount, and final payable total. Later changes to product prices, discount configuration, saved addresses, delivery configuration, or gift-wrap fees MUST NOT alter the snapshot for an existing order. Likewise, a perfume becoming archived or unavailable, or a bottle size being disabled, after an order is created MUST NOT alter that order's snapshot or block it from settling: a `pending_payment` order created before such a change remains payable up to its own deadline exactly as quoted. These changes only affect new cart/quote/order activity — they never retroactively invalidate or block settlement of an order that already exists. The delivery fee and free-delivery threshold are admin-configurable integer-Toman settings. They MUST both be explicitly configured before the shop accepts order creation; the application MUST NOT invent default values. Free delivery qualifies when the merchandise subtotal after discount is greater than or equal to the configured threshold. Gift-wrap and delivery charges are excluded from the qualifying subtotal. Discount rules and reservation lifecycle are defined in `.specs/discounts/spec.md`.

#### Scenario: Product price changes after order creation

- **WHEN** an admin changes a perfume price after an order is created
- **THEN** the existing order and its payment amount remain unchanged

#### Scenario: Product or size change after order creation does not block settlement

- **GIVEN** a `pending_payment` order was created while a perfume was available and its bottle size was enabled
- **WHEN** an admin later archives that perfume, marks it unavailable, or disables that bottle size, before the order's payment deadline
- **THEN** the existing order's snapshot is unchanged and it may still be paid/settled up to its own deadline exactly as quoted; only new cart/quote/order activity is affected

#### Scenario: Client submits a modified total

- **WHEN** a client submits an order total that differs from the server calculation
- **THEN** the server ignores the submitted total and uses its own calculation

#### Scenario: Price changed since last display

- **GIVEN** one or more current server prices differ from the prices last shown/acknowledged in the shopper's cart or checkout
- **WHEN** the shopper attempts to create an order
- **THEN** the server does not create the order, returns the current authoritative quote and changed line details, and the UI requires explicit confirmation of the new complete total

#### Scenario: Quote becomes stale after confirmation

- **GIVEN** the shopper explicitly confirmed a server-generated quote
- **WHEN** any price or checkout-calculation input changes before order creation
- **THEN** the server rejects the stale quote, creates no order/payment attempt, and requires the shopper to review and confirm the updated total

#### Scenario: Confirmed quote remains current

- **GIVEN** the shopper explicitly confirmed the current server-generated quote
- **AND** all quoted prices and checkout settings remain unchanged
- **WHEN** the authenticated shopper submits order creation against that quote
- **THEN** the server validates the quote and commits the order snapshot atomically before returning the created order

#### Scenario: Delivery or gift-wrap setting changes after a quote is issued

- **GIVEN** a shopper has an unconsumed checkout quote
- **WHEN** an authorized admin changes the delivery fee, free-delivery threshold, or gift-wrap fee before order creation
- **THEN** the prior quote is rejected, the server calculates a new quote from current settings, and the shopper must explicitly confirm the new complete total

#### Scenario: Delivery configuration is incomplete

- **GIVEN** the delivery fee or free-delivery threshold has not been configured by an authorized admin
- **WHEN** a shopper attempts to create an order
- **THEN** order creation is rejected with a clear configuration-unavailable error and no order or payment attempt is created

### Requirement: Historical order-line display and media retention

Each order line MUST snapshot, at order creation: the localized (Persian and English) perfume name, the selected bottle size/ml, the unit price in integer Toman, the validated quantity (1–5), the line subtotal, and the exact primary-image object key used for that perfume at order time. This snapshot is independent of later catalog edits — editing, unpublishing, archiving a perfume, or changing/removing its images MUST NOT alter the text or numeric values already stored on an existing order line.

Any media object ever referenced by a stored order line's image-key snapshot MUST NOT be physically deleted while any order line still references it, even after that image is unlinked, replaced, or removed from the perfume's live gallery. If a referenced image is nonetheless missing when an order is displayed (for example, from legacy data), the UI MUST render one fixed generic bilingual placeholder (localized "Image unavailable" / "تصویر موجود نیست") instead of a broken image or an error.

#### Scenario: Perfume edited after an order references it

- **GIVEN** an order line snapshots a perfume's localized name, size, price, quantity, and primary-image key
- **WHEN** an admin later edits, unpublishes, or archives that perfume, or changes its images
- **THEN** the existing order line's snapshotted text, numeric values, and image reference remain exactly as they were at order time

#### Scenario: Order-referenced image cannot be physically deleted

- **GIVEN** a product image's object key is referenced by at least one order line snapshot
- **WHEN** an admin removes or replaces that image in the perfume's live gallery
- **THEN** the underlying media object is retained in storage (even if unlinked from the perfume's active gallery) so historical order-line rendering continues to work

#### Scenario: Referenced historical image is missing

- **GIVEN** an order line's snapshotted image object key does not resolve to a stored media object
- **WHEN** the order is displayed to the customer or an admin
- **THEN** the UI shows the fixed generic bilingual placeholder image instead of a broken image or error

### Requirement: Discount code

The order form MUST provide an optional discount-code field. The server MUST validate and calculate the discount under `.specs/discounts/spec.md`; it MUST NOT trust client totals. The order MUST snapshot the canonical code, percentage, qualifying merchandise subtotal, and applied amount. Discount reservation creation/release/consumption MUST be transactionally coordinated with order/payment state. An unknown or ineligible code MUST NOT reduce the amount.

#### Scenario: Eligible code is applied

- **WHEN** checkout submits a valid eligible discount code
- **THEN** the server applies the discount according to the discount spec, snapshots the result, and uses the resulting payable amount for payment

#### Scenario: Discount is invalid

- **WHEN** checkout submits an ineligible or unknown code
- **THEN** the order is not created with that discount and the API returns a stable validation error; no reservation is created

### Requirement: Manual delivery fulfillment and postal tracking

V1 MUST use manual shop fulfillment and MUST NOT require a shipping-provider integration or call a postal-service API. Authorized admins MUST be able to advance an order through the defined fulfillment states using the central order transition function, strictly `paid → processing → shipped → delivered` (`paid → shipped` is forbidden). When marking an order shipped, an admin MAY enter a tracking code: trimmed, Persian digits normalized, 1–50 letters, digits or hyphens. An admin with `manage-order-fulfillment` MAY edit the code on a `shipped` or `delivered` order (audited); the edit sends no SMS and the shopper sees the current code. If a tracking code and the configured global Iran Post tracking URL prefix/template are present, the customer order detail shows the code as copyable text and a link formed by appending the URL-encoded code to the configured prefix/template (the default example is `https://tracking.post.ir/q=`). Do not call or probe the postal service, validate its TLS certificate, or infer delivery status. The tracking setting receives basic URL syntax/scheme validation only, and may use `http` or `https`; it does not require a live availability/SSL check. If no URL is configured, show the code without a link. Carrier name is not required. Tracking fields are not required to mark an order shipped.

Delivery pricing is threshold-based: the configured fee applies below the free-delivery threshold, and delivery is free when the qualifying order value meets or exceeds it. The delivery fee and threshold MUST be configured by an authorized admin before the shop accepts order creation. The qualifying value is merchandise subtotal after discounts and excludes gift wrap and delivery. The applied threshold, calculated qualifying value, free-delivery decision, and resulting charge MUST be snapshotted so subsequent configuration changes cannot alter an existing order's total.

#### Scenario: Admin marks an order shipped with a tracking code

- **WHEN** an authorized admin transitions an eligible order to `shipped` and enters a tracking code
- **THEN** the order stores the code and the customer can copy it and open the configured external Iran Post tracking page

#### Scenario: Tracking link is not configured

- **WHEN** an order has a tracking code but the external postal tracking URL is missing or invalid
- **THEN** the code remains available for copying and the UI does not display a broken or invented link

#### Scenario: No shipping integration exists

- **WHEN** an order is shipped or delivered manually by an authorized admin
- **THEN** the application does not call a carrier/postal API and only the admin's accepted transition changes the order state

### Requirement: Pre-shipment delivery correction

An authorized admin holding `manage-order-fulfillment` MAY correct a paid/`processing` order's delivery destination and/or recipient contact (recipient given and family name, address text, province chosen from the 31-province list and stored as its key, city, postal code, recipient phone) before the order transitions to `shipped`, when the shopper has contacted support about an error. The correction carries a required internal reason (3–500 characters, never shown to the shopper) and sends no SMS; the shopper sees "Updated by the shop on {date}". The **active destination** is the latest correction, otherwise the checkout snapshot. This is a fulfillment-only override: it MUST NOT change product lines, prices, discount, delivery fee, gift-wrap fee, or the payable total, and it MUST NOT re-run checkout quote/discount/delivery calculation. The original checkout-time snapshot (what the shopper actually confirmed and paid for) MUST remain readable; the correction is recorded as a distinct audited event with actor, reason, timestamp, and the corrected destination/contact fields, not as a silent overwrite. Once an order reaches `shipped`, no further delivery correction is permitted through this mechanism.

#### Scenario: Admin corrects a delivery address before shipment

- **GIVEN** a `paid` or `processing` order has not yet transitioned to `shipped`
- **WHEN** an authorized admin with `manage-order-fulfillment` submits a corrected delivery address and/or recipient phone with a reason
- **THEN** the order's active fulfillment destination is updated, the original checkout-time snapshot remains readable, and an audit event records the actor, reason, timestamp, and corrected fields

#### Scenario: Admin without permission attempts a delivery correction

- **WHEN** an admin lacking `manage-order-fulfillment` attempts to correct an order's delivery destination
- **THEN** the server denies the action and makes no change

#### Scenario: Delivery correction attempted after shipment

- **WHEN** an admin attempts a delivery correction on an order already `shipped` or `delivered`
- **THEN** the server rejects the correction; destination issues after shipment are handled outside the application in v1

### Requirement: Paid gift wrap

Checkout MUST let the shopper choose whether the order is gift wrapped and MUST store that choice on the order. Gift wrapping is an optional paid service. The fee MUST be configurable by an authorized admin as a positive integer Toman amount and MUST be added to the order total when the shopper selects gift wrap. A zero, missing, or invalid fee disables the gift-wrap choice; it does not block checkout without gift wrap. The fee and choice MUST be snapshotted on the order so later configuration changes cannot alter an existing order. If gift wrap is not selected, no gift-wrap fee is charged. Discounts apply to merchandise subtotal only; delivery and gift wrapping are excluded as specified in `.specs/discounts/spec.md`.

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

A shopper MUST be able to request cancellation of a paid or `processing` order that has not transitioned to `shipped`. The request MUST include a reason, chosen from the stable codes `changed_mind`, `ordered_by_mistake`, `delivery_too_slow`, `wrong_details` and `other`, and MAY include a note of up to 500 characters (required for `other`). A shopper may file at most **3 requests per order**. An admin MUST approve or reject the request; a rejection MUST include a reason (5–300 characters) that is shown to the shopper verbatim. The request itself does not change the order state, but the order MUST be visibly flagged in the admin Orders list and detail, and the central transition function MUST refuse `paid → processing` and `processing → shipped` with `409 cancellation_pending` while the request is pending. Approving the shopper's request is the **only** path from `paid`/`processing` to `cancelled`: there is no admin-initiated cancellation in v1. On rejection, the flag is cleared and normal fulfillment may resume. On approval, the order transitions through the central state machine to `cancelled`. A shopper MUST NOT be able to withdraw a cancellation request after submission; the pending request remains until an authorized admin approves or rejects it. This request workflow applies only to paid/processing orders before shipment. A `pending_payment` order may be directly cancelled by its owner without admin approval; there is no cancellation-request flow for that state. If the shopper does not directly cancel and the order is not successfully settled, it expires at its server-side payment deadline. Ordinary refunds MUST be initiated and processed through an admin-controlled action and are only available before shipment. V1 supports full refunds only, performed to one selected destination: either the wallet or a manual bank-card/IBAN transfer. For an order originally paid partly by wallet and partly by gateway, the selected destination receives the entire payable order total; do not split the refund by original payment sources. No separate refund state machine is used. The order remains `cancelled` while a manual transfer is pending and transitions to `refunded` only after the full refund has been completed and recorded. No ordinary refund is allowed after `shipped` or `delivered`; post-shipment/delivery exceptions are handled outside the app. Approving a cancellation creates no refund record; an admin with `issue-refunds` then chooses the method (`.specs/refunds/spec.md`). For an external bank transfer, the user provides a card or IBAN/Sheba destination after the admin chooses that method. The full destination is encrypted at rest and retained with the order/refund record for future operational reference; reads are limited to and audited for admins with `view-refund-destinations`. The value must never be logged or copied into audit payloads. An order MUST NOT be marked refunded before the transfer result and its transaction/reference are recorded.

#### Scenario: Shopper requests cancellation before shipment

- **WHEN** a shopper requests cancellation of a paid or processing order that has not shipped and provides a reason
- **THEN** a cancellation request is recorded for admin review, the order remains in its current state, the request is visible as pending, and shipment is blocked until the request is approved or rejected

#### Scenario: Admin rejects a cancellation request

- **WHEN** an authorized admin rejects a pending cancellation request with a reason
- **THEN** the rejection reason is shown to the shopper, the pending-request flag is cleared, and normal fulfillment may resume

#### Scenario: Admin approves cancellation before shipment

- **WHEN** an authorized admin approves a cancellation request for a paid or processing order that has not shipped
- **THEN** the order transitions to `cancelled` through the central transition function and any refund is handled separately through the admin-controlled refund workflow

#### Scenario: Shopper cannot withdraw a cancellation request

- **WHEN** a shopper views a cancellation request that is still pending
- **THEN** no withdraw/cancel-request action is offered; the shopper can see that admin review is pending

#### Scenario: Pending-payment order reaches its deadline

- **WHEN** a `pending_payment` order reaches its deadline without verified settlement
- **THEN** it follows the central expiry path; no shopper cancellation-request workflow is created

#### Scenario: Cancellation requested after shipment

- **WHEN** a shopper requests cancellation after the order has shipped
- **THEN** the system MUST NOT treat it as a pre-shipment cancellation or create a self-service return workflow; the shopper is directed to contact the shop, and any exception is handled manually by an admin


### Requirement: Open-order limits

A user MUST have at most three `pending_payment` orders at a time (`409 order_open_limit`) and MAY create at most ten orders per rolling hour (`429 order_rate_limited`). Cancelling or expiring a pending order frees a slot. The checks run in the order-creation transaction (`.specs/checkout/spec.md`).

#### Scenario: Cancelling frees a slot

- **GIVEN** a shopper has three pending orders
- **WHEN** they cancel one and submit a new checkout
- **THEN** the new order is created

### Requirement: Paid-order counting stops at cancellation

Rankings and badges that count successfully paid orders (Best seller in `.specs/catalog-browsing/spec.md`, the review Buyer badge in `.specs/reviews/spec.md`) MUST count an order only while `paid_at IS NOT NULL` and its state is neither `cancelled` nor `refunded`. A cancelled purchase is not a sale and can never return.

## Tax, receipt, gift-message, and payment-fee scope

V1 has no in-app tax/VAT calculation, separate tax line, or formal invoice-generation feature. Do not add tax fields, tax calculations, or an invoice-generation workflow. Order confirmation and order details MUST show the itemized configured order total and payment/order references where available. This product scope does not waive or determine any external legal/tax obligations.

The shop absorbs payment-provider processing fees. The shopper MUST NOT be charged a separate provider-processing surcharge. Gift wrapping is paid packaging only; V1 MUST NOT collect a personalized gift message/card message or add a message-printing workflow.

The payable total is merchandise subtotal minus the approved discount, plus the configured delivery charge (or zero when the free-delivery threshold applies), plus the configured gift-wrap fee when selected. No other tax or provider-fee line is added by the application.
