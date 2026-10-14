# Spec Delta

## ADDED Requirements

### Requirement: Order status presentation matches Figma

Wherever an order state is shown to a shopper, the UI MUST use the Figma Order status and Order card components for that state in the order state machine.

#### Scenario: Shopper views an order in processing

- **WHEN** a signed-in shopper views an order whose state is `processing`
- **THEN** the Order status and Order card show the processing variant

### Requirement: Checkout fields use Figma form components

Checkout forms MUST use the Figma Checkout field, Checkbox, and Address option components under the imported tokens. Checkout MUST be responsive.

#### Scenario: Shopper selects an address at checkout

- **WHEN** a shopper selects a saved address at checkout
- **THEN** the Address option selected variant is shown for that address
