# cart

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

A browser-persisted cart of perfume and bottle-size lines. Any available perfume can be added in any globally enabled bottle size. Product availability is separate from stock; unavailable-product behavior for existing cart lines is tracked in `.specs/decision-log.md`. Checkout asks a guest to log in. Sign-in itself stays in the authentication spec. Stock rules live in the inventory spec.

## Requirements

### Requirement: Visitors add perfume bottles to the cart

A visitor MUST be able to add an available perfume and a globally enabled bottle size to the cart. The same perfume MUST be able to appear in one cart as more than one line when the bottle sizes differ. Each line MUST be one perfume plus one bottle size.

#### Scenario: Visitor adds a bottle

- **WHEN** a visitor adds any globally enabled bottle size of an available perfume
- **THEN** the cart has a line for that perfume and that bottle size

#### Scenario: Visitor adds another size of the same perfume

- **WHEN** a visitor adds a different bottle size of a perfume already in the cart
- **THEN** the cart keeps both lines

### Requirement: Cart page

The cart MUST have its own page. That page MUST show each line's perfume and bottle size.

#### Scenario: Visitor opens the cart page

- **WHEN** a visitor opens the cart page and the cart has lines
- **THEN** each line shows the perfume and the bottle size that were picked

### Requirement: Cart is stored in the browser for one week

The cart MUST be stored in the visitor's browser and MUST still be there after a refresh. The stored cart MUST expire one week after it was last saved. An expired cart MUST be empty.

#### Scenario: Visitor refreshes the cart page

- **WHEN** a visitor refreshes the cart page before the cart expires
- **THEN** the same lines are still in the cart

#### Scenario: Cart is older than one week

- **WHEN** a visitor opens a cart whose last save was more than one week ago
- **THEN** the cart is empty

### Requirement: Cart lines are not limited by stock

Opening the cart MUST NOT remove a line or show an out-of-stock notice because of stock quantities; stock is not tracked. Behavior when an admin has separately marked a perfume unavailable is a distinct product-availability rule and remains open in `.specs/decision-log.md`. Agents MUST NOT treat an unavailable state as a stock count.

#### Scenario: Visitor opens the cart with available items

- **WHEN** a visitor opens the cart and every saved perfume remains available
- **THEN** every saved line remains in the cart and no out-of-stock notice is shown

### Requirement: Checkout asks a guest to log in

A visitor who is not logged in and continues to checkout MUST be asked to log in before checkout continues. The design chooses whether that ask is a login dialog or a redirect to the login page. Checkout MUST NOT continue until the visitor has an authenticated session.

#### Scenario: Guest continues to checkout

- **WHEN** a visitor without an authenticated session continues to checkout
- **THEN** the visitor is shown a login dialog or sent to the login page, according to the design, and checkout does not continue

#### Scenario: Logged-in visitor continues to checkout

- **WHEN** a visitor with an authenticated session continues to checkout
- **THEN** checkout continues without asking them to log in again
