# reviews

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Reviews written by logged-in users about a perfume. A review is a ranking and a text. An admin verifies each review before any shopper sees it. The perfume shows the verified reviews and the average ranking as five stars. Reading them does not require an account. Submitting one does.

## Requirements

### Requirement: A review is a ranking and a text

A review belongs to one perfume and one logged-in user. It MUST include a ranking and a text. The ranking MUST be a whole number from 1 to 5. The text MUST NOT be empty, and it MUST NOT be longer than 1,000 characters. A review is about the perfume, not a bottle size. Any logged-in user may submit a review without having purchased the perfume. A `Buyer` badge MUST appear beside a review when the author has at least one order containing that perfume with verified successful payment that has not been fully refunded. The badge MUST be derived from trusted order/payment records, never a client-supplied claim.

#### Scenario: Logged-in user submits a review

- **WHEN** a logged-in user submits a ranking from 1 to 5 and a non-empty text of at most 1,000 characters for a perfume, and that user has no pending or verified review for that perfume
- **THEN** the review is stored as pending and is not shown to other shoppers

#### Scenario: Ranking is missing or out of range

- **WHEN** a logged-in user submits a review without a ranking, or with a ranking that is not a whole number from 1 to 5
- **THEN** the review is not stored

#### Scenario: Text is empty or too long

- **WHEN** a logged-in user submits a review whose text is empty or longer than 1,000 characters
- **THEN** the review is not stored

### Requirement: Submitting a review requires a session

A guest MUST be able to read a perfume's verified reviews and its average ranking. A guest MUST NOT submit a review. Choosing to write a review without a session MUST open the same sign-in as the authentication spec. The intended perfume and review-entry action MUST be preserved through sign-in. After successful authentication, the user MUST return to that perfume and be allowed to start or continue composing a review; authentication MUST NOT automatically submit a review. A review MUST NOT be stored until the signed-in user explicitly submits a valid ranking and text.

#### Scenario: Guest reads reviews

- **WHEN** a guest opens a perfume
- **THEN** the verified reviews and the average ranking are shown

#### Scenario: Guest tries to write a review

- **WHEN** a guest chooses to write a review
- **THEN** no review is stored and the sign-in is opened

#### Scenario: Guest returns to review composition after sign-in

- **GIVEN** a guest chooses to write a review from a perfume page
- **WHEN** the guest successfully signs in
- **THEN** the application returns to that perfume and opens or focuses review composition, but stores no review until the user explicitly submits it

### Requirement: One current review per user and perfume

A logged-in user MUST NOT have more than one pending or verified review for the same perfume. A rejected review MUST stay hidden, MUST NOT count toward the average ranking, and MUST NOT block that user from submitting a new review for that perfume.

#### Scenario: User already has a pending or verified review

- **WHEN** a logged-in user submits another review for a perfume they already have a pending or verified review for
- **THEN** the new review is not stored

#### Scenario: Earlier review was rejected

- **WHEN** a logged-in user whose earlier review of that perfume was rejected submits a new ranking and text
- **THEN** the new review is stored as pending

### Requirement: An admin verifies each review

Review statuses are `pending`, `verified`, `rejected`, and `hidden`. A review MUST stay hidden until an admin verifies it. An admin who has the `moderate-reviews` permission MUST be able to verify a pending review or reject it. Verifying MUST show the review and include it in the average ranking. Rejecting MUST keep the review hidden and require a recorded reason. An admin with `moderate-reviews` MUST also be able to hide a previously verified review when moderation requires it; hiding requires a reason, removes the review from public lists and the rating average, and preserves the review. The review row keeps only its latest moderation (status, reason, moderator and time); the moderation history is the append-only audit log, which records every verify, reject and hide with its actor, time and reason. The only transitions are `pending` → `verified`, `pending` → `rejected` and `verified` → `hidden`; `rejected` and `hidden` are final (no restore or re-verify). Reasons are internal and never shown to the author. An admin MUST NOT moderate a review they wrote. The admin surface, the reason rules and the API are specified in `.specs/admin-reviews/spec.md`. A hidden review is not publicly visible, does not contribute to the average, and does not block its author from submitting a new review for the same perfume. Only one active `pending` or `verified` review per user/perfume may exist at a time; rejected and hidden records remain in history and do not block a new submission. Shoppers MUST NOT be able to edit or delete pending or verified reviews. An admin without `moderate-reviews` MUST NOT verify, reject, or hide reviews. The author of a pending review MUST see that it is waiting for verification, and MUST NOT be offered a second submission for that perfume while it is pending. The `moderate-reviews` permission follows the seeded-permission rules in the admin-accounts spec, including membership in the super role.

#### Scenario: Admin verifies a review

- **WHEN** an admin with the `moderate-reviews` permission verifies a pending review
- **THEN** the review is shown with the perfume and counts toward the average ranking

#### Scenario: Admin rejects a review

- **WHEN** an admin with the `moderate-reviews` permission rejects a pending review
- **THEN** the review stays hidden and does not count toward the average ranking

#### Scenario: Admin lacks the permission

- **WHEN** an admin without the `moderate-reviews` permission tries to verify or reject a review
- **THEN** the review stays pending

#### Scenario: Author is waiting

- **WHEN** a logged-in user who has a pending review opens that perfume
- **THEN** the user sees that the review is waiting for verification, and no second review can be submitted

### Requirement: Verified reviews and a five-star average

Opening a perfume MUST list only its verified reviews. Each listed review MUST show its ranking as five stars and its text. The perfume MUST show the average ranking of those verified reviews as five stars, filled in proportion to the average. The average ranking is the sum of the verified rankings divided by the number of verified reviews. The displayed numeric average MUST be rounded to one decimal place only after calculating the full-precision average from all currently verified reviews. The UI MUST also show the number of verified reviews. A pending, rejected, or hidden review MUST NOT appear in the list and MUST NOT change the average ranking. When a perfume has no verified review, five empty stars and a localized `No ratings yet` message MUST be shown; no numeric average is shown.

#### Scenario: Shopper reads the verified reviews

- **WHEN** a shopper opens a perfume that has verified reviews
- **THEN** only the verified reviews are listed, each with its ranking and its text, and the average ranking is shown as five stars

#### Scenario: Reviewer has a qualifying paid order

- **WHEN** a verified review's author has at least one order containing that perfume whose payment succeeded and that has been neither cancelled nor fully refunded (`.specs/orders/spec.md`, "Paid-order counting stops at cancellation")
- **THEN** the review displays a Buyer badge

#### Scenario: Reviewer has no qualifying purchase

- **WHEN** a verified review's author has no qualifying paid order containing that perfume
- **THEN** the review does not display a Buyer badge

#### Scenario: A pending review is hidden

- **WHEN** a perfume has a pending review
- **THEN** that review is absent from the list and from the average ranking

### Requirement: Review display, viewer states and submission limits on the storefront

The public list shows only the author's initial (from the profile name, or a neutral avatar), never a name, date or phone number. When a perfume has no verified review, the card shows five empty stars with `No ratings yet`, the empty-state art and `No reviews yet`. A signed-in author with a verified review is shown a muted `You have reviewed this perfume.` and no write control; rejection and hiding are not announced to the author in v1. Review submissions are limited to 5 per user per hour. The storefront presentation, endpoints and form behavior are specified in `.specs/shop-page/spec.md`.

### Requirement: Disabling an account does not change its existing reviews

Disabling a user's or admin's account affects sign-in and new actions only. It MUST NOT automatically hide, remove, or otherwise change that account's already-`verified` reviews, their contribution to the public average, or any Buyer badge those reviews display. A `moderate-reviews` admin may still separately hide one of those reviews with a reason under the normal moderation rules; disabling the account is not itself a moderation action.

#### Scenario: Account is disabled after its review was verified

- **GIVEN** a user has a `verified` review with a Buyer badge on a perfume
- **WHEN** an admin disables that user's account
- **THEN** the review remains public, still contributes to the average, and still displays the Buyer badge, unless a `moderate-reviews` admin separately hides it with a reason

#### Scenario: Admin hides a verified review

- **WHEN** an admin with `moderate-reviews` hides a verified review and records a reason
- **THEN** the review remains stored for history, is removed from public results and the average, and the moderation action is audited with its reason

#### Scenario: A hidden review cannot be restored

- **WHEN** an admin tries to verify or unhide a hidden or rejected review
- **THEN** the request is refused and the review keeps its status; the author may submit a new review instead

#### Scenario: Shopper tries to edit or delete a review

- **WHEN** a shopper views their pending or verified review
- **THEN** the application does not offer edit or delete actions

#### Scenario: No verified reviews yet

- **WHEN** a shopper opens a perfume that has no verified review
- **THEN** five empty stars and the localized `No ratings yet` message are shown, with no numeric average

### Requirement: Public review ordering and pagination

The public review list MUST contain only reviews in `verified` status. The initial request MUST return up to 10 reviews. Additional reviews MUST be loaded with cursor-based pagination. Reviews MUST be ordered by `verified_at` descending (newly verified first), with a deterministic tie-break by `created_at` descending and stable review ID ascending. The average rating MUST be calculated across all currently verified reviews for the perfume, not only the reviews loaded on the current page. Hidden and rejected reviews MUST NOT affect the public list or average.

#### Scenario: Load initial reviews

- **WHEN** a shopper opens a perfume with verified reviews
- **THEN** the newest 10 verified reviews (or fewer if fewer exist) are displayed

#### Scenario: Load more verified reviews

- **WHEN** the shopper requests more reviews and another page exists
- **THEN** the next cursor page is appended without duplicates and the average remains based on all verified reviews

### Requirement: An unavailable perfume can still be reviewed

Marking a perfume unavailable MUST NOT hide its verified reviews, MUST NOT hide its average ranking, and MUST NOT stop a logged-in user from submitting a review.

#### Scenario: Shopper opens an unavailable perfume

- **WHEN** a shopper opens a perfume an admin has marked unavailable
- **THEN** its verified reviews and its average ranking are still shown
