# cart

## Purpose

A browser-persisted cart of perfume and bottle-size lines. Opening the cart checks stock and removes unavailable lines. Checkout asks a guest to log in. Sign-in itself stays in the authentication spec.

## Requirements

### Requirement: Visitors add perfume bottles to the cart

A visitor MUST be able to add a perfume and a bottle size to the cart. The same perfume MUST be able to appear in one cart as more than one line when the bottle sizes differ. Each line MUST be one perfume plus one bottle size.

#### Scenario: Visitor adds a bottle

- **WHEN** a visitor adds an in-stock bottle size of a perfume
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

### Requirement: Opening the cart checks availability

Opening the cart MUST send a request that checks each line's perfume and bottle size. A line MUST be removed when that bottle is out of stock or that perfume is out of stock. The visitor MUST be notified that some products are out of stock and were removed. Lines that are still available MUST stay in the cart.

#### Scenario: A picked bottle is out of stock

- **WHEN** a visitor opens the cart and a line's bottle size or perfume is out of stock
- **THEN** that line is removed, the remaining lines stay, and the visitor is told that some products are out of stock and were removed

#### Scenario: Every line is still available

- **WHEN** a visitor opens the cart and every line's perfume and bottle size are still available
- **THEN** no line is removed and no out-of-stock notice is shown

### Requirement: Checkout asks a guest to log in

A visitor who is not logged in and continues to checkout MUST be asked to log in before checkout continues. The design chooses whether that ask is a login dialog or a redirect to the login page. Checkout MUST NOT continue until the visitor has an authenticated session.

#### Scenario: Guest continues to checkout

- **WHEN** a visitor without an authenticated session continues to checkout
- **THEN** the visitor is shown a login dialog or sent to the login page, according to the design, and checkout does not continue

#### Scenario: Logged-in visitor continues to checkout

- **WHEN** a visitor with an authenticated session continues to checkout
- **THEN** checkout continues without asking them to log in again
