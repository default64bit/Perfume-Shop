# catalog-browsing

## Purpose

Public catalog access for the perfume shop: browsing, search, and filtering without an account. Relocated from constitution 1.0.0 Principle II so the rule stays governed there and the feature requirement lives here.

## Requirements

### Requirement: Guest catalog access

Product browsing, search, and filtering MUST work without an account.

#### Scenario: Visitor browses without signing in

- **WHEN** a visitor opens a product, category, search, or filter view without an authenticated session
- **THEN** the catalog responds with the same public catalog data an authenticated shopper would see for that view
