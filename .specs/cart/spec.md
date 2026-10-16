# cart

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

A single browser-local cart of perfume-and-bottle-size lines. The cart is not owned by a user account and does not change when a person signs in, signs out, or signs into a different account in the same browser profile. It persists for seven days after its most recent save. It is not stored server-side and is not synchronized across browsers/devices.

This is an intentional product choice: people using the same browser profile see the same cart. No account-specific cart is fetched or merged. An order is associated with the authenticated account that completes checkout, not with ownership of the browser cart.

## Requirements

### Requirement: Visitors add perfume bottles to the cart

A visitor MUST be able to add a published, available perfume and a globally enabled bottle size to the cart. Each line MUST represent one unique perfume plus one bottle size, and its quantity MUST be exactly one. The same perfume MUST be able to appear in one cart as more than one line when bottle sizes differ. An unavailable or archived perfume MUST NOT be newly added. A repeated add of an already-present perfume-size combination MUST NOT create a duplicate line or increase quantity above one. The exact user-visible feedback for repeated add remains unresolved in `.specs/decision-log.md`.

#### Scenario: Visitor adds a bottle

- **WHEN** a visitor adds any globally enabled bottle size of a published, available perfume
- **THEN** the cart has one line for that perfume and bottle size, with quantity one

#### Scenario: Visitor adds another size of the same perfume

- **WHEN** a visitor adds a different bottle size of a perfume already in the cart
- **THEN** the cart keeps a separate line for each selected size, each with quantity one

#### Scenario: Visitor tries to add the same perfume-size combination twice

- **WHEN** a perfume-size combination already exists in the cart and the visitor attempts to add it again
- **THEN** the cart still contains exactly one line for that combination and its quantity remains one

#### Scenario: Visitor tries to add an unavailable perfume

- **WHEN** a visitor tries to add a perfume marked unavailable
- **THEN** the cart is not changed and the UI communicates that the perfume cannot currently be purchased

### Requirement: Cart page

The cart MUST have its own page. It MUST show each line's perfume, bottle size, and current authoritative price. Each line has quantity one; a quantity increment/decrement control MUST NOT be shown. The total shown in the cart is a current estimate; the server MUST recalculate authoritative prices, configured fees, discounts, and delivery at order creation.

### Requirement: Cart is stored in one browser-local key for one week

The cart MUST be stored in the browser and MUST still be there after refresh. It MUST be independent of authentication state and MUST remain unchanged when the user signs in, signs out, or changes accounts in the same browser profile. It MUST expire seven days after its most recent save; an expired cart becomes empty. V1 MUST NOT store cart lines server-side, synchronize cart contents across browsers/devices, or create separate account-specific carts/namespaces.

Because the cart is browser-local and intentionally shared by browser sessions, any person using the same browser profile can see its cart contents. The application MUST NOT describe the cart as private to a user account. Order history and account-owned data remain protected and MUST be fetched only for the authenticated order owner.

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
- **THEN** the sign-in dialog/page is shown and order creation is blocked until authentication succeeds; the cart remains unchanged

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
