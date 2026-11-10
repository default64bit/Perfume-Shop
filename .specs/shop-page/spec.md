# shop-page

## Scope

Phase: **v1**. This feature is included in the first release.

Status: complete for v1 scope as decided in the wayfinder map "Shop page, product dialog and add-to-cart" (see `.specs/decision-log.md`). Build plan, constitution check and slice order: `.specs/shop-page/plan.md`. Prototypes (throwaway, not merged): branches `prototype/dialog-routing`, `prototype/add-to-cart-motion` and `prototype/product-page` (dedicated page, three variants; the prototype files were set aside outside the repository and are not yet on that branch); research notes on branches `research/figma-shop-inventory`, `research/shop-code-readiness` and `research/dialog-over-page-routing`.

## Purpose

The storefront shop at `/shop` (`/en/shop`): search, filters, sort, an infinite-scrolling product grid, the product dialog over the grid, the dedicated perfume page, reviews, and add-to-cart. URL parameter names, sorts, infinite scrolling and the perfume route are owned by `.specs/catalog-browsing/spec.md`; indexing, rendering and cache rules by `.specs/seo-and-performance/spec.md`. Visual source: Figma file `CC2UAvtrSVZeDoH9pWni5m`, page "Landing", frames `Shop / Filters / Desktop|Mobile|Mobile Drawer` (`153:7824`, `153:7969`, `153:8248`) and their dark twins; the other, filter-less shop design is not implemented.

## Requirements

### Requirement: Filters apply immediately and keep the URL current

Every filter, sort and price change MUST apply at once on desktop and in the mobile drawer, with no Apply button. Each change MUST update the URL query (the contract in `catalog-browsing`), reset the result sequence to its first batch, and ignore responses for an obsolete query. Filter and sort changes MUST use history `replace`, so Back leaves the shop instead of stepping through toggles. Submitting a new search MUST use history `push`.

#### Scenario: Shopper toggles filters then goes back

- **GIVEN** a shopper opened `/shop` from the landing page and toggled three filters
- **WHEN** they press Back
- **THEN** they return to the landing page, not to an earlier filter state

#### Scenario: Obsolete response

- **WHEN** the shopper changes a filter while the previous query's batch is still loading
- **THEN** the late response is ignored and no stale product is shown

### Requirement: Filter groups and controls

The panel MUST offer these groups, each multi-select with OR inside a group and AND across groups (even though Figma draws one selection per group):

- **Category** (`gender`): Women, Men, Unisex (added; Figma draws only Women and Men). Women includes perfumes whose gender is `both`; Men likewise; Unisex means `both` only.
- **Temperature**: Cold, Warm.
- **Occasion** (added; not drawn): text-only filter chips in the Filter chip style.
- **Notes**: note pills with the image disc as drawn; a note without an image uses the swatch disc.
- **Brands**: brand cards as drawn; a brand without an image shows a text-only card (the design-system fallback required by the products spec). A selected brand card uses the inverse fill, as a selected note does (not drawn in Figma).
- **Price**: see "Price range".
- **Available only**: a switch writing `available=1` (absent when off). Its helper copy reads "Unavailable perfumes stay listed." when off and "Unavailable perfumes are hidden." when on, as drawn.

Notes and Brands are single-row carousels with prev/next controls (owner request 2026-11-09; the clipped Figma frames imply a scrolling row), long names truncated so no option overflows the panel, and load every note and brand that has at least one published perfume. Each group's title carries an icon, and while the group has a selection its title text and icon take the group's own accent colour. There is no search box inside a group in v1 and no bottle-size control: `size` remains a price basis in the URL/API contract only. The panel sits at the inline-start of the results column (right in `fa`), 300 px wide on desktop, and mirrors in RTL.

#### Scenario: Two values in one group

- **WHEN** a shopper selects Women and Men
- **THEN** the URL carries `gender=women&gender=men` and results are women, men and unisex perfumes

#### Scenario: Brand without an image

- **WHEN** a brand has no uploaded image
- **THEN** its card shows its name only, in the same card shape

### Requirement: Price range

The price control is a two-knob range slider. Its bounds MUST come from data: the lowest and highest "From" price (lowest enabled-size price) across published perfumes, supplied with the filter options; Figma's 100,000 to 400,000 is only a sample. The step is 10,000 Toman. Both knobs MUST work from the keyboard (Reka UI slider semantics) and mirror in RTL (the low value at the inline-start). Values display with the unit `تومان`/`Toman` in the active locale's digits. The URL commits after a 300 ms debounce; a knob resting at its bound omits that parameter (`priceMin`/`priceMax`).

#### Scenario: Shopper moves a knob

- **WHEN** a shopper drags the low knob to 150,000 and pauses for 300 ms
- **THEN** `priceMin=150000` is added with `replace` and the results reload from the first batch

#### Scenario: Knob returns to the bound

- **WHEN** the low knob is moved back to the lowest bound
- **THEN** `priceMin` is removed from the URL

### Requirement: Mobile filter drawer, sort sheet and active filters

Below `lg`, the panel appears in a bottom drawer (handle, 608 px tall as drawn) opened by the Filters button. The drawer MUST have a title "Filters", a close button, a scrolling body, and a sticky footer with "Clear all" and a "Show results" button that only closes the drawer. Because filters apply live, the grid behind the scrim updates while the drawer is open. The Filters button MUST show a badge with the number of active filter groups. The sort chip MUST open a bottom sheet listing the seven sorts as a single-choice list. A row of removable active-filter chips (as drawn) MUST sit under the toolbar and end with a "Clear all" text button; chips read, for example, "Men", "Cold", "Lemon", "100,000–400,000 Toman" and "Available only". On desktop there is no chips row: the rail shows the selected states and a "Clear all" control appears at the top of the rail whenever any filter is active. No result count is shown in v1; a polite live region announces that results updated.

#### Scenario: Clear all

- **WHEN** a shopper activates Clear all
- **THEN** every filter, the price range and `available` are removed from the URL while `q` and `sort` are kept, and the first batch reloads

### Requirement: Search box, empty state and stale ids

The search box on `/shop` MUST show the current `q`. Submitting a new search MUST keep the active filters and replace `q`; clearing the box MUST remove `q`. When no perfume matches, the results column MUST show the Figma "No perfumes found" empty state with a "Clear filters" action when any filter is active and a "Clear search" action when `q` is set. A brand, note or occasion id in the URL that matches no entity MUST be ignored (per `catalog-browsing`) and the URL MUST then be silently rewritten to its normalized form with `replace`.

#### Scenario: Refining a search

- **GIVEN** the URL is `/shop?q=oud&gender=women`
- **WHEN** the shopper searches for "rose"
- **THEN** the URL becomes `/shop?q=rose&gender=women` (a new history entry)

#### Scenario: Nothing matches

- **WHEN** the active filters and search match no published perfume
- **THEN** the empty state appears with the applicable clear actions and no error is shown

#### Scenario: Stale brand id

- **WHEN** a shared URL carries a brand id that no longer exists
- **THEN** the results ignore it and the URL is rewritten without it

### Requirement: Public catalog list endpoint

`GET /api/v1/catalog/perfumes` is a public read that takes the full `/shop` query (`q`, `brand`, `note`, `occasion`, `gender`, `temperature`, `priceMin`, `priceMax`, `size`, `available`, `sort`, plus an opaque `cursor`) and returns `{ items, nextCursor, unknownIds }` with at most 24 items (`unknownIds` lists the brand, note and occasion ids in the request that match no entity; they were ignored, and the page uses them to rewrite its URL without them); the client cannot choose a limit. Query parsing MUST be lenient: an unknown parameter or an invalid, unknown or contradictory value is dropped on its own and never causes a 400 (the `catalog-browsing` ignore rules), and `sort` defaults to `newest`. A repeated multi-value parameter beyond a sane bound (at most 50 values in total) is truncated.

- **Cursor.** The cursor is an opaque keyset token carrying the sort, the sort key values and the canonical slug as the final tie-break, so batches never repeat or skip items for an unchanged query. A malformed cursor, or a cursor issued for a different sort, MUST answer `400 invalid_cursor`; the client then restarts from the first batch. The cursor is never placed in the page URL.
- **Completeness.** Perfumes that are not publicly complete (no slug, no primary image, or no price for an enabled size) MUST be excluded in the query itself, so every batch except the last contains exactly 24 items.
- **Caching.** The path is on the public API allowlist in `shared/utils/route-rules.ts` (`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`); the handler MUST answer `Cache-Control: no-store` when the request carries `q`, `priceMin`, `priceMax` or `size` (the same rule as the page cache in `seo-and-performance`). The response contains no user data.
- **Client state.** Each batch is a Vue Query infinite page keyed by the normalized URL state, so changing the state starts a new sequence and an old response can never append. The first batch is prefetched on the server for every valid URL state (the shared page cache follows `seo-and-performance`).

#### Scenario: Invalid cursor

- **WHEN** a client sends a cursor issued for `sort=cheapest` together with `sort=newest`
- **THEN** the API answers `400 invalid_cursor` and no items

#### Scenario: Incomplete perfume

- **GIVEN** a published perfume has no primary image
- **WHEN** a batch is requested
- **THEN** that perfume is not counted and the batch still holds 24 items when more complete perfumes exist

#### Scenario: Search is not cached

- **WHEN** a client requests `/api/v1/catalog/perfumes?q=oud`
- **THEN** the response carries `Cache-Control: no-store`

### Requirement: Product card payload

Each item is the shared card (`id`, `slug`, `name` in both locales, `image`, `unavailable`) extended with:

- `brand`: the localized brand name in both locales (a brand without a Persian alias shows its English name in `fa`);
- `notes`: at most 2 localized scent-note names per locale, ordered by the note's published-perfume count descending, then localized name ascending, then id (the schema has no per-perfume note order and v1 adds no admin note-ordering UI); the UI joins them with the locale's list separator;
- `fromPriceToman` (lowest enabled-size price, integer Toman) and, when a valid `size` was requested, `sizeMl` with `fromPriceToman` holding that size's price. The card's price row shows a small lead ("From" when `sizeMl` is null, "N ml" when it is not) above the bold amount with its currency;
- `rating`: `{ average, count }`, the verified-review summary defined for the perfume detail (`average` unrounded and null when there is no verified review).

The card (owner request 2026-11-08, decision log "Shop product card redesign") shows, top to bottom: a square photo, the brand on one line, the name clamped to two lines with an ellipsis, the notes as up to two chips on one row, the rating (a star, the one-decimal average in the locale's digits and "(count)", or "No ratings yet"), then the price row pinned to the bottom with a decorative primary arrow chip at its end. Each row keeps its height when its content is short or absent, so every card in the grid is the same height. The arrow chip is not a control: the name stays the card's only link (stretched over the card) and the favorite heart its only button.

An unavailable perfume keeps its card (dimmed photo and name, red "Unavailable" in place of the price) and cannot be added to the cart from the grid.

#### Scenario: Card notes chips

- **GIVEN** a perfume has four scent notes
- **WHEN** its card is rendered in `en`
- **THEN** the card shows two chips: the notes with the highest published-perfume counts

#### Scenario: Card rating

- **GIVEN** a perfume has verified reviews ranked 5 and 4 and a pending review ranked 1
- **WHEN** its card is rendered in `en`
- **THEN** the card shows "4.5" and "(2)", and the pending review is not counted
- **AND** a perfume with no verified review shows "No ratings yet"

#### Scenario: Equal card heights

- **GIVEN** one perfume with a one-word name and no notes and another with a four-line name and two notes
- **WHEN** both are in the same grid row
- **THEN** both cards have the same height and the long name ends in an ellipsis after two lines

### Requirement: Sorts in the list endpoint

All seven sorts MUST be served, each by its canonical definition in `catalog-browsing`: Newest, Oldest, Cheapest and Most expensive from published-at and enabled-size prices; Suggested from current active favorites of non-disabled accounts; Popular from the rolling 30-day weighted `catalog_events` score; Best seller from bottle quantities in paid, not fully refunded orders. Popular and Best seller are real queries written to the spec and tested with fixtures. While no events are recorded and no orders exist (event recording and checkout are outside this effort) every perfume scores 0, so by the specified tie-breaks both degrade to newest-first; nothing is hidden or faked. A failure of a ranking source surfaces as an error, never as a fallback order.

#### Scenario: No ranking data yet

- **GIVEN** no event or order exists
- **WHEN** a shopper opens `/shop?sort=popular`
- **THEN** every published perfume is listed newest-first

#### Scenario: Suggested

- **GIVEN** perfume A has 3 active favorites from enabled accounts and perfume B has 5, of which 3 come from a disabled account
- **WHEN** a shopper opens `/shop?sort=suggested`
- **THEN** A is listed before B

### Requirement: Filter options endpoint

`GET /api/v1/catalog/filter-options` is a public read returning: `brands` and `notes` (each with `id`, both-locale `name` and an optional `image`, uncapped, only entries referenced by at least one published perfume, available or not, ordered by published-perfume count descending then localized name then id), `occasions` (same rule, no image), and `priceBounds` (`min` and `max` of the lowest enabled-size price over published perfumes, integer Toman; both null when nothing is published). It carries no per-option counts and no sizes list. It is on the public API allowlist (`s-maxage=60, stale-while-revalidate=300`) and is prefetched on the server together with the first catalog batch. It never includes drafts, archived perfumes or user data.

#### Scenario: Unreferenced brand

- **GIVEN** a brand referenced only by an archived perfume
- **WHEN** filter options are requested
- **THEN** that brand is absent

### Requirement: Favorites on the infinite grid

A guest makes no favorites call. A signed-in shopper makes one private lookup per loaded batch, passing that batch's own ids (at most 24, the same as the lookup cap), and the results merge into one client-side set; the composable MUST NOT re-sort and truncate the ids of the whole grid. Toggling a heart updates it at once and rolls back with an error toast on failure; a guest tapping a heart opens the sign-in dialog with the favorite intent (`decision-log`). Cached HTML carries no heart state.

#### Scenario: Hearts on a later batch

- **GIVEN** a signed-in shopper has loaded three batches of 24
- **WHEN** the third batch arrives
- **THEN** one lookup is made with only that batch's 24 ids and its hearts are correct without changing the first batches

### Requirement: Results search matching

On `/shop`, `q` is trimmed, normalized with the shared search normalizer and cut at 100 characters; a blank `q` is no search. Results include perfumes whose normalized text matches by name, brand, note or occasion label (`perfumes.search_text`) and perfumes of a matching category name (women, men, cold, warm, in both languages). The category-name table is one shared module used by this endpoint and by the suggestion panel. There is no minimum length.

#### Scenario: One-character search

- **WHEN** a shopper submits `q=a`
- **THEN** results are filtered by that one-character normalized match without an error

### Requirement: Product dialog over the shop grid

Opening a perfume from a card on the `/shop` grid MUST show the perfume in a dialog over the shop and change the address to the perfume's own URL (`/perfume/{slug}`, `/en/perfume/{slug}`, built by the shared route helper). Opening the same URL any other way MUST render the dedicated perfume page instead. Prototype: branch `prototype/dialog-routing` (simulated browser; not merged). The mechanism is the "modal route" pattern researched in `docs/research/dialog-over-page-routing.md`:

- **Route and token.** `/perfume/[slug]` stays one route that renders the dedicated, server-rendered page. A client-only opener (`usePerfumeDialog()`) pushes that URL with history state `{ tok, bg, depth }`: `tok` is a token minted once per page load (client-only), `bg` is the shop URL including its query, `depth` is the number of history steps since the shop. The dialog shows only when the current entry's `tok` equals the current page load's token. A refresh, a pasted link, a new tab and a shared link therefore never match and show the dedicated page. The server never renders a dialog, and hydration is identical to the dedicated page.
- **Card.** Each card is a real link (`<a href>` to the perfume URL). Only a plain primary-button click opens the dialog; ctrl/cmd/shift/middle click and any other modified click follow the link normally.
- **Shop behind.** The shop page stays mounted while the dialog is open, so its loaded batches, scroll offset and filter state are untouched. Focus returns to the originating card when the dialog closes (an explicit opener id is stored, because Safari does not focus clicked buttons).
- **Closing.** X, Esc and an outside click close the dialog by going back `depth` history steps, so the history ends exactly where it began. Browser Back closes it; Forward reopens it.
- **Perfume to perfume.** Opening another perfume from inside the dialog replaces the current history entry (same `bg` and `depth`), so Back, X and Esc all agree and one step returns to the shop.
- **Stale cards.** The shop's loaded list can be minutes old. If the clicked perfume's slug has since been renamed, the dialog replaces the address with the current slug in place and stays open. If the perfume is no longer public, the dialog performs a full page load of the URL so the server answers the real 404 (`catalog-browsing`); the dialog never shows a client-only not-found state. Slug resolution therefore lives in the dialog's data layer, not in page-level `validate`, because a failing page `validate` is fatal on the client.
- **After a refresh.** After a refresh on a dialog URL the dedicated page renders, and Back goes to the shop's fresh first batch; loaded batches are not persisted across page loads (the continuation cursor is transient).
- **Phone width (below `lg`).** There is no dialog: tapping a card navigates normally to the dedicated page (Figma draws the mobile perfume as a page, `56:1306`), and Back restores the shop from the Vue Query cache and the saved scroll offset.
- **Dedicated page.** Its own page view (see "Dedicated perfume page"), not the dialog's view, on a page with no scrim (Figma has no desktop page frame, gap G7). The "Shop" crumb of its breadcrumb goes Back when the previous history entry is the shop, otherwise it opens a fresh `/shop` in the active locale.
- **Language switch.** Switching language with the dialog open replaces the current entry with the other locale's URL and a localized `bg`; the dialog stays open and the shop behind switches language.
- **Sign-in layer.** The global sign-in dialog opened from inside the product dialog (favorite, write a review) is not a history entry; Esc closes only the topmost layer.
- **Headings and freshness.** The dialog's view uses `DialogTitle` (an `h2`); the dedicated page's view uses the page's only `h1`. The dedicated page refetches its data on mount so it is never up to the 60-second page-cache age behind the dialog.
- **State.** Dialog state (`backgroundRoute`, `depth`) lives in a Pinia `perfume-dialog` store (never a module-level ref, to avoid SSR leakage), updated only from the router's `afterEach`; the opener is generic (it knows a route and a background path, not "shop") so landing, the mega menu and favorites can adopt it later. The host in the default layout reads `useRouter().currentRoute`, not `useRoute()`, and `app.vue` renders `<NuxtPage :route="backgroundRoute">`. Nuxt's default scroll-to-top MUST be disabled for dialog navigations.
- **Detail-view event.** Recording Popular detail-view events is outside this effort; the dialog open and the dedicated page load are each a single place where it can be added, counting once per visitor per perfume per day as `catalog-browsing` defines.

#### Scenario: Click opens a dialog

- **GIVEN** a shopper has scrolled the shop through three batches
- **WHEN** they click a card
- **THEN** a dialog opens, the address is that perfume's URL, and closing it returns to the same batches and scroll offset with focus on the card

#### Scenario: Refresh while the dialog is open

- **WHEN** the shopper refreshes the page
- **THEN** the dedicated perfume page renders without a dialog, and Back leads to the shop's first batch

#### Scenario: Shared link and modified click

- **WHEN** a perfume URL is pasted into a new tab, or a card is ctrl/cmd/middle-clicked
- **THEN** the dedicated page renders in the new tab and Back has no earlier entry

#### Scenario: Perfume to perfume

- **GIVEN** a dialog is open from the shop
- **WHEN** the shopper opens a related perfume and then presses Back
- **THEN** the dialog closes and the shop shows (one history step)

#### Scenario: Renamed or removed perfume

- **GIVEN** the loaded shop lists a perfume whose slug was renamed, and another that was archived
- **WHEN** the shopper clicks each
- **THEN** the first opens with the address corrected in place, the second triggers a full page load that returns the server 404

#### Scenario: Phone width

- **GIVEN** a viewport below `lg`
- **WHEN** the shopper taps a card
- **THEN** the dedicated page shows without a dialog, and Back restores the shop at its previous batch count and offset

#### Scenario: Sign-in from the dialog

- **GIVEN** the sign-in dialog is open above the product dialog
- **WHEN** the shopper presses Esc
- **THEN** only the sign-in dialog closes

### Requirement: Perfume detail content

The product dialog shows this content from its view component, in this order (the dedicated page shows the same data in its own layout; see "Dedicated perfume page"): brand, name, notes line, description, attribute line, optional detail rows, bottle sizes, Add to cart with the favorite heart, then the Reviews card.

- **Notes line.** All of the perfume's notes (not only the two on a card), ordered by the note's published-perfume count descending, then localized name, then id.
- **Description.** Plain text with its intentional line breaks preserved (`products` spec); never rendered as HTML.
- **Attribute line.** "Gender · Temperature · Occasions": gender `both` reads "Unisex" (`Women`/`Men` otherwise), temperature is Cold or Warm, and every occasion is listed ordered by localized name, separated with `·`.
- **Detail rows.** The optional bilingual label/value rows (`products` spec) render as a small label-and-value list directly under the attribute line in their configured order, and are omitted when there are none.
- **Locale.** Everything uses the active locale; the UI never substitutes the other language.

#### Scenario: Detail rows absent

- **GIVEN** a published perfume has no detail rows
- **WHEN** its dialog or page renders
- **THEN** no details list and no empty heading appear

### Requirement: Image slider

The perfume's images (up to 10) are shown in a slider built on the project's shadcn carousel (`components/ui/carousel`), on desktop and mobile. The primary image is first, followed by the others in saved order; each image carries its locale alt text. With one image there is no slider chrome and the layout is exactly as drawn. With two or more images, bullets MUST appear centered at the bottom of the image area, over the image, one bullet per image; the current image's bullet is visually distinct, and each bullet is a keyboard- and touch-accessible button that scrolls to its image and exposes its position (for example "Image 2 of 4") and its current state to assistive technology. The slider supports swipe and the arrow keys, honors the page direction (swiping and keys mirror in RTL), and has no autoplay. There is no thumbnail strip and no numeric counter. The bullets use storefront tokens and remain visible on light and dark photos.

#### Scenario: Several images

- **GIVEN** a perfume has four images
- **WHEN** its dialog opens
- **THEN** the primary image shows with four bullets at the bottom center, the first marked current, and activating the third bullet shows the third image and marks it current

#### Scenario: One image

- **WHEN** a perfume has a single image
- **THEN** no bullets or slider controls are shown

### Requirement: Bottle size selection

Every currently enabled bottle size is shown, ascending by ml: chips on desktop and rows on mobile, as drawn. The smallest enabled size is selected on open; the selection is local component state and is not placed in the URL. The control carries the label "Bottle size, in Toman" (localized) on both layouts so the currency is explicit once, and each option shows its integer-Toman price in the active locale's digits. If an admin disables a size after the page loaded, the detail query (refetched on open, on window focus and after 30 seconds) drops its option and the selection falls back to the smallest remaining size. Add to cart does not fetch first: the server re-validates at checkout (`cart`).

#### Scenario: Default size

- **WHEN** the dialog opens for a perfume with enabled sizes 10, 30 and 50 ml
- **THEN** the 10 ml option is selected and the options are listed 10, 30, 50

#### Scenario: Size disabled meanwhile

- **GIVEN** the 30 ml size is selected and an admin disables it
- **WHEN** the detail query refetches
- **THEN** the 30 ml option disappears and the 10 ml option is selected

### Requirement: Unavailable perfume detail

For a published unavailable perfume the photo stays normal and a red "Unavailable" label appears under the name, as on the cards. Size options are shown dimmed and cannot be selected, and the Add to cart control is replaced by a disabled "Unavailable" button. The favorite heart and the Reviews card work as normal.

#### Scenario: Unavailable perfume opened

- **WHEN** a shopper opens an unavailable perfume
- **THEN** Add to cart is disabled and labelled "Unavailable", sizes are not selectable, and reviews and the heart still work

### Requirement: Perfume detail API

`GET /api/v1/catalog/perfumes/{slug}` is a public, locale-neutral read (both locales in one payload, like the cards). It accepts the current slug or a historical slug of a published perfume and always answers 200 with the canonical `slug`, so the client can correct the address (see the product dialog requirement); the dedicated page's server route issues the permanent 301 required by `catalog-browsing` itself. A draft, archived or unknown slug MUST answer an identical 404 `not_found` that does not reveal the perfume exists. The payload contains: `id`, `slug`, `name`, `description` and `brand` (each in both locales); `gender` and `temperature`; `notes` and `occasions` (each with `id` and both-locale `name`, in the orders defined above); `detailRows` (both-locale label and value, configured order); `images` (primary first, each with `url`, both-locale `alt`, `width`, `height`); `sizes` (enabled sizes as `{ ml, priceToman }`, ascending); `unavailable`; and `rating` as `{ average, count }` (full-precision verified average and count, `average` null when there is no verified review) as a summary only. The review list is a separate endpoint (see reviews). The path is on the public API allowlist (`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`), contains no user data, and is validated with Zod at the boundary. The dedicated page prefetches it on the server under the same Vue Query key (`['perfume', slug]`) that the dialog fetches on the client, and refetches on mount.

#### Scenario: Historical slug

- **GIVEN** a published perfume's slug changed from `oud-royal` to `royal-oud`
- **WHEN** a client requests `/api/v1/catalog/perfumes/oud-royal`
- **THEN** the response is 200 with `slug` `royal-oud`

#### Scenario: Archived perfume

- **WHEN** a client requests the slug of an archived perfume
- **THEN** the response is 404 `not_found`, identical to an unknown slug

### Requirement: Detail states

While the detail loads, the dialog shows a skeleton (photo block and text lines in the `soft` token); a failed load shows a short message with Retry inside the dialog. A missing perfume is never an inline state: it triggers the full-page 404 (product dialog requirement). While an image loads its area keeps the `soft` background. "More like this" and a share/copy-link control are not part of this effort.

#### Scenario: Detail request fails

- **WHEN** the dialog's detail request fails
- **THEN** the dialog shows a short error with a Retry action and no half-filled content

### Requirement: Dedicated perfume page

The dedicated page (`/perfume/{slug}`, `/en/perfume/{slug}`) is not drawn in Figma; it follows the owner-confirmed prototype "Showcase" (`prototype/product-page`, variant A, 2026-10-31) built from the storefront tokens, under the normal header, in a column up to 1200 px wide. The mobile page stacks the same blocks in one column. The dialog is unchanged and keeps its own view.

- **Breadcrumb.** "Shop" (a link, with the Back behavior of the product dialog requirement), the brand name (text) and the perfume name (current page), separated by chevrons that mirror in RTL. It sits directly above the photos with a small gap.
- **Photos.** On the left (inline-start) one large framed carousel, `object-cover`, square, that fills its frame, with swipe and arrow keys (mirrored in RTL) and no autoplay and no bullets, and under it a row of small thumbnails (about 64 to 72 px) that is a carousel of its own with free drag. A thumbnail opens its photo, the current thumbnail is marked (`aria-current`), and moving the large carousel scrolls the current thumbnail into view. With one photo there are no thumbnails. The favorite heart sits over the large photo at its inline-end top corner. On desktop the photo column stays in view while the buy column scrolls.
- **Buy column,** in this order: brand, name (the page's only `h1`), the rating (five stars, the one-decimal average and "(N verified)" linking to the reviews, or "No ratings yet"), the description, "Bottle size, in Toman" with one pill per enabled size (the smallest selected on open), the price block (directly below the size pills, so a size change shows where the shopper is looking; owner request 2026-11-09): a small "unit price × quantity" line (the selected size's price the shopper pays, always shown, also at × 1, so a quantity change never moves the stepper) above the headline total (unit price × quantity) and, when a Promotion applies, a column beside the total with the "-N%" tag (rotated 12 degrees) above the struck list total (list price × quantity) (owner request 2026-11-10), the quantity stepper and Add to cart in one row, then the perfume's categories (gender, temperature, occasions, notes) in a wrapping row of icon and text items; an empty group is omitted. An unavailable perfume shows no price, disabled sizes and the disabled "Unavailable" button instead of the stepper and Add to cart.
- **Size pills.** A pill shows the volume only; the price of the selected size is the headline price, and each radio's accessible name carries both volume and price. (This replaces "each option shows its integer-Toman price" for the dedicated page only.)
- **Quantity.** A stepper from 1 to 5 (decrease disabled at 1, increase disabled at 5). Add to cart adds that many bottles of the selected size in one press, one by one through the cart rules: it stops at the first rejected bottle (line at 5, full cart) and shows that rejection's toast, and each accepted bottle plays its own add-to-cart motion from the large photo. Afterwards the stepper returns to 1. The cart still has one line per perfume and size with a quantity of 1 to 5.
- **Favorite motion.** When a signed-in shopper turns the heart on, it pops (a short squash and overshoot) and a ring of eight small dots bursts from it; turning it off gives a short settle. A guest's tap opens the sign-in dialog and plays no motion. With `prefers-reduced-motion: reduce` there is no motion and the heart only changes fill and color.
- **Details table.** When the perfume has detail rows they render as a zebra-striped label and value table in its own panel with a "Details" heading, below the buy block and above the Reviews card; with no rows nothing renders.
- **Reviews.** The Reviews card (see "Reading reviews") follows in its own full-width panel.

#### Scenario: Add several bottles

- **GIVEN** the 10 ml size is selected and the stepper reads 4
- **WHEN** the shopper presses Add to cart
- **THEN** the cart holds a 10 ml line of quantity 4, four flights play, no toast shows and the stepper reads 1

#### Scenario: Promotion tag

- **GIVEN** a Promotion applies to the selected size
- **THEN** the price is followed, on the same row, by a column with the "-N%" tag rotated 12 degrees above the struck list price, and neither appears when no Promotion applies

#### Scenario: Price follows the quantity

- **GIVEN** a Promotion of 20% applies, the 10 ml list price is 180,000 and its price is 144,000
- **WHEN** the shopper raises the stepper to 3
- **THEN** the small line reads "144,000 Toman × 3", the headline total reads 432,000 Toman and the struck list total reads 540,000 Toman

#### Scenario: Photos and thumbnails

- **GIVEN** a perfume has three photos
- **WHEN** the shopper activates the third thumbnail
- **THEN** the large carousel shows the third photo, the third thumbnail is current and the others are not

### Requirement: Reading reviews

The Reviews card in the product dialog and on the dedicated page follows Figma (`Reviews 76:428`). Its header shows "Reviews" and the average ranking as five stars filled in proportion to the average, the one-decimal number in the active locale's digits, and "N verified"; the average and count come from the perfume detail's `rating` summary, never from the loaded page. Each row shows the author's initial, the ranking as five stars, a Buyer pill when earned, and the text with its line breaks preserved and wrapped in full (no truncation). Nothing else about the author is shown: no name, date or phone; the initial comes from the author's profile name, or a neutral avatar when the author has none. The first 10 reviews load, newest-verified first (`verified_at` descending, then `created_at` descending, then id), and a "Show more reviews" button loads the next cursor page (no infinite scroll); pages append without duplicates. When the perfume has no verified review the card shows five empty stars with the localized "No ratings yet" in place of the number, plus the Figma empty state (`171:11035`: art and "No reviews yet"), and no numeric average. Reviews of an unavailable perfume remain visible.

`GET /api/v1/catalog/perfumes/{slug}/reviews?cursor=` is a public, locale-neutral read returning `{ items, nextCursor }` with at most 10 items, each `{ id, ranking, body, buyer, authorInitial }`. `buyer` is computed on the server from trusted order and payment records (at least one order containing the perfume with verified successful payment that has not been fully refunded) and never from client input. Only `verified` reviews are returned. The path is on the public API allowlist (`s-maxage=60, stale-while-revalidate=300`) and carries no user data; a malformed cursor answers `400 invalid_cursor`.

#### Scenario: Open a perfume with 12 verified reviews

- **WHEN** a shopper opens the perfume
- **THEN** 10 reviews list newest-verified first, "Show more reviews" is offered, and activating it appends the remaining 2 without duplicates while the average still reflects all 12

#### Scenario: No verified reviews

- **WHEN** a perfume has no verified review
- **THEN** five empty stars, "No ratings yet" and the empty-state art show, with no numeric average

#### Scenario: Author without a name

- **WHEN** a verified review's author has no profile name
- **THEN** the row shows a neutral avatar and never the phone number

### Requirement: Viewer states under the review list

Below the list the card shows, by viewer: a guest sees the full-width "Sign in to write a review" bar; a signed-in shopper with no active review sees the "Write a review" pill; a signed-in shopper with a `pending` review sees "Waiting for verification. It stays hidden until an admin verifies it." in place of the control; a signed-in shopper with a `verified` review sees no control and a muted "You have reviewed this perfume."; a shopper whose earlier review was `rejected` or `hidden` is treated as having no active review and sees the pill. Rejection is not announced to the shopper in v1 (no notification is specified). A signed-in shopper's state comes from one private call, `GET /api/v1/me/reviews/{perfumeId}` (`none`, `pending` or `verified`; `Cache-Control: private, no-store`), made after the session read; guests make no call and cached HTML carries no personal state.

#### Scenario: Pending review

- **GIVEN** a shopper has a pending review for the perfume
- **WHEN** they open it
- **THEN** the Waiting line shows and no second submission is offered

#### Scenario: Earlier review rejected

- **GIVEN** a shopper's only review of the perfume was rejected
- **WHEN** they open it
- **THEN** "Write a review" is offered

### Requirement: Review form and submission

Choosing "Write a review" opens a separate dialog over the product dialog (480 px, centered) on desktop and a bottom drawer on mobile, titled "Write a review" with a close button. The ranking is five stars with none chosen initially (Figma's four pre-chosen stars are a sample; the reviews spec requires an explicit ranking), exposed as a radio group with arrow-key navigation and labels such as "3 of 5 stars". The text area shows a live "n / 1000" counter and accepts at most 1,000 characters. Submitting without a ranking or with blank text shows inline messages ("Choose a ranking", "Write a few words") and focuses the first invalid control. While sending, the submit button shows a spinner and is disabled. On success the form closes, the success toast "Review sent / An admin verifies it before it is shown." appears (the add-to-cart success-toast exemption does not apply), and the card switches to the Waiting line. `409` (an active review already exists) switches the card to its Waiting or reviewed state without an error; any other server error shows an error toast and keeps the form and its text. A draft is kept in memory per perfume until submitted. The server accepts at most 5 review submissions per user per hour (inferred default, `429` beyond it). The review is stored as `pending` and is never shown to others (`reviews` spec).

#### Scenario: Submit a valid review

- **WHEN** a signed-in shopper chooses 4 stars, writes text under 1,000 characters and submits
- **THEN** a pending review is stored, the success toast shows, and the card shows the Waiting line

#### Scenario: Missing ranking

- **WHEN** the shopper submits text without choosing a ranking
- **THEN** nothing is sent, "Choose a ranking" shows, and focus moves to the stars

#### Scenario: Text over the limit

- **WHEN** the shopper types a 1,001st character
- **THEN** it is not accepted and the counter reads 1000 / 1000

### Requirement: Guest review intent resumes after sign-in

A guest choosing "Sign in to write a review" opens the global sign-in dialog with a `review` intent carrying the perfume id and the current path (the existing 30-minute intent, `authentication` spec). After a successful sign-in, on the same perfume (the product dialog or page, which needs no navigation), the review composer opens empty and focused; nothing is stored until the shopper submits. If the account already has a pending or verified review, the composer does not open and the card shows that state. If the perfume is no longer public, the intent is discarded. Esc closes only the topmost layer and focus returns to the control that opened it.

#### Scenario: Guest signs in to review

- **GIVEN** a guest opened "Sign in to write a review" from the dialog
- **WHEN** they complete sign-in
- **THEN** the composer opens focused on the same perfume and no review exists until they submit

#### Scenario: Signed-in author already waiting

- **GIVEN** the signing-in account has a pending review of that perfume
- **WHEN** sign-in completes
- **THEN** the composer does not open and the Waiting line shows

### Requirement: Review test data

Seeds never create reviews (`AGENTS.md`). Tests insert verified, pending, rejected and hidden reviews, and the orders needed for the Buyer badge, through a review factory in `tests/fixtures`. Because moderation is outside this effort, manual testing sets a review's status to `verified` (with `verified_at`) directly in the database; no dev-only seed is added.

### Requirement: Cart store

The cart is a client-only Pinia store (client-owned state; never mirrored into Vue Query) persisted to one localStorage key, `perfume-shop:cart:v1`, as `{ v, savedAt, lines }`. Each line stores the perfume id, slug, localized name, image, bottle size in ml, last-observed unit price in integer Toman, and quantity. The cart rules in `.specs/cart/spec.md` apply unchanged: one line per perfume-size pair, quantity 1 to 5, independent of authentication, never stored server-side. Every save resets the seven-day expiry (`savedAt`); an expired cart loads as empty. Corrupt JSON is discarded silently, quantities outside 1 to 5 are clamped and invalid lines dropped on load. Other tabs stay in sync through the `storage` event. The cart is never rendered into server HTML: it hydrates after mount, and the header badge is absolutely positioned so it causes no layout shift. If storage is blocked or full, the cart keeps working in memory and an error toast says it could not be saved in this browser. A cart holds at most 20 lines (an inferred bound that also caps the availability check).

#### Scenario: Cart older than a week

- **WHEN** a visitor opens the site and the stored `savedAt` is more than seven days old
- **THEN** the cart loads empty

#### Scenario: Corrupt storage

- **WHEN** the stored value is not valid JSON
- **THEN** it is discarded silently and the cart is empty

#### Scenario: Another tab changes the cart

- **WHEN** a line is added in a second tab
- **THEN** the first tab's counter and dropdown update without a reload

### Requirement: Add to cart rules and errors

Adding validates in the store: a perfume that is unavailable shows the error toast "This perfume can't be bought right now" and changes nothing; a line already at quantity 5 shows "Maximum 5 per bottle size" and stays at 5; a cart already holding 20 lines shows "Your cart is full" and changes nothing; a failed save shows the storage error. A successful add shows no toast (owner decision; the visible feedback is the motion in this spec). A new line starts at quantity 1 with the unit price taken from the perfume detail data for the selected size; adding an existing perfume-size pair increments it by one up to 5. Persian copy for these messages is drafted by the implementer and flagged `unapproved`.

#### Scenario: Add beyond five

- **GIVEN** a line has quantity 5
- **WHEN** the shopper adds the same size again
- **THEN** the quantity stays 5 and the maximum-quantity toast shows

#### Scenario: Add succeeds silently

- **WHEN** the shopper adds an available perfume in an enabled size
- **THEN** the line exists with quantity 1 and no toast appears

### Requirement: Cart counter

The header cart badge and the dropdown subtitle show the total number of bottles: the sum of all line quantities, including lines that are no longer purchasable (they are still in the cart). The badge is hidden at 0, capped at "99+" (the maximum is 100), and uses the active locale's digits. A polite live region announces changes ("Cart: 3 bottles"). The dropdown subtitle reads "N bottle(s)" with correct pluralization in each locale.

#### Scenario: Counter at zero

- **WHEN** the cart is empty
- **THEN** no badge shows on the trigger

### Requirement: Header cart dropdown content

The desktop dropdown (`CartPopover`, Figma `40:25`) fills the shell's default slot with: a "Cart" title and the bottle-count subtitle; one row per line (64 x 80 photo, name, "N ml", the line's unit price with the currency, and a quantity control); and an "Estimated subtotal" row summing purchasable lines only (lines that are unavailable, archived or in a disabled size are excluded). The quantity control's minus becomes a trash at quantity 1 and removes the line; the plus is disabled at 5 with a short "Maximum 5" hint. Unavailable, archived and disabled-size lines stay visible, dimmed, with only a trash and a localized reason ("Unavailable", "No longer available", "Size unavailable"). The Figma Discount code, Delivery, Total and Checkout controls and the sign-in note are NOT part of this phase: they belong to the cart and checkout efforts, which add them through a `footer` slot on the dropdown content. With many lines the line list scrolls inside a maximum panel height. Loading, error (with Retry) and empty states follow the shell contract (`status`, empty art and copy). The dropdown closes on Esc, outside click and navigation as the shell defines.

#### Scenario: Line at quantity one

- **WHEN** a line has quantity 1
- **THEN** its control shows a trash instead of a minus and activating it removes the line

#### Scenario: Unavailable line

- **GIVEN** a cart line's perfume is now unavailable
- **WHEN** the dropdown opens
- **THEN** the line is dimmed with "Unavailable" and a trash only, and it is excluded from the estimated subtotal

### Requirement: Cart availability check

Opening the dropdown makes one request, `GET /api/v1/catalog/cart-check?lines=<perfumeId>:<ml>,...` (at most 20 lines, validated with Zod, a modest per-IP rate limit, `Cache-Control: no-store`; it carries public catalog data only). It returns per line a status (`ok`, `unavailable`, `archived`, `size_disabled`) and the current price in integer Toman. The result is cached for 30 seconds on the client. When the current price differs from the stored one the line shows the current price with a small "Price changed" note; the stored last-observed price is updated only when the shopper adds that line and at checkout acknowledgement (`cart` spec), never silently by the dropdown. If the request fails the lines show with their stored data and a quiet "Couldn't check availability" note.

#### Scenario: Price changed since the add

- **GIVEN** a line was added at 310,000 and the size now costs 330,000
- **WHEN** the dropdown opens
- **THEN** the line shows 330,000 with "Price changed" and the stored price is unchanged

#### Scenario: Check fails

- **WHEN** the availability request fails
- **THEN** the lines show their stored data with the "Couldn't check availability" note and no error page

### Requirement: Cart on phones until the cart page exists

On phones (below `lg`) the Cart tab opens a bottom drawer reusing the same dropdown content, so a shopper can see and edit the cart, and the tab receives the same bell and counter treatment as the desktop trigger. This is interim: when the cart page ships the Cart tab navigates to `/cart` and the drawer is removed. Desktop is unchanged.

#### Scenario: Phone Cart tab

- **WHEN** a shopper taps the Cart tab on a phone
- **THEN** the cart drawer opens with the same lines and controls, and no navigation to `/cart` occurs

### Requirement: Add-to-cart motion

Pressing Add to cart for an available perfume in an enabled size, when the cart accepts it, plays one motion and no toast (errors toast; see "Add to cart rules and errors"). Prototype: branch `prototype/add-to-cart-motion`, variant D (owner's mix of three variants). The motion has three parts, all on the transform and opacity properties only (no layout properties, so the header never shifts):

- **Flight (arc).** A 72 px thumbnail of the perfume's primary image lifts off the image area and flies to the cart control along a quadratic curve that bows upward, ease-in-out, for about 720 ms, shrinking to roughly a quarter of its size and fading out over the last tenth. The path is computed from the on-screen positions of the image and the cart control, so it mirrors automatically in RTL. The target is the header cart button on desktop and the Cart tab on phones. The thumbnail draws above the product dialog and page, which stay open.
- **Cart reaction.** On landing, the cart icon swings like a bell (a damped rotation of about 14 degrees pivoting at the top of the icon, about 680 ms) and a small burst of eight sparkles radiates from the control and fades (about 560 ms). There is no ripple ring, squash or floating "+1".
- **Counter.** The counter appears on the first bottle (it is hidden at zero) and increases by a vertical roll: the old number slides up and out while the new one rises in (about 260 ms); the first appearance scales the badge in. The counter changes at the moment of landing, not at the click, so the number always follows the flight that has arrived.

Each click starts its own flight (rapid clicks are allowed); the counter increases as each lands, and the cart contents are updated at the click. The cart dropdown (or phone drawer) does not open after an add; the motion is the confirmation. An add that is rejected (unavailable, maximum, full cart) plays no flight and shows its error toast only.

With `prefers-reduced-motion: reduce` there is no flight, bell or sparkles: the counter changes instantly with a brief colour ring, and the polite live region still announces the new count ("Cart: N bottles"). The flight element is decorative (`aria-hidden`), is removed when it ends, and never receives pointer events or focus.

#### Scenario: Add succeeds

- **WHEN** a shopper adds an available perfume in an enabled size
- **THEN** the image flies to the cart along an arc, the cart rings and sparkles on landing, the counter rolls up by one, no toast shows, and the cart does not open

#### Scenario: Rapid clicks

- **WHEN** a shopper clicks Add to cart three times quickly
- **THEN** three flights play and the counter reaches 3 as they land

#### Scenario: Maximum reached

- **GIVEN** a line already has quantity 5
- **WHEN** the shopper adds the same size again
- **THEN** no flight plays and the maximum-quantity toast shows

#### Scenario: Reduced motion

- **GIVEN** the visitor prefers reduced motion
- **WHEN** they add a perfume
- **THEN** nothing flies or rings, the counter updates instantly with a brief colour ring, and the live region announces the new count

#### Scenario: Right-to-left and phone

- **WHEN** the same add happens in `fa` on desktop, or on a phone
- **THEN** the arc ends at the cart control wherever it is (left edge in RTL, the Cart tab on phones)

### Requirement: Mobile filter drawer and sort sheet accessibility

The mobile filter drawer and the sort sheet are modal dialogs built on the project's Reka UI dialog behavior, restyled with storefront tokens. Each MUST trap focus while open, close on Esc and on the close control, lock page scroll, expose an accessible name ("Filters", "Sort"), return focus to the control that opened it, and mirror in RTL. The drawer's body scrolls inside a bounded height with its title and sticky footer fixed. The sort sheet is a single-choice list (`radiogroup`) whose selected option is announced and which closes when an option is chosen. The Filters button exposes the number of active groups to assistive technology.

#### Scenario: Drawer focus

- **WHEN** a shopper opens the filter drawer with the keyboard and presses Esc
- **THEN** the drawer closes and focus returns to the Filters button

### Requirement: Product grid loading, error and end states

On first load the results column shows 6 skeleton cards matching the card geometry in the `soft` token, and the grid is marked `aria-busy`. Further batches load when a sentinel after the last card nears the viewport (400 px margin) and a "Loading more perfumes" row (a polite `role="status"` spinner) shows while the request runs. A failed batch keeps the loaded cards, shows an error row ("Couldn't load more perfumes") with a Retry button, and never duplicates cards on retry. When no further batch exists the grid shows "You've seen every perfume." once and issues no further requests. A visible "Load more" button is always available while more results exist and nothing is loading, so the list is keyboard-operable when automatic loading is unavailable. A failed first load shows an error state with Retry in place of the grid. A polite live region announces "N more perfumes loaded" after each batch. All strings are localized; Persian copy is flagged `unapproved`.

#### Scenario: A batch fails then succeeds

- **GIVEN** three batches are loaded and the fourth request fails
- **WHEN** the shopper activates Retry
- **THEN** the fourth batch loads once, no card appears twice, and the live region announces the new count

#### Scenario: End of results

- **WHEN** the last batch has loaded
- **THEN** "You've seen every perfume." shows and no more requests are made

## Verification

Tests follow ADR-0017 and live under `tests/{unit,integration,e2e}/shop-page/` (feature folders mirror the source layout). Deterministic data comes from factories (perfumes, brands, notes, occasions, sizes, prices, reviews in every status, orders with and without verified payment, favorites, catalog events); no shared mutable fixtures.

- **Unit (Vitest):** shop URL parsing, normalization and invalid-value dropping; normalized cache key (order, duplicates, junk parameters, 10-value cap); cursors; price slider bounds and debounce; the shared category-name table; cart store (expiry, corruption, clamping, 20-line cap, add rules, tab sync); motion path math and reduced-motion branch; modal-route token logic (the portable `Nav` model from the prototype).
- **Component:** card (all states), filter chips and slider, active-chip row, review form and viewer states, image carousel bullets, size selector, cart dropdown (lines, unavailable, price changed, check failed), counter.
- **Integration (real PostgreSQL):** list, filter-options, detail, reviews, my-review and cart-check endpoints: validation, lenient parsing, cursor stability across batches, completeness, the seven sorts with fixtures (including zero-score fallback and disabled-account favorites), identical 404s for draft/archived/unknown, historical slug answers, the review rate limit and one-active-review rule, `no-store` versus public cache headers.
- **E2E (Playwright) with axe:** shop URL round trip and Back behavior; each filter group, price slider, Clear all; infinite scroll with a failed batch and Retry; dialog open, close, refresh, Back/Forward, shared link, modified click and phone navigation; perfume page and dialog content; guest review intent and composer; add to cart with the flight, silent success, maximum toast, and reduced motion; cart dropdown and phone drawer. Viewports 1440 and 390; `fa` (RTL) and `en` (LTR); light and dark for the shop, dialog and cart dropdown (other screens in one mode). A tagged `@cross-browser` subset (dialog open and close, focus return, Back/Forward) also runs in Firefox and WebKit, which requires adding those Playwright projects and installing the browsers in CI.
- **Acceptance walkthrough:** from a fresh database with the admin-catalog data, a shopper filters, opens a perfume in the dialog, adds two sizes to the cart, signs in, writes a review (pending), and the cart survives a refresh and a sign-out.
- **Core Web Vitals:** LCP, CLS and INP are acceptance criteria for `/shop` and the perfume page (`seo-and-performance`); not claimed verified until Lighthouse or an equivalent is actually run.
- **Not claimed verified until actually run:** Safari and Firefox behavior, the Buyer badge against real orders (no checkout yet), and RTL pixel details beyond the checked screenshots.
