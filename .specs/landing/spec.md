# landing

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

The public landing page: a product slider first, then search, categories, popular and best-seller sections, FAQ, about, contact, and social links. Search and category behavior live in the catalog-browsing spec. The page stays crawlable under the seo-and-performance spec and constitution Principle VIII.

## Requirements

### Requirement: Landing is public

A visitor MUST be able to open the landing page without an account.

#### Scenario: Guest opens the landing page

- **WHEN** a visitor without an authenticated session opens the landing page
- **THEN** the landing page is shown

### Requirement: Product slider is first

The first region of the landing page MUST be a slider that shows perfumes. The slider MUST NOT be required to show the full catalog. An admin who has the corresponding permission MUST be able to choose which published perfumes appear and in which order. Drafts and archived perfumes MUST NOT be selectable for the public slider. When no selection has been saved and at least one published perfume exists, the slider MUST show the newest published perfumes. Unavailable published perfumes remain eligible to be displayed but MUST be visibly marked unavailable and MUST NOT offer purchase actions.

#### Scenario: Admin has chosen slider perfumes

- **WHEN** a visitor opens the landing page and a slider selection is saved
- **THEN** the first region is a slider of those perfumes in the saved order

#### Scenario: No slider selection is saved

- **WHEN** a visitor opens the landing page, no slider selection is saved, and at least one perfume exists
- **THEN** the first region is a slider of the newest perfumes

### Requirement: Landing search

The landing page MUST include a search box. That box MUST search products and categories as specified in the catalog-browsing spec.

#### Scenario: Visitor searches from the landing page

- **WHEN** a visitor submits a query in the landing search box
- **THEN** the result follows the catalog search rules for perfumes and categories

### Requirement: Landing categories

The landing page MUST link to each catalog category: women, men, cold, warm, brand list, and popular perfumes.

#### Scenario: Visitor chooses a category

- **WHEN** a visitor chooses one of those categories on the landing page
- **THEN** the catalog opens that category

### Requirement: Most popular and best sellers

The landing page MUST include a most-popular section and a best-seller section.

Most popular uses the rolling 30-day Popular score defined by the catalog-browsing spec. Best sellers use the all-time Best seller metric defined there; neither section may substitute a favorite count or order count for a different metric.

#### Scenario: Visitor reads the two sections

- **WHEN** a visitor views the landing page and perfumes exist
- **THEN** the most-popular section uses the rolling 30-day weighted Popular score and the best-seller section orders perfumes by bottle quantity in successfully paid orders that have not been fully refunded

### Requirement: FAQ

The landing page MUST include an FAQ section that answers all of the following:

- what this website is
- how a shopper places an order
- how a shopper tracks an order
- ways a shopper can choose a perfume

#### Scenario: Visitor opens the FAQ

- **WHEN** a visitor reads the FAQ section
- **THEN** each of those topics has an answer

### Requirement: About the shop

The landing page MUST include an about section that links to a dedicated about page. The about page MUST carry the longer account of the shop. The landing section MUST NOT be the only place that account exists.

#### Scenario: Visitor opens the detailed about page

- **WHEN** a visitor follows the about link on the landing page
- **THEN** the about page is shown with the longer account of the shop

### Requirement: Contact

The landing page MUST include a contact section that shows how a shopper reaches the shop.

#### Scenario: Visitor looks for contact details

- **WHEN** a visitor reads the contact section
- **THEN** the section shows how to reach the shop

### Requirement: Social links

The landing page MUST include the shop's social profile links. Each link MUST open that profile.

#### Scenario: Visitor opens a social profile

- **WHEN** a visitor chooses a social link
- **THEN** that social profile opens
