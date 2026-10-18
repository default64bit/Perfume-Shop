# profile

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

The signed-in shopper's profile: wallet balance and charging, placed orders with status and payment transaction, and favorite perfumes. Charging the wallet uses the payment provider in the payments spec. Order states live in the orders spec. Favorite counts feed the popular and suggested orders in the catalog-browsing spec.

## Requirements

### Requirement: Profile requires a session

An authenticated user MUST have a profile page. A visitor without an authenticated session MUST NOT open that page until they have signed in.

#### Scenario: Signed-in shopper opens the profile

- **WHEN** an authenticated user opens the profile page
- **THEN** the profile page is shown

#### Scenario: Guest opens the profile

- **WHEN** a visitor without an authenticated session opens the profile page
- **THEN** the profile page is not shown: the server redirects (302) to `/sign-in?redirect=<profile path>`, and after signing in the visitor lands on the profile (see `.specs/authentication/spec.md`)

### Requirement: Wallet balance

The profile MUST show that user's wallet balance. A new user MUST start at a zero balance.

#### Scenario: Shopper reads the balance

- **WHEN** a signed-in shopper opens the profile
- **THEN** the profile shows that shopper's wallet balance

### Requirement: Charge the wallet

The profile MUST let the user add funds to the wallet. The charge MUST be paid through the payment provider in the payments spec. The balance MUST increase only after that payment is verified. A failed or unverified charge MUST leave the balance unchanged. Card data MUST NOT be collected by the shop.

#### Scenario: Charge is verified

- **WHEN** a signed-in shopper charges the wallet and the payment provider verification succeeds
- **THEN** the wallet balance increases by the charged amount

#### Scenario: Charge is not verified

- **WHEN** a signed-in shopper starts a wallet charge and verification does not succeed
- **THEN** the wallet balance stays the same

### Requirement: Orders and their transactions

The profile MUST list the orders that user placed. Each order MUST show its state from the order state machine and the payment transaction for that order.

#### Scenario: Shopper reviews an order

- **WHEN** a signed-in shopper opens the profile and that shopper has placed an order
- **THEN** the order is listed with its current state and its payment transaction

#### Scenario: Another shopper's order

- **WHEN** a signed-in shopper opens the profile
- **THEN** orders placed by other users are not listed

### Requirement: Favorite perfumes

A signed-in shopper MUST be able to save a published perfume as a favorite and remove that favorite. The profile MUST list the shopper's current favorites. A guest who clicks the favorite control MUST be shown the sign-in dialog; the favorite MUST NOT be saved before authentication succeeds. The sign-in dialog MUST preserve the intended favorite action; after successful sign-in, the application MUST complete the original favorite action automatically if the target perfume remains published, without requiring a second click. If the perfume is no longer published when authentication completes, the favorite MUST NOT be created and the UI MUST explain that the action is no longer available. Favoriting a published perfume MUST remain allowed when that perfume is marked unavailable, because availability is separate from catalog visibility. Favorite data is account-owned and counted once per user/perfume for Suggested ranking. The favorite list MUST be ordered by most-recently-favorited first. If a favorited perfume is archived, retain the favorite record and show a localized non-linked “No longer listed” row with a remove action. Archived perfumes MUST be excluded from Suggested ranking while archived; if republished, the retained favorite becomes eligible for ranking again.

#### Scenario: Shopper saves a favorite

- **WHEN** a signed-in shopper marks a perfume as a favorite
- **THEN** that perfume appears in the favorite list on the profile

#### Scenario: Shopper removes a favorite

- **WHEN** a signed-in shopper removes a favorite
- **THEN** that perfume is no longer in the favorite list on the profile

#### Scenario: Guest tries to save a favorite

- **WHEN** a visitor without an authenticated session clicks the favorite control
- **THEN** a sign-in dialog opens and no favorite is saved before authentication succeeds

#### Scenario: Guest favorite action resumes after sign-in

- **GIVEN** a guest opens the sign-in dialog by clicking Favorite on a published perfume
- **WHEN** authentication succeeds and the perfume remains published
- **THEN** the original favorite action completes once, and the user does not need to click Favorite again

#### Scenario: Shopper favorites an unavailable perfume

- **WHEN** an authenticated shopper favorites a published perfume marked unavailable
- **THEN** the favorite is saved and the perfume remains in the shopper's favorites without becoming purchasable

#### Scenario: A favorited perfume is archived

- **WHEN** an admin archives a perfume that a shopper has favorited
- **THEN** the favorite is retained, shown as a localized non-linked ‘No longer listed’ row with a remove action, and excluded from Suggested ranking while archived

#### Scenario: A previously archived perfume is republished

- **WHEN** a perfume is republished and still has a user's retained favorite
- **THEN** the existing favorite appears as a normal link and counts toward Suggested ranking again


### Requirement: Edit profile identity

A signed-in user MUST be able to edit their given name and family name. A change to the account's sign-in phone MUST require a successful OTP verification to the new Iranian mobile number before the new number replaces the old one. The new number MUST be canonicalized to `+989XXXXXXXXX` and MUST NOT already be assigned to another active or retained account. A phone change preserves the same account ID, order history, reviews, favorites, and wallet. Existing order snapshots MUST NOT be rewritten. A phone change MUST invalidate any Telegram notification subscription whose phone binding no longer matches until that subscription is verified again.

#### Scenario: User changes their sign-in phone

- **WHEN** a user requests a new sign-in phone and completes OTP verification for a unique valid number
- **THEN** the same account is updated to the canonical new number and its existing data remains attached

#### Scenario: New phone is not verified or already belongs to an account

- **WHEN** phone verification fails or the normalized number is already in use
- **THEN** the phone change is rejected and the existing account phone remains unchanged

### Requirement: Manage saved addresses

A signed-in user MUST be able to add, edit, label, choose a default, and remove their saved addresses. Every saved address MUST include province, city, a 10-digit Iranian postal code, full address text, and a valid recipient phone. A user MAY have no default address; if one is set, only one address per user may be the default. Removing or editing an address MUST NOT alter the immutable address/contact snapshot of an existing order. Checkout may override the recipient phone for a single order without modifying the saved address.

#### Scenario: User edits an address used by a past order

- **WHEN** a user edits or removes a saved address after an order has been placed
- **THEN** the past order retains the exact address and recipient-phone snapshot taken at order creation

#### Scenario: User sets a default address

- **WHEN** a user marks one saved address as default
- **THEN** that address becomes the only default address for that user


## Customer account deletion (out of scope for v1)

V1 MUST NOT expose a customer self-service account deletion action, API, or in-product deletion-request flow. Account deletion is out of scope for all actors: admins cannot hard-delete or soft-delete customer/admin accounts, and there is no account-deletion API. Authorized admins may disable non-default accounts; disabled accounts cannot authenticate and their records and related history remain intact. The default admin cannot be disabled. Do not invent a deletion or anonymization workflow.
