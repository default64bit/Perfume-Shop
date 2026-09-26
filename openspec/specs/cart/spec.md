# cart

## Purpose

Guest cart behavior for the perfume shop. Relocated from constitution 1.0.0 Principle II, which allowed a guest cart without specifying one persistence mechanism.

## Requirements

### Requirement: Guest cart

Adding items to a cart MAY work for guests (cart persisted client-side or to an anonymous session). Whichever option is used, the system MUST persist the guest cart in exactly one of those two places.

#### Scenario: Guest adds a variant

- **WHEN** a shopper without an account adds a variant to the cart
- **THEN** the cart retains that line either in client-side storage or in an anonymous session
