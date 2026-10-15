# products

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Perfume records created by admins. V1 serves Iran only and prices are maintained in integer Toman units. A perfume has Persian and English names, a brand, a description, images, scent notes, a price for every globally enabled bottle size, and details for gender, scent, and occasions. Every perfume must support every enabled size. Supply is unlimited: the system does not track quantities or stock. The domain glossary also defines an admin-controlled Unavailable state that withdraws a perfume from purchase; whether unavailable perfumes remain visible in the catalog and how existing cart lines behave are still product decisions. Category membership lives in the catalog-browsing spec. Verified reviews and the average ranking live in the reviews spec.

## Requirements

### Requirement: Admins add perfumes

An admin who has the corresponding permission MUST be able to add a perfume. A perfume MUST have a Persian name, an English name, a brand, a description, at least one scent note, the required details, a price for every offered bottle size, and at least one image. The names, brand, and description MUST NOT be empty. Additional images MAY be stored. A perfume MUST have a unique slug.

#### Scenario: Permitted admin adds a complete perfume

- **WHEN** an admin with the add-perfume permission submits a Persian name, an English name, a brand, a description, at least one scent note, the required details, a price for every offered bottle size, at least one image, and a slug that no other perfume uses
- **THEN** the perfume is stored and can be shown to shoppers

#### Scenario: A required field is missing

- **WHEN** an admin submits a perfume without a Persian name, without an English name, without a brand, without a description, without a scent note, without the required details, without a price for an offered bottle size, or without an image
- **THEN** the perfume is not created

#### Scenario: Slug is already used

- **WHEN** an admin submits a slug that another perfume already uses
- **THEN** the perfume is not created

### Requirement: Names in Persian and English

A perfume MUST have a shopper-facing name in Persian and a shopper-facing name in English. The catalog MUST show the name that matches the shopper's language.

#### Scenario: Shopper reads Persian

- **WHEN** a shopper whose language is Persian views a perfume
- **THEN** the name shown is the Persian name

#### Scenario: Shopper reads English

- **WHEN** a shopper whose language is English views a perfume
- **THEN** the name shown is the English name

### Requirement: Description and images

A shopper who opens a perfume MUST see its description and its images.

#### Scenario: Shopper opens a perfume

- **WHEN** a shopper opens a perfume
- **THEN** the description and the images are shown

### Requirement: Perfume details

A perfume MUST have details a shopper can read with the perfume. The required details are:

- gender: women, men, or both
- scent, including a classification of cold or warm
- the occasions the perfume suits

Further detail rows MAY be stored. Those rows are an ordered set. Gender both means the perfume belongs to the women category and the men category. Cold or warm is exactly one of those two values.

#### Scenario: Shopper reads the details

- **WHEN** a shopper opens a perfume
- **THEN** the gender, scent, cold or warm classification, occasions, and any further detail rows are shown

### Requirement: Scent notes

A perfume MUST list the scent notes that describe it, such as lemon or mint. A shopper MUST be able to read those notes with the perfume. The list MUST contain at least one note.

#### Scenario: Shopper reads the notes

- **WHEN** a shopper opens a perfume
- **THEN** its scent notes are shown

### Requirement: Price for every bottle size

Every offered bottle size of a perfume MUST have a price greater than zero, in the currency unit used by the payments spec. The cheapest and most expensive sorts in the catalog-browsing spec use these prices.

#### Scenario: Shopper views a size

- **WHEN** a shopper views an offered bottle size of a perfume
- **THEN** that size shows its price

### Requirement: Any perfume in any bottle size

Bottle sizes are managed as one global list, not per perfume. Every perfume MUST have a valid positive price for every globally enabled size. The initial proposed sizes are 10, 20, 30, 50, and 100 ml, but the exact initial set is not yet confirmed. An admin with the required permission MUST be able to stage a new global size and provide its price for every existing perfume. The new size MUST become enabled and purchasable only when every existing perfume has a valid price for it; activating a partially priced size is forbidden. A size that is not enabled globally MUST NOT be offered. The size/price activation MUST be atomic from the shopper's perspective. The exact initial set remains open in `.specs/decision-log.md`.

#### Scenario: Shopper orders an enabled standard size

- **GIVEN** the proposed standard size set has been confirmed and the size is enabled
- **WHEN** a shopper orders any perfume in that size
- **THEN** that perfume can be ordered in that size

#### Scenario: Permitted admin stages a bottle size

- **WHEN** an admin with the add-bottle-size permission stages a new size in millilitres and enters a positive price for that size for every existing perfume
- **THEN** the system validates the complete set and enables the size and all prices as one atomic operation

#### Scenario: New size is incompletely priced

- **WHEN** an admin tries to enable a size while at least one existing perfume has no valid price for it
- **THEN** the operation is rejected, the size remains disabled, and shoppers cannot order it

#### Scenario: Size has not been added

- **WHEN** a shopper requests a bottle size the shop does not offer
- **THEN** that size is not available

### Requirement: Purchase availability is separate from stock

A perfume MAY be withdrawn from purchase by an admin through an explicit availability state. This state MUST NOT be represented as a stock quantity and MUST NOT create stock tracking. A perfume marked unavailable MUST NOT be added to a new order. Whether an unavailable perfume remains visible in public catalog/search and what happens to existing cart lines are unresolved and tracked in `.specs/decision-log.md`; agents MUST NOT invent those behaviors.

#### Scenario: Admin withdraws a perfume from purchase

- **WHEN** an authorized admin marks a perfume unavailable
- **THEN** the perfume cannot be added to a new order, independently of any stock count

#### Scenario: Availability is not inventory

- **WHEN** an admin changes a perfume's purchase-availability state
- **THEN** no stock quantity, reservation, or stock movement is created or changed

### Requirement: Catalog shows the latest perfume

Adding a perfume, changing its Persian or English name, brand, description, images, scent notes, details, prices, or slug, and enabling a fully priced bottle size, MUST be reflected on the next shopper read. Product purchase availability is a separate admin-controlled state; behavior for its catalog visibility and existing cart lines is pending `.specs/decision-log.md`.

#### Scenario: Admin changes a perfume

- **WHEN** an admin saves a change to a perfume
- **THEN** the next shopper read of that perfume returns the saved values

#### Scenario: Admin enables a fully priced bottle size

- **WHEN** an admin completes and activates a global size with valid prices for every existing perfume
- **THEN** the next shopper read can order that size for every available perfume

### Requirement: A perfume shows its reviews

A shopper who opens a perfume MUST see that perfume's verified reviews and its average ranking. Who may submit a review, which reviews are verified, and how the average is shown are specified in `.specs/reviews/spec.md`.

#### Scenario: Shopper opens a perfume

- **WHEN** a shopper opens a perfume
- **THEN** its verified reviews and its average ranking are shown
