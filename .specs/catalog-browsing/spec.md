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

Before matching, search text and indexed fields MUST be normalized consistently for Persian/Arabic variants of Yeh and Kaf, whitespace, diacritics, and English letter case. Search uses normalized partial matching; typo-tolerant fuzzy matching is not required for v1. Search normalization MUST be shared between query handling and indexed/searchable data representation so behavior is consistent. On the full catalog results page (`/shop?q=`), `q` is trimmed, normalized and cut at 100 characters, a blank `q` means no search, and, unlike the suggestion panel, there is no 2-character minimum. The category names matched (women, men, cold, warm in both languages) come from one shared table used by both the results page and the suggestions. Unavailable published perfumes remain in results with an unavailable label; drafts and archived perfumes never appear.

#### Scenario: Persian normalization

- **WHEN** a query uses a Persian/Arabic spelling variant of Yeh or Kaf that normalizes to the same stored text
- **THEN** the matching perfume/brand/note/occasion is returned

#### Scenario: Search by scent note or occasion

- **WHEN** a shopper searches for a localized scent-note or occasion label
- **THEN** matching published perfumes are included in results

#### Scenario: Query matches nothing

- **WHEN** a query matches no published perfume, brand, note, occasion, or category
- **THEN** the result state is empty and does not reveal drafts or archived records

### Requirement: Landing search suggestions

The landing search box (`.specs/landing/spec.md`) MUST show an inline suggestion panel while the shopper types. Suggestions use the same normalization, published-only rule and "From" price rule as catalog search.

**Contents.** The panel lists up to 5 perfume rows (thumbnail, localized name, localized brand, "From [lowest enabled-size price] Toman/تومان", and an "Unavailable" label where it applies), then up to 3 brand and note entries combined, then a final "See all results for “q”" option. Brand and note entries link to the filtered catalog through the shared route helper. Categories and occasions have no entries of their own but still match perfumes.

**Querying.** Suggestions start at 2 or more characters after a 250 ms debounce; the latest query wins and stale responses are ignored. Empty or 1-character input shows no panel and no recent searches. The previous results stay visible while the next load.

**API.** `GET /api/v1/catalog/search-suggestions?q=` is a public read returning perfumes, brands and notes grouped in the active locale. It MUST validate `q` with Zod (at most 100 characters), apply a server-side rate limit, send `Cache-Control: no-store`, and never return drafts or archived perfumes. The "See all" link is built on the client as `/shop?q=<raw text>`.

**Popularity.** A perfume shown in the suggestion panel does NOT count as a search-result appearance for Popular; only the full catalog results page does.

**Accessibility and states.** The control uses the ARIA combobox/listbox pattern with `aria-activedescendant`. Arrow keys traverse the rows including the "See all" row; Enter on a highlighted row opens it; Enter with no highlight navigates to `/shop?q=`; Esc closes the panel and a second Esc clears the text; a polite live region announces the result count. The panel opens inline below the input at every screen size (no full-screen takeover), mirrors in RTL and uses storefront tokens in light and dark. Loading shows an inline spinner row; no matches shows "No matches for “q”" plus the "See all" option; an error shows a short message with Retry while the "See all" option keeps working.

#### Scenario: Suggestions for a note

- **WHEN** a shopper types a localized scent-note label of at least 2 characters
- **THEN** matching perfumes and the note entry appear, followed by the "See all results" option

#### Scenario: Enter without a highlighted row

- **WHEN** a shopper presses Enter with text in the box and no row highlighted
- **THEN** the browser navigates to the catalog results URL carrying that text as `q`

#### Scenario: Suggestions do not inflate Popular

- **WHEN** a perfume appears in the suggestion panel
- **THEN** no search-result appearance event is recorded for it

### Requirement: Catalog filters

The product list MUST support these filter groups:

- brand;
- gender (`women`, `men`, `both`);
- temperature (`cold`, `warm`);
- occasion;
- scent note;
- minimum and maximum price in integer Toman;
- category where the current catalog view supports categories;
- purchase availability (`available`, an "Available only" switch that hides published perfumes marked unavailable; it is a purchase-availability filter, never a quantity or stock filter).

Multiple filter groups MUST combine with AND semantics. When multiple values are selected within the same multi-select group, those values MUST combine with OR semantics. The price range is inclusive. Filter behavior MUST be identical on server-rendered initial requests and subsequent infinite-scroll requests. A filter MUST NOT imply stock quantity tracking. Gender and multi-size price-range semantics are confirmed in `.specs/decision-log.md`: Women includes `women` and `both`, Men includes `men` and `both`, a standalone Unisex filter returns only `both`; without a size selection, price range uses the lowest enabled-size price, and with a size selected it uses that size price.

### Requirement: Filters and sorting are reflected in the URL

Search query, selected filters, and sort order MUST be represented in stable URL query parameters on the catalog page `/shop` (`/en/shop` in English). Opening or refreshing a copied URL MUST restore the same search, filter, and sort state. Changing filters or sorting MUST reset the loaded result sequence to its first batch and MUST NOT append results from an obsolete query. Clear-all MUST remove the relevant query parameters. URL state MUST work for Persian RTL and English LTR locales.

The parameter names and value formats below are a stable contract: they are the same in `fa` and `en`, are never translated or localized, and MUST NOT be renamed without a redirect. Links built elsewhere (landing categories, the Shop mega menu, search suggestions) MUST construct catalog URLs through one shared typed route helper rather than hand-written strings.

| Parameter | Filter group | Value | Repeatable |
| --- | --- | --- | --- |
| `q` | search | the shopper's raw search text (normalized only server-side) | no |
| `brand` | brand | brand `id` (UUID) | yes |
| `note` | scent note | scent-note `id` (UUID) | yes |
| `occasion` | occasion | occasion `id` (UUID) | yes |
| `gender` | gender | `women`, `men`, or `unisex` | yes |
| `temperature` | temperature | `cold` or `warm` | yes |
| `priceMin` | price range | non-negative integer Toman, inclusive | no |
| `priceMax` | price range | non-negative integer Toman, inclusive | no |
| `size` | price basis | an enabled bottle size in whole ml (for example `50`) | no |
| `available` | purchase availability | `1`: only published perfumes whose purchase availability is `available`; absent means no constraint | no |
| `sort` | sort | `newest`, `oldest`, `cheapest`, `expensive`, `popular`, `bestseller`, or `suggested` | no |

- Multi-value groups repeat the key (`?brand=<id>&brand=<id>`); values within the group combine with OR and different parameters combine with AND, as defined in "Catalog filters".
- Brand, note, and occasion values are entity `id`s, not names or slugs, so a URL survives renames, language switches, and brands without a Persian alias. Callers (including `GET /api/v1/catalog/menu`) obtain the ids from the API and never construct them from display text.
- `gender=women` means perfumes whose gender is `women` or `both`; `gender=men` means `men` or `both`; `gender=unisex` means only `both` (the database value). This matches the confirmed gender semantics in "Catalog filters".
- Category navigation does not have its own parameter. The women, men, cold, and warm categories are exactly `gender=women`, `gender=men`, `temperature=cold`, and `temperature=warm`; the Popular category is `sort=popular`. The brand list is the brand filter group.
- `sort` is omitted when it equals the default `newest`; a missing `sort` and `sort=newest` MUST yield the same results. Other absent parameters mean "no constraint".
- Unknown parameters, unknown or malformed values, an id that matches no brand/note/occasion, a non-integer or negative price, `priceMin` greater than `priceMax`, and a `size` that is not an enabled size MUST be ignored individually (the rest of the state still applies); they MUST NOT cause an error page. The UI MAY rewrite the URL to its normalized form. An id that exists but has no published perfume simply yields the empty result state.
- Draft and archived perfumes and the continuation cursor are never encoded in the URL. `available=1` is the only availability parameter; any other value is ignored, and there is no quantity-based in-stock/out-of-stock parameter.
- Locale switching preserves these parameters unchanged (they are locale-neutral), as required by `.specs/localization/spec.md`.

#### Scenario: Shopper shares a filtered URL

- **WHEN** a shopper copies and opens a catalog URL with search/filter/sort parameters
- **THEN** the same search/filter/sort state is applied and results are consistent with that state

#### Scenario: Mega-menu brand link

- **GIVEN** the Shop mega menu lists a brand with id `B`
- **WHEN** a shopper activates that brand card
- **THEN** the browser navigates to `/shop?brand=B` (`/en/shop?brand=B` in English) and the catalog shows only published perfumes of that brand

#### Scenario: Multiple values in one group

- **WHEN** the URL is `/shop?note=N1&note=N2&gender=women`
- **THEN** results are women-or-both perfumes having note `N1` or note `N2`

#### Scenario: Language switch keeps the state

- **GIVEN** a shopper is on `/shop?brand=B&sort=cheapest`
- **WHEN** they switch to English
- **THEN** they land on `/en/shop?brand=B&sort=cheapest` with the same results

#### Scenario: Available-only switch

- **GIVEN** a published unavailable perfume matches the other filters
- **WHEN** the URL carries `available=1`
- **THEN** that perfume is absent from the results; without `available=1` it is listed with its unavailable label

#### Scenario: Invalid parameter values

- **WHEN** the URL contains `sort=foo&brand=not-a-uuid&priceMin=abc&gender=women`
- **THEN** the unknown sort, brand, and price values are ignored and the catalog shows the default sort filtered by `gender=women`

### Requirement: Storefront catalog uses infinite scrolling

The storefront product grid MUST initially request up to 24 results and request further batches as the shopper approaches the end of the currently loaded results. The API MUST use cursor-based pagination for the changing public catalog, with a stable deterministic order that prevents duplicate items across successive batches for an unchanged query. The public list is served by `GET /api/v1/catalog/perfumes` and its filter data by `GET /api/v1/catalog/filter-options`, both specified in `.specs/shop-page/spec.md`. Infinite scrolling MUST expose an accessible loading state, a retryable error state, an explicit end-of-results state, and a keyboard-accessible way to request more results when automatic loading is unavailable. Changing search, filters, or sorting MUST clear the current sequence and fetch from the beginning. The filter/sort state is in the URL; a continuation cursor MAY remain transient and need not be shareable.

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

Published unavailable perfumes remain discoverable in relevant catalog and search results, and their product pages remain accessible. The UI MUST clearly indicate unavailability and disable purchase actions; cart and checkout handling is specified in `.specs/cart/spec.md`. The catalog MUST NOT offer an in-stock/out-of-stock filter based on quantity because v1 has no stock tracking. It MAY (and the shop page does) offer the "Available only" purchase-availability switch (`available=1`), which filters on the perfume's admin-set `available`/`unavailable` field, not on any quantity; with the switch off, published unavailable perfumes stay listed and clearly marked.

### Requirement: Product-card price presentation

When no bottle size has been selected, each product card MUST display a localized “From [lowest enabled-size price] Toman/تومان” price. The lowest price is derived from the perfume's current prices for globally enabled bottle sizes. On the product detail page, the displayed price MUST correspond to the currently selected size. The UI MUST NOT imply that all bottle sizes have the same price. When a valid `size` is present in the catalog URL, each card MUST instead show that size's current price labelled with its ml (for example "50 ml · 310,000 Toman"); the "From" wording is used only when no size is selected.

#### Scenario: Product card has multiple size prices

- **WHEN** a published perfume has different prices across enabled sizes
- **THEN** its card displays the lowest current enabled-size price with a localized “From” label and explicit currency

#### Scenario: Shopper selects a bottle size

- **WHEN** a shopper selects a bottle size on the product detail page
- **THEN** the displayed price updates to that size's current price

### Requirement: Sort by price and age

The product list MUST support cheapest, most expensive, newest, oldest, Popular, Best seller, and Suggested. When no sort is specified, default to Newest: publication timestamp descending, then canonical slug ascending. Cheapest orders by the lowest price among a perfume's enabled bottle sizes, lowest first. Most expensive orders by the highest price among a perfume's enabled bottle sizes, highest first. Newest orders by publication timestamp descending; oldest orders by publication timestamp ascending. Popular, Best seller, and Suggested MUST use the canonical ranking definitions below. All sorts MUST have deterministic tie-breaks or a final tie-break by canonical slug ascending.

### Requirement: Popular ranking

Popular is a rolling 30-day score. Each unique perfume-detail view contributes 1.0 point. Each unique search-result appearance contributes 0.2 points (a landing suggestion-panel appearance is not a search-result appearance). Events MUST exclude identified bots/crawlers and be deduplicated so repeated rerenders or repeated event delivery do not inflate the metric. For v1, count at most one detail-view event per perfume per visitor/session per calendar day, and at most one search-result appearance per perfume per normalized search query and visitor/session per calendar day. A perfume's score is the sum of qualifying weighted events in the rolling 30-day window. The score MUST be computed from first-party event data, not inferred from favorite counts. Ties are resolved by most recent qualifying Popular event, then most recent publication timestamp, then slug ascending.

#### Scenario: Popular ranking is calculated

- **WHEN** a shopper requests Popular ordering
- **THEN** perfumes are ordered by their 30-day weighted score and deterministic tie-break rules

### Requirement: Popular ranking interface

Popular scoring MUST be implemented once, behind a narrow server-side interface, `PopularRanking.top(limit: number, filter?: { gender?: 'women' | 'men'; temperature?: 'cold' | 'warm' }): Promise<perfumeId[]>`. It MUST be the only source of Popular order for the Shop mega menu endpoint `GET /api/v1/catalog/menu`, the landing Popular section, and the Popular catalog sort; callers MUST NOT re-implement the score or substitute another signal such as favorites.

- `limit` is a positive integer. For a non-positive `limit` the result is an empty array.
- The result lists distinct ids of published perfumes (available or unavailable; never draft or archived) that have a Popular score greater than 0, ordered by score descending and then the canonical tie-break chain defined in "Popular ranking", containing at most `limit` ids.
- The optional `filter` restricts eligible perfumes before ranking, using the same score and tie-break chain: `gender: 'women'` matches perfumes whose gender is women or both, `gender: 'men'` matches men or both, and `temperature` matches the perfume's classification. A perfume low in the overall order but top in its filtered set is therefore returned. Zero-score perfumes remain ineligible and the result is never padded. (Product spec stores gender as `women`/`men`/`both`; the catalog filter parameter value `unisex` and `both` denote the same group.)
- A perfume with a score of 0 (no qualifying event in the rolling 30-day window) is not eligible, so the result MAY contain fewer than `limit` ids, including none. Callers MUST NOT pad it with another ranking, placeholder perfumes, drafts, or archived perfumes; an empty result is shown as the section's or panel's empty state.
- The 30-day window MUST be evaluated against the request time from the event time, not inferred from the 35-day event retention.
- The interface returns ids only. Callers hydrate the perfumes and MUST re-check that each is still published; a perfume that is no longer published when hydrated is omitted without back-filling.
- Until the Popular scoring service exists, an implementation of the interface that returns `[]` is conformant; callers MUST treat `[]` as a normal result.
- A failure of the ranking source MUST surface as an error to the caller, never as a fallback ordering.

The Popular catalog sort (`sort=popular`) lists every published perfume that matches the active filters, not only those with a positive score: positive scores come first by the canonical order, and perfumes with a score of 0 follow ordered by publication timestamp descending, then slug ascending. Zero-score perfumes are therefore sortable but are not eligible for `PopularRanking.top`, the mega-menu Popular panel, or the landing Popular section.

#### Scenario: Top Popular perfumes are requested

- **GIVEN** three published perfumes with scores 4.2, 1.0, and 0
- **WHEN** `PopularRanking.top(6)` is called
- **THEN** it returns the ids of the first two in that order and omits the zero-score perfume

#### Scenario: No Popular events yet

- **GIVEN** no perfume has a qualifying event in the last 30 days
- **WHEN** `PopularRanking.top(6)` is called
- **THEN** it returns `[]` and the menu panel and landing section show their empty states

#### Scenario: Popular sort still lists every perfume

- **GIVEN** the same three perfumes
- **WHEN** a shopper opens `/shop?sort=popular`
- **THEN** all three appear, the zero-score perfume last

#### Scenario: Ranked perfume is unpublished before hydration

- **GIVEN** `top` returned a perfume id that an admin archives before the caller hydrates it
- **WHEN** the caller builds its response
- **THEN** that perfume is omitted

### Requirement: Public Popular endpoint and favorite lookup

`GET /api/v1/catalog/popular?gender=women|men` or `?temperature=cold|warm` (exactly one filter) is a public read returning up to 7 hydrated published perfumes in `PopularRanking.top(7, filter)` order, with both locales' labels, the primary image, the "From" price and the availability flag. It is on the public-cache allowlist (`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`), carries no user data and rejects an invalid or missing filter with a validation error. It serves the landing Popular tabs other than the server-rendered Women tab.

A signed-in shopper's favorite state for visible perfumes is read through one private, `Cache-Control: private, no-store` call that accepts a bounded list of perfume ids and returns which of them the shopper has actively favorited. Guests make no such call.

#### Scenario: Popular endpoint for a filter

- **GIVEN** three cold perfumes have positive scores
- **WHEN** a client requests `/api/v1/catalog/popular?temperature=cold`
- **THEN** the three perfumes are returned in score order with no padding

### Requirement: Best seller ranking

Best seller ranks perfumes by the sum of purchased bottle quantities in orders with verified successful payment, excluding orders that have been cancelled or fully refunded (`paid_at IS NOT NULL AND state NOT IN ('cancelled', 'refunded')`, `.specs/orders/spec.md`). Each order line quantity is from 1 through 5; sum the actual quantity rather than counting lines or orders. V1 supports full refunds only. Ties are resolved by most recent qualifying paid order containing the perfume, then most recent publication timestamp, then slug ascending.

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

The landing page's Popular section and the hero's Popular-first selection MUST use Popular ranking (`PopularRanking`), never a feature-specific approximation; Best seller and Suggested are catalog sorts only (they are not landing sections). Catalog sorting MUST use these same canonical definitions rather than feature-specific approximations.


### Requirement: Ranked catalog results respect publication and availability separately

Popular, Best seller, and Suggested may include a published perfume even if its purchase availability is `unavailable`. The row/card MUST show the unavailable state and MUST NOT allow add-to-cart or checkout action for that product. Archived and draft perfumes are excluded from all public catalog/ranking results. Disabling a global bottle size prevents selection of that size, while a published perfume may remain visible with its other enabled sizes.

### Requirement: Perfume detail route

The public perfume detail page MUST be served at `/perfume/{slug}` in Persian (default, unprefixed) and `/en/perfume/{slug}` in English, following `prefix_except_default` from `.specs/localization/spec.md`. `{slug}` is a slug from `perfume_slugs` (lowercase ASCII letters, digits, and single hyphens) and is the same in both locales; it is never translated or derived from the Persian name. A perfume URL is always built from the perfume's current slug through one shared typed route helper, never from the id or the display name.

- A request whose slug is the perfume's current slug and whose perfume is published renders the page, including when the perfume is `unavailable`.
- A request whose slug is a historical (non-current) slug of a published perfume MUST permanently redirect (HTTP 301) to the current slug in the same locale, preserving the locale prefix and query string, as required by `.specs/products/spec.md`.
- A slug that does not exist, or that belongs to a draft or archived perfume, MUST return the storefront 404 page and MUST NOT reveal that the perfume exists. Slug matching is exact; there is no case-insensitive or fuzzy fallback.
- Locale switching on a perfume page MUST land on the same slug under the other locale's prefix. The canonical URL and the `fa`/`en` `hreflang` pair follow `.specs/seo-and-performance/spec.md` and use current slugs only.
- A perfume page opened in the Shop mega menu, landing sections, catalog cards, search results, and favorites MUST use this route. On the desktop shop grid, a plain click on a card MAY present that route as a dialog over the shop (client navigation only); opening the same URL directly, refreshing, or using a modified click always renders the dedicated page. See `.specs/shop-page/spec.md`.

#### Scenario: Open a perfume from the mega menu

- **GIVEN** the menu returns a Popular perfume with slug `oud-royal`
- **WHEN** a shopper activates its card in the English locale
- **THEN** the browser navigates to `/en/perfume/oud-royal`

#### Scenario: Visit an old slug

- **GIVEN** a published perfume's slug changed from `oud-royal` to `royal-oud`
- **WHEN** a client requests `/perfume/oud-royal`
- **THEN** it receives a permanent redirect to `/perfume/royal-oud`

#### Scenario: Visit a non-public perfume

- **WHEN** a client requests the slug of a draft or archived perfume
- **THEN** the storefront 404 page is returned

## Assumptions

- The product owner confirmed (2026-10-18) that a zero-score perfume is not eligible for `PopularRanking.top`, the Popular menu panel, or the landing Popular section, while the Popular sort still lists it last.
- Filter values for brand, note, and occasion are entity `id`s (UUIDs) because the menu endpoint returns ids, not slugs; brands, notes, and occasions have no slug column in v1. Human-readable brand or note URLs would need a separate decision and schema change.
- The `unisex` URL token is the public name for the stored gender value `both`, matching the standalone "Unisex" filter wording.
- `size` is the selected bottle size in ml; it only changes the price basis described in "Catalog filters" and is omitted when no size is selected.
- Invalid URL state is ignored rather than rejected, to keep shared and old links working.
- Detail and catalog routes are not prefixed with a category or brand segment; the former `/shop/{category}` prototype path is not part of v1.
- Indexing, canonical URLs and shared-cache keys for `/shop?...` are decided in `.specs/seo-and-performance/spec.md` (confirmed 2026-10-20): only plain `/shop` and `/en/shop` are indexable; any URL with a query is `noindex,follow` and canonical to the plain page; the first 24 results are server-rendered for every URL state, and only facet-only URLs are shared-cached under a normalized key.
- A brand-list landing view (a page listing all brands) has no route in this amendment; v1 reaches brands through the brand filter and the Shop mega menu.
