# products

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Perfume records created by admins. A perfume has Persian and English names, a brand, a description, images, scent notes, a price for every bottle size, and details for gender, scent, and occasions. Every perfume can be sold in every offered bottle size. Supply is unlimited; stock rules live in the inventory spec. Category membership that uses these fields lives in the catalog-browsing spec. Verified reviews and the average ranking live in the reviews spec.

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

The current proposed global bottle-size set is 10, 20, 30, 50, and 100 ml; the product owner has not yet confirmed that list. Once the set is confirmed, an admin with the corresponding permission MUST be able to add a global bottle size. Every perfume MUST be orderable in every enabled bottle size. A size not enabled globally MUST NOT be offered. A new size MUST NOT become purchasable until every perfume has a valid price for it. Which sizes a perfume is sold in MUST NOT be chosen separately per perfume. Resolve the initial size set and the atomicity of adding a size/prices in `.specs/decision-log.md` before implementing bottle-size administration.

#### Scenario: Shopper orders an enabled standard size

- **GIVEN** the proposed standard size set has been confirmed and the size is enabled
- **WHEN** a shopper orders any perfume in that size
- **THEN** that perfume can be ordered in that size

#### Scenario: Permitted admin adds a bottle size

- **WHEN** an admin with the add-bottle-size permission adds a new size in millilitres and a price for that size on every perfume
- **THEN** that size can be ordered for every perfume

#### Scenario: New size has no price

- **WHEN** an admin adds a bottle size and at least one perfume has no price for it
- **THEN** that size is not offered

#### Scenario: Size has not been added

- **WHEN** a shopper requests a bottle size the shop does not offer
- **THEN** that size is not available

### Requirement: Catalog shows the latest perfume

Adding a perfume, changing its Persian or English name, brand, description, images, scent notes, details, prices, or slug, and adding a bottle size, MUST be visible to shoppers on their next read. There is no separate publish step.

#### Scenario: Admin changes a perfume

- **WHEN** an admin saves a change to a perfume
- **THEN** the next shopper read of that perfume returns the saved values

#### Scenario: Admin adds a bottle size

- **WHEN** an admin adds a bottle size
- **THEN** the next shopper read can order that size for every perfume

### Requirement: A perfume shows its reviews

A shopper who opens a perfume MUST see that perfume's verified reviews and its average ranking. Who may submit a review, which reviews are verified, and how the average is shown are specified in `.specs/reviews/spec.md`.

#### Scenario: Shopper opens a perfume

- **WHEN** a shopper opens a perfume
- **THEN** its verified reviews and its average ranking are shown
