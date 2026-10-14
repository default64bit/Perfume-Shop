# Spec Delta

## ADDED Requirements

### Requirement: Unavailable is not stock

Marking a perfume unavailable MUST NOT be implemented as a stock count, reservation, or millilitre balance. The inventory rules that forbid stock tracking remain in force. Unavailable is a catalog availability flag owned by the products spec.

#### Scenario: Admin marks a perfume unavailable

- **WHEN** an admin marks a perfume unavailable
- **THEN** the system still stores no quantity on hand, bottle count, millilitre balance, reservation, or stock-movement ledger for that perfume

## MODIFIED Requirements

### Requirement: Nothing is out of stock

A perfume or bottle size MUST NOT be treated as out of stock because a count is zero or a millilitre balance is too small. A size MUST NOT be hidden or refused for those reasons. A perfume an admin has marked unavailable follows the products and catalog-browsing specs and is not an out-of-stock stock state.

#### Scenario: Shopper selects a size

- **WHEN** a shopper selects any offered bottle size of a perfume that is not marked unavailable
- **THEN** that size can be selected
