# Spec Delta

## ADDED Requirements

### Requirement: Admin may mark a perfume unavailable

An admin who has the corresponding permission MUST be able to mark a perfume unavailable and mark it available again. Unavailable is a withdrawal from purchase. It MUST NOT create or change any stock count. Marking unavailable MUST NOT delete the perfume.

#### Scenario: Permitted admin marks a perfume unavailable

- **WHEN** an admin with the corresponding permission marks a perfume unavailable
- **THEN** that perfume is unavailable for purchase and no stock balance is created or changed

#### Scenario: Permitted admin marks a perfume available again

- **WHEN** an admin with the corresponding permission marks an unavailable perfume available
- **THEN** that perfume can be ordered again in every offered bottle size

### Requirement: Unavailable perfume is not orderable

An unavailable perfume MUST NOT be added to the cart and MUST NOT be ordered. The product page and list presentations MUST show the unavailable state from the Figma Shop product component.

#### Scenario: Shopper tries to add an unavailable perfume

- **WHEN** a shopper tries to add an unavailable perfume to the cart
- **THEN** the perfume is not added and the unavailable state is shown
