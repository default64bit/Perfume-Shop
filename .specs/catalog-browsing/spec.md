# catalog-browsing

## Purpose

Public catalog access for the perfume shop: browsing, search, categories, filtering, and sorting without an account. Category membership uses the perfume fields in the products spec. Supply is unlimited, so availability is not a stock state; that rule lives in the inventory spec.

## Requirements

### Requirement: Guest catalog access

Product browsing, search, filtering, and sorting MUST work without an account. The landing page sections that show perfumes use this same public catalog data.

#### Scenario: Visitor browses without signing in

- **WHEN** a visitor opens a product, category, search, filter, or sort view without an authenticated session
- **THEN** the catalog responds with the same public catalog data an authenticated shopper would see for that view

### Requirement: Catalog categories

The catalog MUST offer these categories: women, men, cold, warm, brand list, and popular perfumes. Women lists gender women or both. Men lists gender men or both. Cold and warm follow that classification. Brand list lists each brand, then that brand's perfumes. Popular perfumes orders by favorite count, highest first, and breaks a tie with newest first.

#### Scenario: Shopper opens women

- **WHEN** a shopper opens the women category
- **THEN** the list includes perfumes whose gender is women or both, and omits perfumes whose gender is only men

#### Scenario: Shopper opens a brand

- **WHEN** a shopper opens the brand list and chooses a brand
- **THEN** the list includes the perfumes of that brand

#### Scenario: Shopper opens popular perfumes

- **WHEN** a shopper opens the popular perfumes category
- **THEN** perfumes are ordered by favorite count, highest first, and a tie is broken by newest first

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

### Requirement: Filter by category and availability

The product list MUST let a shopper filter by the catalog categories. The product list MUST also offer an availability filter.

Every offered perfume is available. The availability filter MUST NOT hide a perfume or a bottle size because a quantity is missing, and it MUST NOT offer an out-of-stock value. This follows the inventory spec.

#### Scenario: Shopper filters by a category

- **WHEN** a shopper filters the product list to one category
- **THEN** the list shows only perfumes in that category

#### Scenario: Shopper filters by availability

- **WHEN** a shopper applies the availability filter
- **THEN** every offered perfume that also matches the other active filters remains listed, and no out-of-stock choice is offered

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

### Requirement: Sort the product list by sales and suggestions

The product list MUST let a shopper sort by most seller and by suggested. Most seller orders by how many orders include the perfume, highest first, and breaks a tie with newest first. Suggested orders by how often shoppers have saved the perfume as a favorite, highest first, and breaks a tie with newest first.

#### Scenario: Shopper sorts by most seller

- **WHEN** a shopper sorts the product list by most seller
- **THEN** the perfume included in the most orders is first

#### Scenario: Shopper sorts by suggested

- **WHEN** a shopper sorts the product list by suggested
- **THEN** the perfume saved as a favorite most often is first
