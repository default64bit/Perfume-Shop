# profile

## Scope

Phase: **v1**. This feature is included in the first release.

Status: Account, Addresses, Wallet (view and top-up) and Favorites are specified by the wayfinder map "User profile" (see `.specs/decision-log.md`). The Orders section is specified below but built in a later effort; until then `/profile/orders` answers the normal 404. Build plan and slice order: `.specs/profile/plan.md`.

## Purpose

The signed-in shopper's profile: account identity (names and sign-in phone), saved addresses, the wallet (balances, history and charging), placed orders with status and payment transaction, and favorite perfumes. The wallet's rules live in `.specs/wallet/spec.md`; charging uses the payment provider in the payments spec. Order states live in the orders spec. Favorite counts feed the popular and suggested orders in the catalog-browsing spec.

## Requirements

### Requirement: Profile requires a session

An authenticated user MUST have a profile. A visitor without an authenticated session MUST NOT open any profile page until they have signed in.

#### Scenario: Signed-in shopper opens the profile

- **WHEN** an authenticated user opens `/profile`
- **THEN** the Account page is shown inside the profile shell

#### Scenario: Guest opens the profile

- **WHEN** a visitor without an authenticated session opens any profile page
- **THEN** the page is not shown: the server redirects (302) to `/sign-in?redirect=<profile path>`, and after signing in the visitor lands on that page (see `.specs/authentication/spec.md`)

### Requirement: Profile shell and section navigation

The profile MUST be one parent page with nested routes: `/profile` (Account), `/profile/addresses`, `/profile/wallet`, `/profile/favorites` and `/profile/orders` (Orders), each also under `/en/`. Profile pages are private, uncached server-rendered pages, `noindex`, and mark no header item active. On `lg` and up the shell shows a sidebar card at inline-start (Account, Addresses, Wallet, Orders, Favorites, each with an icon, the active row as the inverse pill) beside the content. Below `lg` the sidebar becomes a sticky row of pills under the logo bar that is a touch-draggable carousel (the shadcn carousel, free drag, direction following the locale), with the active pill scrolled into view; there is no hub route. Every item is a link with `aria-current="page"` on the active one, keyboard focusable. Every section has one `h1`; Account has no subtitle and the other sections keep a one-line helper. Until the Orders effort ships, the Orders link stays and `/profile/orders` answers the normal 404 (no stub page).

The "Add address", "Add balance" and phone-change forms are centered dialogs at `lg` and up and bottom drawers below it. Section content loads independently of the shell: a failed section query shows an inline Retry in that section and never blanks the shell.

#### Scenario: Phone width navigation

- **GIVEN** a signed-in shopper on a 390 px wide screen
- **WHEN** they open `/profile/wallet`
- **THEN** a pill row shows all five sections with Wallet active and scrolled into view, and swiping the row with touch scrolls it

#### Scenario: Persian layout

- **WHEN** the locale is `fa`
- **THEN** the sidebar sits at the right edge, the pill row scrolls from the right, and numbers use Persian digits

#### Scenario: Orders before its effort

- **WHEN** a shopper opens `/profile/orders`
- **THEN** the normal 404 page is shown

### Requirement: Edit profile identity

A signed-in user MUST be able to edit their given name and family name. Both names MUST be non-blank on Save, trimmed with inner whitespace collapsed, between 1 and 50 characters, with control characters rejected and no script restriction. A user whose names are unset sees both fields empty and fills both once. A successful save MUST update the session payload so the avatar initial and header reflect the name at once. Existing order snapshots MUST NOT be rewritten. The account has no stored optional telephone: that number exists only as an order-only contact at checkout.

The sign-in phone is shown read-only (LTR, local `0912 000 0000` form, Persian digits in `fa`) with a **Change** action. A change MUST follow this flow: the shopper enters the new Iranian mobile number (canonicalized to `+989XXXXXXXXX`), a code is sent to it, and the number is replaced only after the shopper submits the correct code. The OTP rules of `.specs/authentication/spec.md` apply (five digits, two-minute expiry, ten attempts, 30-second resend, the same per-phone and per-IP send limits, plus at most five phone-change requests per user per hour). Entering the account's current number MUST be rejected at once. A number that already belongs to another active or retained account MUST be rejected **only at verification**, never at the request step, so a signed-in user cannot probe which phones are registered. The phone change MUST be a single transaction that: updates `users.phone_e164` and `phone_verified_at`; consumes the challenge and clears its code; invalidates any active admin Telegram subscription whose phone no longer matches, with the audit event required by the notifications spec; and revokes every other session of the user while keeping the current one. The account ID, order history, reviews, favorites and wallet are unchanged, and existing order snapshots keep their purchaser phone. No SMS is sent to the old number (known gap). The phone-change challenge is bound to the requesting user; a request by another user for the same new number replaces the earlier challenge.

#### Scenario: User changes their sign-in phone

- **WHEN** a user requests a new sign-in phone and completes OTP verification for a unique valid number
- **THEN** the same account is updated to the canonical new number, its other sessions are revoked, and its existing data remains attached

#### Scenario: New phone is not verified or already belongs to an account

- **WHEN** phone verification fails, or the normalized number already belongs to another active or retained account
- **THEN** the phone change is rejected and the existing account phone remains unchanged; the already-in-use rejection happens only after a correct code was submitted

#### Scenario: Request step does not reveal registered numbers

- **WHEN** a signed-in user requests a code for a number that belongs to another account
- **THEN** the request response has the same shape as for an unregistered number

#### Scenario: Admin changes phone

- **WHEN** an admin with an active Telegram subscription completes a phone change
- **THEN** the subscription is invalidated with an audit event and must be verified again

#### Scenario: Save names

- **WHEN** a user with unset names fills both fields and saves
- **THEN** both are stored trimmed and the header avatar shows the initial of the given name without a reload

### Requirement: Manage saved addresses

A signed-in user MUST be able to add, edit, label, choose a default, and remove their saved addresses. Every saved address MUST include a province and a city (free text, trimmed, up to 60 characters each), a postal code of exactly 10 digits (Persian digits accepted and normalized), the full address text (trimmed, up to 300 characters), and a valid recipient phone, which is an Iranian mobile number stored canonically as `+989XXXXXXXXX`. A label is optional (up to 30 characters). A user MAY keep at most 10 saved addresses; the server MUST enforce the cap race-safely when creating one. A user MAY have no default address; if one is set, only one address per user may be the default. The first address a user saves MUST become the default automatically. Choosing another default MUST swap the default in one transaction. There is no action that unsets the default; deleting the default address leaves the user with no default and no other address is promoted. Removing or editing an address MUST NOT alter the immutable address/contact snapshot of an existing order; removing an address deletes the saved row. Checkout may override the recipient phone for a single order without modifying the saved address, using the same mobile rule.

The Addresses page lists the user's addresses, default first and then newest first, as a radio group: the mark sets the default (with a confirming toast), the title is the label or else the city, the body shows the address text clamped to two lines, "City · Province · postal code" and the recipient phone, and the default row shows a "Default" badge. Each row has **Edit** (the same form prefilled) and **Remove** (a confirmation: removing keeps past orders' delivery details). One shared address form (dialog at `lg` and up, drawer below, one shared validation schema) serves the profile and checkout; saving from checkout also selects the new address. With no addresses the Figma empty state and an Add address button are shown; loading shows a skeleton and a failed read an inline Retry.

#### Scenario: User edits an address used by a past order

- **WHEN** a user edits or removes a saved address after an order has been placed
- **THEN** the past order retains the exact address and recipient-phone snapshot taken at order creation

#### Scenario: User sets a default address

- **WHEN** a user marks one saved address as default
- **THEN** that address becomes the only default address for that user

#### Scenario: First address becomes the default

- **WHEN** a user with no addresses saves one
- **THEN** it is the default

#### Scenario: Default is deleted

- **WHEN** a user removes their default address while others exist
- **THEN** the user has no default and no other address is promoted

#### Scenario: Address cap

- **GIVEN** a user already has 10 saved addresses
- **WHEN** they try to add another, including concurrently
- **THEN** no more than 10 addresses exist and a clear message is shown

#### Scenario: Landline as recipient phone

- **WHEN** a user submits a recipient phone that is not an Iranian mobile number
- **THEN** the address is not saved and the field shows an error

### Requirement: Wallet page

The wallet pages are specified in `.specs/wallet/spec.md` and appear at `/profile/wallet`: the balance card, the history, the pending payments and the Add balance flow. Wallet money rules (ledger, holds, top-ups) are defined only there and in `.specs/payments/spec.md`.

#### Scenario: Shopper opens the wallet

- **WHEN** a signed-in shopper opens `/profile/wallet`
- **THEN** the posted balance, held funds and available-to-spend are shown as the wallet spec defines

### Requirement: Orders and their transactions

The profile MUST list the orders that user placed. Each order MUST show its state from the order state machine and the payment transaction for that order. This section is built in the Orders effort.

#### Scenario: Shopper reviews an order

- **WHEN** a signed-in shopper opens the profile and that shopper has placed an order
- **THEN** the order is listed with its current state and its payment transaction

#### Scenario: Another shopper's order

- **WHEN** a signed-in shopper opens the profile
- **THEN** orders placed by other users are not listed

### Requirement: Favorite perfumes

A signed-in shopper MUST be able to save a published perfume as a favorite and remove that favorite. The profile MUST list the shopper's current favorites. A guest who clicks the favorite control MUST be shown the sign-in dialog; the favorite MUST NOT be saved before authentication succeeds. The sign-in dialog MUST preserve the intended favorite action; after successful sign-in, the application MUST complete the original favorite action automatically if the target perfume remains published, without requiring a second click. If the perfume is no longer published when authentication completes, the favorite MUST NOT be created and the UI MUST explain that the action is no longer available. Favoriting a published perfume MUST remain allowed when that perfume is marked unavailable, because availability is separate from catalog visibility. Favorite data is account-owned and counted once per user/perfume for Suggested ranking. The favorite list MUST be ordered by most-recently-favorited first. If a favorited perfume is archived, retain the favorite record and show a localized non-linked “No longer listed” row with a remove action. Archived perfumes MUST be excluded from Suggested ranking while archived; if republished, the retained favorite becomes eligible for ranking again.

The Favorites page lists favorites in batches of 20 with a "Show more" button. A normal row shows the photo, the localized name and "From <lowest enabled-size price> Toman" at the current price; the photo and name are one link to the dedicated perfume page (the product dialog is not used from the profile). A published perfume marked unavailable stays linked and shows the red "Unavailable" label beside the price. A perfume that is no longer shown in the public catalog (archived, unpublished or incomplete) is shown dimmed with its name and "No longer listed" in place of the price, is not a link, and keeps its Remove action. Remove MUST take effect at once (optimistic, no confirmation, no Undo), roll back with an error toast on failure, keep the heart state elsewhere in sync, and move focus to the next row or to the page heading when the list empties. The page shows a skeleton while loading, an inline Retry on error, and for an empty list the Figma empty state with a "Browse the shop" button; it refetches on mount and window focus.

#### Scenario: Shopper saves a favorite

- **WHEN** a signed-in shopper marks a perfume as a favorite
- **THEN** that perfume appears first in the favorite list on the profile

#### Scenario: Shopper removes a favorite

- **WHEN** a signed-in shopper removes a favorite
- **THEN** that perfume is no longer in the favorite list on the profile and its heart elsewhere is off

#### Scenario: Guest tries to save a favorite

- **WHEN** a visitor without an authenticated session clicks the favorite control
- **THEN** a sign-in dialog opens and no favorite is saved before authentication succeeds

#### Scenario: Guest favorite action resumes after sign-in

- **GIVEN** a guest opens the sign-in dialog by clicking Favorite on a published perfume
- **WHEN** authentication succeeds and the perfume remains published
- **THEN** the original favorite action completes once, and the user does not need to click Favorite again

#### Scenario: Shopper favorites an unavailable perfume

- **WHEN** an authenticated shopper favorites a published perfume marked unavailable
- **THEN** the favorite is saved, shown linked with an "Unavailable" label, and not purchasable

#### Scenario: A favorited perfume is archived

- **WHEN** an admin archives a perfume that a shopper has favorited
- **THEN** the favorite is retained, shown as a localized non-linked ‘No longer listed’ row with a remove action, and excluded from Suggested ranking while archived

#### Scenario: A previously archived perfume is republished

- **WHEN** a perfume is republished and still has a user's retained favorite
- **THEN** the existing favorite appears as a normal link and counts toward Suggested ranking again

#### Scenario: Long favorite list

- **GIVEN** a shopper has 45 favorites
- **WHEN** they open the Favorites page and activate "Show more" twice
- **THEN** 20, then 40, then 45 rows are listed newest first with no duplicates, even if a favorite was added in between

#### Scenario: Other shoppers' favorites

- **WHEN** a signed-in shopper opens the Favorites page
- **THEN** only their own favorites are listed

## Customer account deletion (out of scope for v1)

V1 MUST NOT expose a customer self-service account deletion action, API, or in-product deletion-request flow. Account deletion is out of scope for all actors in v1: admins cannot hard-delete or soft-delete customer/admin accounts, and there is no account-deletion API. Authorized admins may disable non-default accounts; disabled accounts cannot authenticate and their records and related history remain intact. The default admin cannot be disabled. Do not invent a deletion or anonymization workflow.

## API contract

All endpoints are session-scoped (the user is never taken from the client), answer 401 to a guest, and send `cache-control: private, no-store`.

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/me/account` | given name, family name, phone |
| `PATCH /api/v1/me/account` | save the two names |
| `POST /api/v1/me/phone-change/request` | `{ phone, locale }` send a code to the new number |
| `POST /api/v1/me/phone-change/verify` | `{ phone, code }` complete the change |
| `GET /api/v1/me/addresses`, `POST /api/v1/me/addresses`, `PATCH /api/v1/me/addresses/{id}`, `PUT /api/v1/me/addresses/{id}/default`, `DELETE /api/v1/me/addresses/{id}` | saved addresses (ownership checked on every id) |
| `GET /api/v1/me/favorites/items?cursor=` | the Favorites page (20 per batch; item: both locale names, slug, image, lowest enabled-size price, state `listed`, `unavailable` or `archived`, favorited-at; `nextCursor`) |
| `GET /api/v1/me/favorites?ids=` | unchanged heart lookup (1 to 24 ids) |

Wallet endpoints are in `.specs/wallet/spec.md`.
