# cart

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

A browser-persisted cart of perfume and bottle-size lines. Any perfume can be added in any offered bottle size. Checkout asks a guest to log in. Sign-in itself stays in the authentication spec. Stock rules live in the inventory spec.

## Requirements

### Requirement: Visitors add perfume bottles to the cart

A visitor MUST be able to add a perfume and a bottle size to the cart. The same perfume MUST be able to appear in one cart as more than one line when the bottle sizes differ. Each line MUST be one perfume plus one bottle size.

#### Scenario: Visitor adds a bottle

- **WHEN** a visitor adds any offered bottle size of any perfume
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

Opening the cart MUST NOT remove a line because a perfume or bottle size is out of stock, and MUST NOT tell the visitor that a product is out of stock. A saved line for a perfume and an offered bottle size MUST stay in the cart.

#### Scenario: Visitor opens the cart

- **WHEN** a visitor opens the cart
- **THEN** every saved line is still there and no out-of-stock notice is shown

### Requirement: Checkout asks a guest to log in

A visitor who is not logged in and continues to checkout MUST be asked to log in before checkout continues. The design chooses whether that ask is a login dialog or a redirect to the login page. Checkout MUST NOT continue until the visitor has an authenticated session.

#### Scenario: Guest continues to checkout

- **WHEN** a visitor without an authenticated session continues to checkout
- **THEN** the visitor is shown a login dialog or sent to the login page, according to the design, and checkout does not continue

#### Scenario: Logged-in visitor continues to checkout

- **WHEN** a visitor with an authenticated session continues to checkout
- **THEN** checkout continues without asking them to log in again
