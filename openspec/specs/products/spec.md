# products

## Purpose

Perfume records created by admins: required name, description, and image, a unique slug, a details table, and the bottle sizes a perfume can be sold in. Stock counts and millilitre balances live in the inventory spec.

## Requirements

### Requirement: Admins add perfumes

An admin who has the corresponding permission MUST be able to add a perfume. A perfume MUST have a name, a description, and at least one image. The name and description MUST NOT be empty. Additional images MAY be stored. A perfume MUST have a unique slug.

#### Scenario: Permitted admin adds a complete perfume

- **WHEN** an admin with the add-perfume permission submits a name, a description, at least one image, and a slug that no other perfume uses
- **THEN** the perfume is stored and can be shown to shoppers

#### Scenario: A required field is missing

- **WHEN** an admin submits a perfume without a name, without a description, or without an image
- **THEN** the perfume is not created

#### Scenario: Slug is already used

- **WHEN** an admin submits a slug that another perfume already uses
- **THEN** the perfume is not created

### Requirement: Perfume details table

A perfume MUST have a details table. The table is an ordered set of rows. Shoppers MUST be able to read it with the perfume.

#### Scenario: Shopper opens a perfume

- **WHEN** a shopper opens a perfume that has detail rows
- **THEN** those rows are shown with the perfume

### Requirement: Bottle sizes

A perfume MAY be offered in bottle sizes of 10, 20, 30, 50, and 100 ml. An admin who has the corresponding permission MUST be able to add a new bottle size. A size that has not been added MUST NOT be offered.

#### Scenario: Perfume uses the standard sizes

- **WHEN** an admin offers a perfume in one or more of 10, 20, 30, 50, and 100 ml
- **THEN** shoppers can see those offered sizes

#### Scenario: Permitted admin adds a bottle size

- **WHEN** an admin with the add-bottle-size permission adds a new size in millilitres
- **THEN** that size can be offered on perfumes

### Requirement: Catalog shows the latest perfume

Adding a perfume, changing its name, description, images, details, slug, or offered sizes MUST be visible to shoppers on their next read. There is no separate publish step.

#### Scenario: Admin changes a perfume

- **WHEN** an admin saves a change to a perfume
- **THEN** the next shopper read of that perfume returns the saved values
