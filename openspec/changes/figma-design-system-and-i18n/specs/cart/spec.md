# Spec Delta

## ADDED Requirements

### Requirement: Empty cart state

When the cart has no lines, the cart page MUST show the empty cart state from the Figma Components empty-state set.

#### Scenario: Visitor opens an empty cart

- **WHEN** a visitor opens the cart page and the cart has no lines
- **THEN** the empty cart state is shown

### Requirement: Cart UI uses Figma cart components

The cart page and cart dropdown MUST use the Figma Cart dropdown and related Components page patterns. Cart UI MUST be responsive, including use of Mobile nav where the public chrome requires it.

#### Scenario: Visitor opens the cart dropdown

- **WHEN** a visitor opens the cart dropdown from the Header
- **THEN** the dropdown matches the Figma Cart dropdown structure under the imported tokens
