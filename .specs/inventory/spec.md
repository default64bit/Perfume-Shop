# inventory

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

The shop does not track stock. Supply of all enabled perfumes and bottle sizes is unlimited, and a purchase does not reduce a balance. An explicit admin-controlled Unavailable state may withdraw a perfume from sale, but this is a catalog/purchasing control—not stock tracking. Product fields, purchase availability, and bottle sizes live in the products spec.

## Requirements

### Requirement: No stock of any kind

The system MUST NOT store a quantity on hand, a bottle count, a millilitre balance, a reservation, or a stock-movement ledger for a perfume or a bottle size.

#### Scenario: A perfume is added

- **WHEN** an admin adds a perfume
- **THEN** the perfume has no stock balance and no per-size count

#### Scenario: A bottle size is added

- **WHEN** an admin adds a bottle size
- **THEN** that size has no count

### Requirement: Purchases do not change a balance

Buying a perfume in a bottle size MUST NOT reduce any quantity. Two purchases of the same perfume and size MUST both succeed.

#### Scenario: Shopper buys a 30 ml bottle

- **WHEN** a shopper buys one 30 ml bottle of a perfume
- **THEN** no perfume balance and no bottle count changes

#### Scenario: Two purchases of the same size

- **WHEN** two shoppers buy the same perfume in the same bottle size
- **THEN** both purchases succeed

### Requirement: Nothing is out of stock

A perfume or bottle size MUST NOT be treated as out of stock based on a count. A size MUST NOT be hidden or refused because a count is zero or a millilitre balance is too small. An admin-controlled Unavailable state, if applied to a perfume, is separate from inventory and may prevent purchase as specified in the products spec.

#### Scenario: Shopper selects a size

- **WHEN** a shopper selects any offered bottle size of any perfume
- **THEN** that size can be selected

### Requirement: Admins do not adjust stock

The admin panel MUST NOT offer an action that adds, subtracts, or sets a stock balance.

#### Scenario: Admin manages a perfume

- **WHEN** an admin edits a perfume or a bottle size
- **THEN** there is no stock balance to change
