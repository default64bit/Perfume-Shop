# Spec Delta

## ADDED Requirements

### Requirement: Buyer mark on reviews

A verified review MUST show a buyer mark when the author has at least one order that includes that perfume and that order has reached `paid` or a later state in the order state machine other than a terminal failure that never paid. A logged-in user MUST still be able to submit a review without having ordered that perfume. When the author has not ordered that perfume, the buyer mark MUST NOT be shown.

#### Scenario: Review author bought the perfume

- **WHEN** a shopper views a verified review whose author has a paid-or-later order that includes that perfume
- **THEN** the review shows the buyer mark

#### Scenario: Review author did not buy the perfume

- **WHEN** a shopper views a verified review whose author has no paid-or-later order that includes that perfume
- **THEN** the review does not show the buyer mark

#### Scenario: Non-buyer submits a review

- **WHEN** a logged-in user who has never ordered a perfume submits a valid ranking and text for that perfume
- **THEN** the review is stored as pending under the existing review rules

### Requirement: Empty reviews state

When a perfume has no verified reviews, the reviews region MUST show the empty reviews state from the Figma Components empty-state set in addition to the empty five-star average.

#### Scenario: Perfume has no verified reviews

- **WHEN** a shopper opens a perfume that has no verified review
- **THEN** the empty reviews state is shown and five empty stars are shown with no average number
