# Spec Delta

## ADDED Requirements

### Requirement: Profile navigation matches Figma

The profile area MUST use the Figma Profile nav component for Account, Addresses, Wallet, Orders, and Favorites. Profile UI MUST be responsive.

#### Scenario: Signed-in shopper opens profile navigation

- **WHEN** a signed-in shopper opens the profile area
- **THEN** Profile nav shows Account, Addresses, Wallet, Orders, and Favorites

### Requirement: Profile empty states

When a profile region has no items, the UI MUST show the matching Figma empty state: addresses, orders, favorites, or wallet as applicable.

#### Scenario: Shopper has no favorites

- **WHEN** a signed-in shopper opens Favorites and has no favorites
- **THEN** the empty favorites state is shown

#### Scenario: Shopper has no orders

- **WHEN** a signed-in shopper opens Orders and has no orders
- **THEN** the empty orders state is shown

#### Scenario: Shopper has no addresses

- **WHEN** a signed-in shopper opens Addresses and has no addresses
- **THEN** the empty addresses state is shown
