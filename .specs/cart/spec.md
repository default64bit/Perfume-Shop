# cart

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

A browser-persisted cart of perfume-and-bottle-size lines. Any available perfume can be added in any globally enabled bottle size. Each unique perfume-size combination has a maximum quantity of one. The cart remains browser-only for seven days after its most recent save; v1 MUST NOT add server-side cart persistence or cross-device synchronization. The browser maintains a guest cart and, when needed, a browser-local cart namespace for the currently signed-in account so a guest cart can merge with that account's prior local cart on sign-in. Every browser-local cart expires seven days after its most recent save.

## Requirements

### Requirement: Visitors add perfume bottles to the cart

A visitor MUST be able to add an available perfume and a globally enabled bottle size to the cart. Each line MUST represent one unique perfume plus one bottle size, and its quantity MUST be exactly one. The same perfume MUST be able to appear in one cart as more than one line when bottle sizes differ. A perfume marked unavailable MUST NOT be added to a new cart. A repeat add of an already-present perfume-size combination MUST NOT create a duplicate line or increase quantity above one. The precise feedback shown for a repeated add remains an open UX decision in `.specs/decision-log.md`.

#### Scenario: Visitor adds a bottle

- **WHEN** a visitor adds any globally enabled bottle size of an available perfume
- **THEN** the cart has one line for that perfume and that bottle size, with quantity one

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

The cart MUST have its own page. That page MUST show each line's perfume, bottle size, and current authoritative price. Each line has quantity one; a quantity increment/decrement control MUST NOT be shown unless the product owner changes this rule.

#### Scenario: Visitor opens the cart page

- **WHEN** a visitor opens the cart page and the cart has lines
- **THEN** each line shows the perfume, bottle size, and price

### Requirement: Cart is stored in the browser for one week

The cart MUST be stored in the visitor's browser and MUST still be there after a refresh. Each guest or account-namespaced browser cart MUST expire one week after it was last saved. An expired browser cart MUST be empty. V1 MUST NOT store cart lines server-side and MUST NOT synchronize cart contents between browsers/devices.

#### Scenario: Visitor refreshes the cart page

- **WHEN** a visitor refreshes the cart page before the cart expires
- **THEN** the same lines are still in the cart

#### Scenario: Cart is older than one week

- **WHEN** a visitor opens a cart whose last save was more than one week ago
- **THEN** the browser cart is empty

### Requirement: Cart behavior for unavailable perfumes

Opening the cart MUST NOT remove an unavailable perfume line automatically. If a perfume in the cart is marked unavailable, the line MUST remain visible with a clear warning and an explicit remove action. Checkout MUST be blocked until the shopper removes all unavailable lines. This is a catalog/purchasing rule, never a stock rule.

#### Scenario: A perfume becomes unavailable while in the cart

- **WHEN** an admin marks a perfume unavailable after it was added to the cart
- **THEN** its line remains visible with an unavailable warning, can be removed, and prevents checkout while it remains

#### Scenario: Shopper removes an unavailable line

- **WHEN** the shopper removes every unavailable line from the cart
- **THEN** checkout may continue if all other checkout requirements are satisfied

### Requirement: Guest cart merges on sign-in

When a guest signs in, the guest cart MUST merge with the user's existing cart. Lines are keyed by perfume and bottle size. Since the maximum quantity is one, a matching combination remains one line and a non-matching combination is retained as a separate line. The resulting cart MUST contain no duplicate perfume-size combinations. The account cart is browser-local and keyed to the currently authenticated user; it is not stored server-side and does not synchronize across browsers/devices. The merge MUST be written locally and the guest cart MUST NOT be cleared until the merge has succeeded.

#### Scenario: Guest signs in with matching cart lines

- **WHEN** the guest cart and user's existing cart both contain the same perfume-size combination
- **THEN** the merged cart contains one line for that combination with quantity one

#### Scenario: Guest signs in with different bottle sizes

- **WHEN** the guest cart and user's existing cart contain different sizes of the same perfume
- **THEN** the merged cart retains one line for each distinct perfume-size combination

### Requirement: Checkout asks a guest to log in

A visitor who is not logged in and continues to checkout MUST be asked to log in before checkout continues. The design chooses whether that ask is a login dialog or a redirect to the login page. Checkout MUST NOT continue until the visitor has an authenticated session.

#### Scenario: Guest continues to checkout

- **WHEN** a visitor without an authenticated session continues to checkout
- **THEN** the visitor is shown a login dialog or sent to the login page, according to the design, and checkout does not continue

#### Scenario: Logged-in visitor continues to checkout

- **WHEN** a visitor with an authenticated session continues to checkout
- **THEN** checkout continues without asking them to log in again
