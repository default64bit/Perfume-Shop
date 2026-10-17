# catalog-browsing

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Public catalog access for guests and logged-in users: discovery, bilingual search, filters, sorting, categories, and infinite scrolling. The public storefront uses a 24-perfume fetch batch for infinite scroll. Admin data tables use separate explicit Previous/Next pagination controls as defined in `AGENTS.md` and the applicable admin feature specs. Supply is unlimited, so availability is not a stock state; published unavailable perfumes remain visible but cannot be purchased.

## Requirements

### Requirement: Public catalog access

Product browsing, search, filtering, and sorting MUST work without an account. Landing-page product sections MUST use the same published public catalog data and ranking definitions as the catalog. Drafts and archived perfumes MUST never appear in public catalog or search results. Unavailable published perfumes remain visible and MUST be clearly marked as unavailable.

### Requirement: Catalog categories

The catalog MUST offer women, men, cold, warm, brand list, and popular perfumes. Women includes perfumes whose gender is `women` or `both`; men includes perfumes whose gender is `men` or `both`. Cold and warm follow the product's temperature classification. Brand list provides reusable brand entries and the published perfumes assigned to each. Category/brand navigation labels MUST use the active locale.

### Requirement: Bilingual normalized search

The landing page and product-list page MUST each include a search box. Search MUST consider published perfumes and match their Persian and English names, localized brand names, scent-note labels, occasion labels, and relevant category names (women, men, cold, warm, brand list, popular perfumes). A match against a brand, note, or occasion MUST be capable of returning the related perfumes; matching category/brand/note/occasion navigation entries MAY be shown alongside perfume results.

Before matching, search text and indexed fields MUST be normalized consistently for Persian/Arabic variants of Yeh and Kaf, whitespace, diacritics, and English letter case. Search uses normalized partial matching; typo-tolerant fuzzy matching is not required for v1. Search normalization MUST be shared between query handling and indexed/searchable data representation so behavior is consistent. Unavailable published perfumes remain in results with an unavailable label; drafts and archived perfumes never appear.

#### Scenario: Persian normalization

- **WHEN** a query uses a Persian/Arabic spelling variant of Yeh or Kaf that normalizes to the same stored text
- **THEN** the matching perfume/brand/note/occasion is returned

#### Scenario: Search by scent note or occasion

- **WHEN** a shopper searches for a localized scent-note or occasion label
- **THEN** matching published perfumes are included in results

#### Scenario: Query matches nothing

- **WHEN** a query matches no published perfume, brand, note, occasion, or category
- **THEN** the result state is empty and does not reveal drafts or archived records

### Requirement: Catalog filters

The product list MUST support these filter groups:

- brand;
- gender (`women`, `men`, `both`);
- temperature (`cold`, `warm`);
- occasion;
- scent note;
- minimum and maximum price in integer Toman;
- category where the current catalog view supports categories.

Multiple filter groups MUST combine with AND semantics. When multiple values are selected within the same multi-select group, those values MUST combine with OR semantics. The price range is inclusive. Filter behavior MUST be identical on server-rendered initial requests and subsequent infinite-scroll requests. A filter MUST NOT imply stock quantity tracking. Gender and multi-size price-range semantics are confirmed in `.specs/decision-log.md`: Women includes `women` and `both`, Men includes `men` and `both`, a standalone Unisex filter returns only `both`; without a size selection, price range uses the lowest enabled-size price, and with a size selected it uses that size price.

### Requirement: Filters and sorting are reflected in the URL

Search query, selected filters, and sort order MUST be represented in stable URL query parameters. Opening or refreshing a copied URL MUST restore the same search, filter, and sort state. Changing filters or sorting MUST reset the loaded result sequence to its first batch and MUST NOT append results from an obsolete query. Clear-all MUST remove the relevant query parameters. URL state MUST work for Persian RTL and English LTR locales.

#### Scenario: Shopper shares a filtered URL

- **WHEN** a shopper copies and opens a catalog URL with search/filter/sort parameters
- **THEN** the same search/filter/sort state is applied and results are consistent with that state

### Requirement: Storefront catalog uses infinite scrolling

The storefront product grid MUST initially request up to 24 results and request further batches as the shopper approaches the end of the currently loaded results. The API MUST use cursor-based pagination for the changing public catalog, with a stable deterministic order that prevents duplicate items across successive batches for an unchanged query. Infinite scrolling MUST expose an accessible loading state, a retryable error state, an explicit end-of-results state, and a keyboard-accessible way to request more results when automatic loading is unavailable. Changing search, filters, or sorting MUST clear the current sequence and fetch from the beginning. The filter/sort state is in the URL; a continuation cursor MAY remain transient and need not be shareable.

#### Scenario: More results exist

- **WHEN** the shopper reaches the end of the currently loaded batch and more matching results exist
- **THEN** the storefront loads the next batch without requiring page-number navigation

#### Scenario: No more results exist

- **WHEN** all results for the current catalog query have been loaded
- **THEN** the storefront indicates that there are no more results and does not issue repeated empty fetches

#### Scenario: A load-more request fails

- **WHEN** a request for the next batch fails
- **THEN** the loaded products remain visible and the shopper can retry without duplicating products

### Requirement: No inventory-based filter

Published unavailable perfumes remain discoverable in relevant catalog and search results, and their product pages remain accessible. The UI MUST clearly indicate unavailability and disable purchase actions; cart and checkout handling is specified in `.specs/cart/spec.md`. The catalog MUST NOT offer an in-stock/out-of-stock filter based on quantity because v1 has no stock tracking.

### Requirement: Product-card price presentation

When no bottle size has been selected, each product card MUST display a localized “From [lowest enabled-size price] Toman/تومان” price. The lowest price is derived from the perfume's current prices for globally enabled bottle sizes. On the product detail page, the displayed price MUST correspond to the currently selected size. The UI MUST NOT imply that all bottle sizes have the same price.

#### Scenario: Product card has multiple size prices

- **WHEN** a published perfume has different prices across enabled sizes
- **THEN** its card displays the lowest current enabled-size price with a localized “From” label and explicit currency

#### Scenario: Shopper selects a bottle size

- **WHEN** a shopper selects a bottle size on the product detail page
- **THEN** the displayed price updates to that size's current price

### Requirement: Sort by price and age

The product list MUST support cheapest, most expensive, newest, oldest, Popular, Best seller, and Suggested. When no sort is specified, default to Newest: publication timestamp descending, then canonical slug ascending. Cheapest orders by the lowest price among a perfume's enabled bottle sizes, lowest first. Most expensive orders by the highest price among a perfume's enabled bottle sizes, highest first. Newest orders by publication timestamp descending; oldest orders by publication timestamp ascending. Popular, Best seller, and Suggested MUST use the canonical ranking definitions below. All sorts MUST have deterministic tie-breaks or a final tie-break by canonical slug ascending.

### Requirement: Popular ranking

Popular is a rolling 30-day score. Each unique perfume-detail view contributes 1.0 point. Each unique search-result appearance contributes 0.2 points. Events MUST exclude identified bots/crawlers and be deduplicated so repeated rerenders or repeated event delivery do not inflate the metric. For v1, count at most one detail-view event per perfume per visitor/session per calendar day, and at most one search-result appearance per perfume per normalized search query and visitor/session per calendar day. A perfume's score is the sum of qualifying weighted events in the rolling 30-day window. The score MUST be computed from first-party event data, not inferred from favorite counts. Ties are resolved by most recent qualifying Popular event, then most recent publication timestamp, then slug ascending.

#### Scenario: Popular ranking is calculated

- **WHEN** a shopper requests Popular ordering
- **THEN** perfumes are ordered by their 30-day weighted score and deterministic tie-break rules

### Requirement: Best seller ranking

Best seller ranks perfumes by the sum of purchased bottle quantities in orders with verified successful payment, excluding orders that have been fully refunded. Each order line quantity is from 1 through 5; sum the actual quantity rather than counting lines or orders. V1 supports full refunds only. Ties are resolved by most recent qualifying paid order containing the perfume, then most recent publication timestamp, then slug ascending.

### Requirement: Suggested ranking

Suggested ranks published perfumes by the count of current active favorites from logged-in users whose accounts are not disabled. Archived perfumes are excluded while archived even when favorite rows remain; if republished, retained active favorites count again. A disabled account's favorite rows are retained but MUST be excluded from the live Suggested count while the account stays disabled; they become eligible again immediately on re-enable, subject to the favorited perfume's own publish/archive/availability state. A user may have at most one active favorite for each perfume. Removing a favorite removes it from the active count. Ties are resolved by most recent active favorite creation for the perfume, then most recent publication timestamp, then slug ascending. Favorites may refer to a published unavailable perfume; availability is not a stock state and does not automatically remove a favorite. Suggested MUST be available as a catalog sort option and as a fixed landing-page section immediately after Best seller. The section is implemented in code, not admin-reorderable.

#### Scenario: Disabling an account excludes its favorites from Suggested

- **GIVEN** a user's favorite counts toward a perfume's Suggested ranking
- **WHEN** an admin disables that user's account
- **THEN** the favorite record is retained but no longer counted toward Suggested while the account is disabled

#### Scenario: Re-enabling an account restores its favorites to Suggested

- **GIVEN** a disabled account's retained favorite was excluded from Suggested
- **WHEN** an admin re-enables the account
- **THEN** the favorite counts toward Suggested again immediately, subject to the favorited perfume's own publish/archive/availability state

### Requirement: Ranking consistency

The landing page's Most popular section MUST use Popular ranking. The Best sellers section MUST use Best seller ranking. Catalog sorting MUST use these same canonical definitions rather than feature-specific approximations.


### Requirement: Ranked catalog results respect publication and availability separately

Popular, Best seller, and Suggested may include a published perfume even if its purchase availability is `unavailable`. The row/card MUST show the unavailable state and MUST NOT allow add-to-cart or checkout action for that product. Archived and draft perfumes are excluded from all public catalog/ranking results. Disabling a global bottle size prevents selection of that size, while a published perfume may remain visible with its other enabled sizes.

