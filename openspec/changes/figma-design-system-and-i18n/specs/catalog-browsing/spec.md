# Spec Delta

## ADDED Requirements

### Requirement: Unavailable perfumes appear in lists

Unavailable perfumes MUST remain visible in catalog lists, search results, and landing Popular lists. Each unavailable perfume MUST show the unavailable visual state. Unavailable perfumes MUST NOT be orderable from those lists.

#### Scenario: Shopper sees an unavailable perfume in the list

- **WHEN** a shopper opens a catalog list that includes an unavailable perfume
- **THEN** that perfume is shown with the unavailable state and cannot be ordered from the list

### Requirement: Filter by price range

The product list MUST let a shopper filter by a minimum and maximum price using bottle-size prices in the shop currency. A perfume remains listed when at least one of its offered bottle-size prices falls inside the selected range.

#### Scenario: Shopper filters by price range

- **WHEN** a shopper sets a minimum and maximum price on the product list
- **THEN** the list includes only perfumes that have at least one bottle-size price inside that range

### Requirement: Empty catalog state

When a catalog list or search result has no perfumes to show, the UI MUST show the empty products state from the Figma Components empty-state set.

#### Scenario: Search matches nothing

- **WHEN** a shopper submits a query that matches no perfume, brand, or category
- **THEN** the empty products state is shown

## MODIFIED Requirements

### Requirement: Filter by category and availability

The product list MUST let a shopper filter by the catalog categories. The product list MUST also offer an availability filter that distinguishes available perfumes from perfumes an admin has marked unavailable.

The availability filter MUST NOT offer an out-of-stock stock value. Out-of-stock stock states remain forbidden by the inventory spec. Filtering to available MUST hide unavailable perfumes from that filtered view. Filtering to unavailable MUST show only unavailable perfumes. With no availability filter, both available and unavailable perfumes appear per the unavailable-in-lists rule.

#### Scenario: Shopper filters by a category

- **WHEN** a shopper filters the product list to one category
- **THEN** the list shows only perfumes in that category

#### Scenario: Shopper filters by availability

- **WHEN** a shopper applies the availability filter
- **THEN** the filter offers available and unavailable choices only, every perfume that matches the selected choice and the other active filters remains listed, and no out-of-stock stock choice is offered

#### Scenario: Shopper filters to available

- **WHEN** a shopper applies the availability filter to available
- **THEN** unavailable perfumes are omitted

#### Scenario: Shopper filters to unavailable

- **WHEN** a shopper applies the availability filter to unavailable
- **THEN** only unavailable perfumes are listed
