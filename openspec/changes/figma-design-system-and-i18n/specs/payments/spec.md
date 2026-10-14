# Spec Delta

## ADDED Requirements

### Requirement: Payment UI respects locale and shared components

Payment-related shopper UI (checkout payment choice, redirect messaging, wallet charge entry) MUST use the imported design-system tokens and shared Figma form components. Copy MUST follow the active locale from the internationalization spec. Gateway behavior in this capability is otherwise unchanged.

#### Scenario: Shopper starts payment in Farsi

- **WHEN** a shopper with locale `fa` starts a payment from checkout
- **THEN** payment-related chrome strings are Farsi and RTL while gateway calls still go through `PaymentProvider`
