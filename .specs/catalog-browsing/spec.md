# catalog-browsing

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Public catalog access for the perfume shop: browsing, search, categories, filtering, and sorting without an account. Category membership uses the perfume fields in the products spec. Supply is unlimited, so availability is not a stock state; that rule lives in the inventory spec.

## Requirements

### Requirement: Guest catalog access

Product browsing, search, filtering, and sorting MUST work without an account. The landing page sections that show perfumes use this same public catalog data.

#### Scenario: Visitor browses without signing in

- **WHEN** a visitor opens a product, category, search, filter, or sort view without an authenticated session
- **THEN** the catalog responds with the same public catalog data an authenticated shopper would see for that view

### Requirement: Catalog categories

The catalog MUST offer these categories: women, men, cold, warm, brand list, and popular perfumes. Women lists gender women or both. Men lists gender men or both. Cold and warm follow that classification. Brand list lists each brand, then that brand's perfumes. Popular perfumes MUST use the Popular metric defined in `CONTEXT.md`; its calculation window, weighting of page views versus search appearances, bot filtering, and tie-breaks are an open decision in `.specs/decision-log.md`. It MUST NOT silently use favorite count as a substitute.

#### Scenario: Shopper opens women

- **WHEN** a shopper opens the women category
- **THEN** the list includes perfumes whose gender is women or both, and omits perfumes whose gender is only men

#### Scenario: Shopper opens a brand

- **WHEN** a shopper opens the brand list and chooses a brand
- **THEN** the list includes the perfumes of that brand

#### Scenario: Shopper opens popular perfumes

- **WHEN** a shopper opens the popular perfumes category
- **THEN** perfumes are ordered by the agreed Popular metric, with its calculation and tie-break rules defined before implementation in `.specs/decision-log.md`

### Requirement: Search products and categories

The landing page and the product list MUST each include a search box. A search MUST match perfume names in Persian and English, brand names, and the category names women, men, cold, warm, brand list, and popular perfumes. The result MUST include the matching perfumes and the matching categories.

#### Scenario: Shopper searches for a perfume

- **WHEN** a shopper submits a query that appears in a perfume's Persian or English name
- **THEN** that perfume is in the search result

#### Scenario: Shopper searches for a category

- **WHEN** a shopper submits a query that matches a category name or a brand name
- **THEN** that category or brand is in the search result

#### Scenario: Query matches nothing

- **WHEN** a shopper submits a query that matches no perfume, brand, or category
- **THEN** the search result is empty

### Requirement: Filter by category and admin-controlled purchase availability

The product list MUST let a shopper filter by the catalog categories. Because stock is unlimited, the list MUST NOT offer an in-stock/out-of-stock filter based on quantity. The glossary defines `Unavailable` as a separate admin-controlled state that withdraws a perfume from purchase; whether such perfumes remain discoverable in the main catalog and whether a shopper-facing availability filter should expose this state are unresolved and tracked in `.specs/decision-log.md`.

#### Scenario: Shopper filters by a category

- **WHEN** a shopper filters the product list to one category
- **THEN** the list shows only perfumes in that category

#### Scenario: Catalog does not invent stock availability

- **WHEN** a shopper views catalog filters
- **THEN** no filter implies that bottle counts or stock quantities are tracked

### Requirement: Sort the product list by price and age

The product list MUST let a shopper sort by cheapest, most expensive, newest, and oldest. Cheapest uses the lowest bottle-size price of each perfume, lowest first. Most expensive uses the highest bottle-size price, highest first. Newest puts the latest added perfume first. Oldest puts the earliest added perfume first.

#### Scenario: Shopper sorts by cheapest

- **WHEN** a shopper sorts the product list by cheapest
- **THEN** perfumes are ordered by lowest bottle-size price, lowest first

#### Scenario: Shopper sorts by most expensive

- **WHEN** a shopper sorts the product list by most expensive
- **THEN** perfumes are ordered by highest bottle-size price, highest first

#### Scenario: Shopper sorts by newest

- **WHEN** a shopper sorts the product list by newest
- **THEN** the most recently added perfume is first

#### Scenario: Shopper sorts by oldest

- **WHEN** a shopper sorts the product list by oldest
- **THEN** the earliest added perfume is first

### Requirement: Sort the product list by best seller and suggestions

The product list MUST let a shopper sort by Best seller and Suggested. Best seller orders by the number of bottles sold on paid orders that have not been refunded, highest first; it MUST NOT count refunded orders or count an order as only one bottle regardless of quantity. Suggested orders by how often logged-in users have saved the perfume as a favorite, highest first. Tie-break rules for each sort are to be confirmed in `.specs/decision-log.md`.

#### Scenario: Shopper sorts by Best seller

- **WHEN** a shopper sorts the product list by Best seller
- **THEN** the perfume with the most bottles sold on paid, non-refunded orders is first

#### Scenario: Shopper sorts by suggested

- **WHEN** a shopper sorts the product list by suggested
- **THEN** the perfume saved as a favorite most often is first
