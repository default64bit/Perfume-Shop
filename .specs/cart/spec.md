# cart

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

A single browser-local cart of perfume-and-bottle-size lines. The cart is not owned by a user account and does not change when a person signs in, signs out, or signs into a different account in the same browser profile. It persists for seven days after its most recent save. It is not stored server-side and is not synchronized across browsers/devices.

This is an intentional product choice: people using the same browser profile see the same cart. No account-specific cart is fetched or merged. An order is associated with the authenticated account that completes checkout, not with ownership of the browser cart.

## Requirements

### Requirement: Visitors add perfume bottles to the cart

A visitor MUST be able to add a published, available perfume and a globally enabled bottle size to the cart. Each line MUST represent one unique perfume plus one bottle size and MUST have an integer quantity from 1 through 5. Adding a different size of the same perfume creates a separate line. Adding an already-present perfume-size combination increments that line by one while its quantity is below 5; it MUST NOT create a duplicate line. If its quantity is already 5, the cart remains unchanged and the user sees a localized maximum-quantity message. An unavailable or archived perfume MUST NOT be newly added.

#### Scenario: Visitor adds a bottle

- **WHEN** a visitor adds any globally enabled bottle size of a published, available perfume
- **THEN** the cart has one line for that perfume and bottle size, with quantity one

#### Scenario: Visitor adds another size of the same perfume

- **WHEN** a visitor adds a different bottle size of a perfume already in the cart
- **THEN** the cart keeps a separate line for each selected size, each initially with quantity one

#### Scenario: Visitor adds an existing perfume-size combination again

- **WHEN** a perfume-size line has quantity below 5 and the visitor adds the same combination again
- **THEN** the existing line quantity increments by one and no duplicate line is created

#### Scenario: Visitor reaches the maximum quantity

- **WHEN** a perfume-size line already has quantity 5 and the visitor attempts to add it again or increment it
- **THEN** the quantity stays at 5, no duplicate line is created, and a localized message explains the maximum

#### Scenario: Visitor removes a line using the quantity control

- **WHEN** a cart line has quantity 1
- **THEN** its decrement control is represented by a trash/remove action; activating it removes the entire line

#### Scenario: Visitor decrements a line with quantity above one

- **WHEN** a cart line has quantity from 2 through 5 and the visitor decrements it
- **THEN** its quantity decreases by exactly one and never goes below one

#### Scenario: Visitor tries to add an unavailable perfume

- **WHEN** a visitor tries to add a perfume marked unavailable
- **THEN** the cart is not changed and the UI communicates that the perfume cannot currently be purchased

### Requirement: Cart page

The cart MUST have its own page, `/cart` (layout, states and the checkout gate in `.specs/checkout/spec.md`, "Cart page"). It MUST show each line's perfume, bottle size, last-observed unit price, quantity, and line subtotal. A quantity increment/decrement control MUST be shown. Increment MUST be disabled at 5. When quantity is 1, the decrement control MUST use a trash/remove icon and remove the line on activation; at quantities 2–5 it decrements by one. The cart total is an estimate; the server MUST recalculate authoritative prices, configured fees, discounts, and delivery before order creation. A price snapshot stored in browser state is informational/comparison data only and MUST never be trusted for payment calculation. When current server-authoritative prices differ from prices last shown/acknowledged by the shopper, checkout MUST display changed lines and the new complete total and require explicit confirmation before order creation. If a price changes again before order creation, the server MUST reject the stale quote and require a new confirmation. Quantity controls MUST enforce the same 1–5 invariant in browser state, and checkout validation MUST reject tampered quantities outside this range.

### Requirement: Cart is stored in one browser-local key for one week

The cart MUST be stored in the browser and MUST still be there after refresh. It MUST be independent of authentication state and MUST remain unchanged when the user signs in, signs out, or changes accounts in the same browser profile. It MUST expire seven days after its most recent save; an expired cart becomes empty. V1 MUST NOT store cart lines server-side, synchronize cart contents across browsers/devices, or create separate account-specific carts/namespaces.

Because the cart is browser-local and intentionally shared by browser sessions, any person using the same browser profile can see its cart contents. The application MUST NOT describe the cart as private to a user account. A separate shared-browser cart notice is not required in v1. Order history and account-owned data remain protected and MUST be fetched only for the authenticated order owner.

#### Scenario: Visitor refreshes the cart page

- **WHEN** a visitor refreshes the cart page before the cart expires
- **THEN** the same cart lines remain

#### Scenario: Visitor signs in or out

- **WHEN** a user signs in, signs out, or signs into a different account in the same browser profile
- **THEN** the browser-local cart contents do not change and no account-specific cart is fetched or merged

#### Scenario: Cart is older than one week

- **WHEN** a visitor opens a cart whose last save was more than one week ago
- **THEN** the browser cart is empty

### Requirement: Cart handles unavailable or archived perfumes

Opening the cart MUST NOT automatically remove an unavailable perfume line. If a perfume in the cart is marked unavailable, the line MUST remain visible with a clear warning and explicit remove action. Checkout MUST be blocked until all unavailable lines are removed. If a perfume becomes archived or is otherwise no longer purchasable, checkout MUST also be blocked for that line and provide a clear remove action. This is a catalog/purchasing rule, never a stock rule.

#### Scenario: A perfume becomes unavailable while in the cart

- **WHEN** an admin marks a perfume unavailable after it was added
- **THEN** the line remains visible with a warning, can be removed, and prevents checkout while it remains

#### Scenario: Shopper removes unavailable lines

- **WHEN** the shopper removes every non-purchasable line
- **THEN** checkout may continue if all other checkout requirements are satisfied

### Requirement: Checkout requires authentication without changing the cart

A guest who continues to checkout MUST be asked to sign in through the authentication flow before an order can be created. Opening the sign-in dialog or completing sign-in MUST NOT clear, namespace, merge, or otherwise change the browser-local cart. The server MUST associate the order with the authenticated account that submits checkout and MUST not infer order ownership from browser storage.

#### Scenario: Guest continues to checkout

- **WHEN** a guest continues to checkout
- **THEN** the global sign-in dialog opens with a `checkout` sign-in intent (a visitor arriving by deep link to `/checkout` is redirected to `/sign-in?redirect=/checkout` instead), order creation is blocked until authentication succeeds, and the cart remains unchanged; after sign-in the shopper lands on `/checkout`

#### Scenario: Shopper completes sign-in

- **WHEN** a guest successfully signs in and returns to checkout
- **THEN** the same browser-local cart is still available for checkout

### Requirement: Cart clears purchased lines only after order creation succeeds

When the server successfully creates an order and persists its immutable item/price snapshot, the client MUST remove the lines included in that created order from the browser cart. If order creation fails, validation fails, or the server reports a configuration error before creating the order, the cart MUST remain unchanged. Payment failure after order creation MUST NOT recreate cart lines automatically; the pending order owns that purchase attempt.

#### Scenario: Order creation succeeds

- **WHEN** an authenticated checkout request successfully creates an order from the current cart
- **THEN** the included cart lines are removed locally only after the client receives the created order response

#### Scenario: Order creation fails

- **WHEN** server validation or order creation fails without creating an order
- **THEN** the cart remains unchanged


### Requirement: Cart size limits and header dropdown (shop-page effort)

A browser-local cart holds at most 20 lines (a perfume-size pair is one line; the maximum bottle count is therefore 100). The header dropdown specified in `.specs/shop-page/spec.md` stays: lines show their unit price, an estimated subtotal covers purchasable lines only, and its footer gains **View cart** (outline) and **Checkout** (primary, blocked by the cart page's rules). The interim phone cart drawer is removed; the phone Cart tab links to `/cart` (Orders effort, `.specs/checkout/spec.md`). The dropdown learns availability, archive and disabled-size status and current prices through a no-store availability check; a changed price is displayed but the stored last-observed price is only replaced on add and at checkout acknowledgement.

### Requirement: Cart handles disabled global bottle sizes

If an admin disables a bottle size that is already in the browser-local cart, the existing line MUST remain visible with a localized unavailable-size warning and explicit remove action. The disabled size MUST NOT be offered for new selections or additions, and checkout MUST be blocked until the line is removed. Removing the line is the only v1 cart action needed; the system does not silently remove it or rewrite its historical last-observed price. Historical orders are unaffected.

