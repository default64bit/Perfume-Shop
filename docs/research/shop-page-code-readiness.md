# Code readiness for the shop page: sorts, card fields, filter data, reusable pieces

Research for GitHub issue #107 (child of map #105). Facts from the source; no decisions. Effort sizes (S/M/L) are my estimates and are marked as such.

**Question.** What can the current code and schema already back for the `/shop` page, and what is missing? Sorts, card fields, filter data, reusable code, test setup.

**Which code was read.** The branch `research/shop-code-readiness` is cut from `origin/develop` (`7bfd613`). `origin/master` (`1e1d743`) is 45 commits behind `develop` and does not contain `useFavorites`, `LandingSearch`, `PopularCard`, `perfume-cards.ts`, `perfume-search.repository.ts`, `search.repository.ts` or the catalog schema work, so every path below is the `develop` tree. Paths are relative to the repo root.

**Not verified.**
- Figma was not consulted (the Figma MCP server needs authorization in this session). The card fields in section 2 (brand, notes line, "From X Toman", unavailable label, heart) are taken from the ticket text. `.specs/design-system/component-inventory.md:73-74,86` lists the Figma ids `Product card 39:258`, `Filter chip 61:85`, `Shop filters 152:7931`, `Availability switch 150:372` as "discovered", with no field list.
- Nothing was run (no tests, no queries, no `EXPLAIN`). Index and query-cost remarks are read from the schema/migrations plus general PostgreSQL behaviour, not measured.
- Whether Nitro's `swr` route rule keys its cache on the query string (relevant to `/shop?...`) was not checked.

---

## Summary table

| # | Need | Status | Where (evidence) | Gap |
|---|---|---|---|---|
| 1a | Sort: newest | Partial | `server/repositories/catalog-menu.repository.ts:142-150`; index `perfumes_listing_idx` `server/database/schema/catalog.ts:163` | Query takes `limit` + `excludeIds`, no cursor, no filters |
| 1b | Sort: oldest | Missing | no code; same index covers the column | New query/direction |
| 1c | Sort: cheapest / expensive | Missing | prices in `perfume_size_prices` `catalog.ts:215-232`; only a lowest-price lookup by id list `catalog-menu.repository.ts:127-139` | Per-perfume min and max over enabled sizes as an ORDER BY key, plus cursor |
| 1d | Sort: popular | Stub | `server/services/popular-ranking.ts:14` returns `[]`; wired at `server/api/v1/catalog/popular.get.ts:9`, `menu.get.ts:15`, `public/landing.get.ts:11,13`; `catalog_events` `engagement.ts:83-111` has no writer | Event recording (out of scope per map), scoring query, and an ordering that also lists zero-score perfumes |
| 1e | Sort: bestseller | Missing (tables exist, no data path) | `orders` `server/database/schema/orders.ts:57`, `order_items` `:134`; no order code in `server/services` or `server/repositories` | Aggregate query; returns all-zero until checkout exists |
| 1f | Sort: suggested | Partial | `favorites` `engagement.ts:21-37`; write path `server/api/v1/me/favorites/[perfumeId].put.ts`; no count query | Aggregate query joined to `users.status` |
| 1g | Cursor pagination | Missing | no `cursor` in `server/`, `shared/` or `app/` (grep); only admin offset paging `shared/schemas/admin-list.ts:5-18` | Cursor encode/decode per sort |
| 1h | Public list endpoint | Missing | `server/api/v1/catalog/` has `menu`, `popular`, `search-suggestions` only | New route, schema, handler, cache-rule decision |
| 2a | Card: image, name, slug, "From" price, unavailable | Exists | `shared/schemas/perfume-card.ts:6-22`; `server/services/perfume-cards.ts:15-45` | none |
| 2b | Card: brand | Partial | `brandNamesByPerfumeId` `server/repositories/search.repository.ts:118-125`; used only for suggestions (`search-suggestions.service.ts`) | Not on `perfumeCardSchema` |
| 2c | Card: notes line | Missing | no per-perfume notes query; `perfume_scent_notes` has no position column `catalog.ts:263-277` | Query, order rule, schema field |
| 2d | Card: heart (state) | Exists, one limit | `app/composables/useFavorites.ts:20-71`, `app/components/shop/PopularCard.vue:47-56` | `useFavorites` reads at most 24 ids (`useFavorites.ts:27`) |
| 2e | Card: price when `size` selected | Missing | `lowestEnabledPrices` has no size parameter `catalog-menu.repository.ts:127-139` | Spec for card price under a size filter is silent |
| 3a | Filter data: brands | Partial | `brandsWithPublishedPerfumes` `catalog-menu.repository.ts:30-48`; menu caps at 8 `shared/schemas/catalog-menu.ts:19` | No public endpoint for the full list |
| 3b | Filter data: notes | Partial | `notesWithPublishedPerfumes` `catalog-menu.repository.ts:50-69`; menu caps at 10 | Same |
| 3c | Filter data: occasions | Missing | `occasions` table `catalog.ts:105-119`; no public read, no published-perfume query | Query + endpoint |
| 3d | Filter data: gender, temperature | Exists (static) | `shared/constants/database-enums.ts:17-18` | Labels only |
| 3e | Filter data: price bounds | Missing | none | min/max over published perfumes' enabled-size prices |
| 3f | Filter data: enabled sizes (`size` param) | Missing publicly | admin only: `server/api/v1/admin/bottle-sizes/` | Public read of enabled sizes |
| 3g | `search_text` normalization and matching | Exists | `shared/utils/search-normalize.ts:22-33`; `server/repositories/perfume-search.repository.ts:11-37`; `search.repository.ts:56` | Category-name matching is private to suggestions |
| 4 | Reusable front-end pieces | See section 4 | | No cart store, no `/shop`, `/perfume`, `/cart` page |
| 5 | Test setup | Exists | See section 5 | No shop fixtures or ranking fixtures |

---

## 1. Sorts

Spec: `.specs/catalog-browsing/spec.md:177-179` (sort list and default), `:181-203` (Popular), `:241-243` (Best seller), `:245-247` (Suggested). Valid `sort` values are in the URL table at `:102`.

### What exists for every sort

- `perfumes` columns for status, `published_at`, `slug`, `availability`, `gender`, `temperature`, `search_text` (`server/database/schema/catalog.ts:142-180`).
- Indexes on `perfumes`: `perfumes_listing_idx (status, published_at DESC, slug)` `:163`, `perfumes_brand_idx` `:166`, `perfumes_gender_idx` `:167`, `perfumes_temperature_idx` `:168`, trigram GIN on `search_text` `:169`. They are in the migration `server/database/migrations/0001_initial-schema.sql:868-872`.
- Join-table indexes: `perfume_scent_notes_note_idx` `catalog.ts:275`, `perfume_occasions_occasion_idx` `:291` (migration `0001_initial-schema.sql:863-864`).
- No cursor code anywhere. Admin lists use page numbers (`shared/schemas/admin-list.ts:5-18`, `server/repositories/admin-products.repository.ts:27-60`). The spec requires cursor paging for the public catalog (`catalog-browsing/spec.md:142`).
- `perfumeCards` (`server/services/perfume-cards.ts:15-45`) silently drops a perfume that lacks a slug, primary image or enabled-size price (`:27`). The image and price rules are service-enforced, not database-enforced (`catalog.ts:137-139` comment, CHECK `perfumes_published_complete` `:177`), so a page of 24 ids can hydrate to fewer than 24 cards. A cursor design has to account for that.

### Per sort

| Sort | Ranking/query today | Tables and indexes | What would be added (size is my estimate) |
|---|---|---|---|
| Newest | `newestPublishedPerfumeIds(db, limit, excludeIds)` orders `published_at DESC, slug ASC` (`catalog-menu.repository.ts:142-150`). Used by the landing hero fill (`server/services/landing-hero.service.ts:25-35`). | `perfumes_listing_idx` matches the ORDER BY exactly (`catalog.ts:163`) | Keyset predicate on `(published_at, slug)`, plus filter predicates. S. |
| Oldest | none | same column; index order is `published_at DESC, slug ASC`, so `published_at ASC, slug ASC` is not an exact index match (PostgreSQL reasoning, not measured) | Direction flip with the same keyset. S. |
| Cheapest / Expensive | none. `lowestEnabledPrices` returns `min(price_toman)` over enabled sizes for a given id list only (`catalog-menu.repository.ts:127-139`); no max exists anywhere. | `perfume_size_prices` PK `(perfume_id, bottle_size_id)` and `perfume_size_prices_size_idx (bottle_size_id)` (`catalog.ts:226-232`); no index on `price_toman`; no stored per-perfume min/max column | Query that groups prices over enabled sizes (`bottle_sizes.enabled`) per perfume and orders by min or max, with a `(price, slug)` keyset. Spec: cheapest = lowest enabled-size price, expensive = highest (`spec.md:179`). With a `size` selected the decision log uses that size's price for the range filter (`decision-log.md:45`); the sort rule under `size` is not stated. M. |
| Popular | `PopularRanking.top(limit, filter?)` is an interface returning ids (`server/services/popular-ranking.ts:9-11`); the only implementation is `emptyPopularRanking` (`:14`), wired in `popular.get.ts:9`, `menu.get.ts:15`, `landing.get.ts:11,13`. | `catalog_events` with partial unique indexes for daily dedupe and `(perfume_id, occurred_at)`, `(occurred_at)` indexes (`engagement.ts:83-111`). Nothing inserts into it: grep for `catalogEvents`/`catalog_events` outside schema and migrations finds nothing. | Two separate pieces. (a) Event recording is out of scope per map #105. (b) Even with events, `top(limit)` cannot back the sort: the spec says `sort=popular` lists every published perfume matching the filters, positive scores first, then zero-score by `published_at DESC, slug` (`spec.md:203`), and says `top` excludes zero-score perfumes (`:195-197`). A paged sort needs a scoring query that returns all matching perfumes, or `top` combined with a newest fallback. With no events, every perfume has score 0, so the spec's rule collapses to Newest order. M for the query, L with event capture. |
| Best seller | none | `orders.paid_at` ("drives Best seller" comment `orders.ts:96-97`), `orders_paid_at_idx` `:108`, `order_items.quantity` (1-5, `:152`, CHECK `:165`), `order_items_perfume_idx` `:162`, `orders.state` enum includes `refunded` (`database-enums.ts:27-36`) | `SUM(order_items.quantity)` over orders with `paid_at IS NOT NULL` and `state <> 'refunded'`, tie-break `MAX(paid_at)`, then `published_at`, then slug (`spec.md:243`). No code creates orders, so the sums are 0 until checkout ships. Spec says "excluding orders that have been fully refunded" only; whether a paid-then-cancelled order (state `cancelled` with `paid_at` set, allowed by the checks at `orders.ts:123-131`, which constrain only the other states) counts is not stated. S-M. |
| Suggested | none | `favorites (user_id, perfume_id)` PK, `favorites_perfume_idx (perfume_id, created_at DESC)` (`engagement.ts:32-36`); `users.status` is `active`/`disabled` (`database-enums.ts:11`) | `COUNT(*)` of favorites joined to active users, only published perfumes, tie-break `MAX(favorites.created_at)`, then `published_at`, then slug (`spec.md:247`). Write path already exists (`favorites.service.ts`, `favorites.repository.ts`). S-M. |

### Wiring facts that affect all sorts

- `/shop/**` and `/perfume/**` already have SEO route rules (`shared/utils/route-rules.ts:26-27`), but no page exists (`app/pages/` holds only `index.vue`, `sign-in.vue`, `admin.vue`, `admin/**`; `/cart` is a private page rule at `route-rules.ts:32` with no page either).
- A new `/api/v1/catalog/...` list endpoint is private/no-store unless added to `PUBLIC_API_ALLOWLIST` (`route-rules.ts:42-47`; default at `:113-117`, rule expansion `:98-104`). The three existing catalog reads are on that allowlist.
- Popular filter semantics already exist and can be reused: women/men include `both`, temperature exact (`shared/schemas/popular.ts:35-39`). The `unisex` URL token must map to `both` only (`spec.md:106`); no code does this mapping yet.

---

## 2. Card fields

Current card contract, `shared/schemas/perfume-card.ts:6-22`: `id`, `slug`, `name {fa,en}`, `image {url, alt {fa,en}, width, height}`, `fromPriceToman` (integer, lowest enabled-size price), `unavailable`. Built by `perfumeCards` (`server/services/perfume-cards.ts:15-45`) from three queries in `catalog-menu.repository.ts`: `publishedPerfumesByIds` `:80-92`, `cardImages` `:101-124`, `lowestEnabledPrices` `:127-139`. Output order follows the input `ids` (`perfume-cards.ts:23-26`).

| Figma field (per ticket) | In `PerfumeCard` | Source today | To add |
|---|---|---|---|
| Image | yes | `cardImages` | none |
| Name | yes (`name`) | `perfumes.name_fa/name_en` | none |
| "From X Toman" | yes (`fromPriceToman`) | `lowestEnabledPrices` | If the `size` filter should change the card price, the query needs a size argument (`spec.md:165` only defines the no-size case). |
| Unavailable label | yes (`unavailable`) | `perfumes.availability` | none |
| Brand | no | `brands` via `perfumes.brand_id`; `brandNamesByPerfumeId` (`search.repository.ts:118-125`) returns `{nameFa, nameEn}`; `faName` fallback to English `catalog-notes.ts:10` | Add `brand` to the card (the suggestions schema already extends the card with `brand`: `shared/schemas/search-suggestions.ts`, `suggestionPerfumeSchema`). A published perfume always has a brand (`perfumes_published_complete`, `catalog.ts:177-186`). |
| Notes line ("Bergamot, lemon") | no | `perfume_scent_notes (perfume_id, scent_note_id)` + `scent_notes.name_fa/name_en` | Per-perfume notes query for the page's ids (one `IN (...)` join, like `cardImages`). The join table has no position or weight column (`catalog.ts:263-277`), so there is no stored order for which notes come first or how many to show; that rule is not in `catalog-browsing/spec.md` or `products/spec.md` (checked by keyword). Unlike brands, notes always have both a Persian and an English name (`scent_notes_names_not_blank`). |
| Heart | no (by design) | Separate private lookup `GET /api/v1/me/favorites?ids=` (`server/services/favorites.handlers.ts:33-38`), result `{ favoriteIds }` (`shared/schemas/favorites.ts`) | Nothing server-side. See the 24-id limit below. |

Query shape implied by what exists (not a decision): one ranked/filtered id query (keyset) returning up to 24 ids, then the existing hydration (`perfumeCards`) extended with brand and notes, then favorites resolved on the client for the loaded ids.

**24-id limit on the heart lookup.** `FAVORITE_LOOKUP_MAX = 24` (`shared/schemas/favorites.ts:4`, schema `:8-14`, and the server rejects more). `useFavorites` takes the visible ids, sorts them by id, and keeps the first 24 (`app/composables/useFavorites.ts:27`). On the landing page the list is at most 7. In an infinite-scroll grid the loaded list grows past 24, and with this code the hearts of later cards would never be looked up (the slice is by sorted id, not by position). The lookup is keyed by the id set (`:28`), so it would also refetch the whole set as pages load.

---

## 3. Filter data

Filter groups and URL names: `.specs/catalog-browsing/spec.md:71-83` and the table at `:91-102` (`q`, `brand`, `note`, `occasion`, `gender`, `temperature`, `priceMin`, `priceMax`, `size`, `sort`; brand/note/occasion are entity ids).

| Filter | Source in code | Status | Missing |
|---|---|---|---|
| Brand list | `brandsWithPublishedPerfumes` returns every brand with a published perfume plus `publishedCount` and image (`catalog-menu.repository.ts:30-48`). The menu orders by count then localized name and caps at 8 (`server/services/catalog-notes.ts:27-36`, `catalog-menu.ts:19`). | Query exists, endpoint caps | A public read without the cap. The menu response is not usable as a full filter list. |
| Note list | `notesWithPublishedPerfumes` (`catalog-menu.repository.ts:50-69`), menu cap 10 | Same | Same |
| Occasion list | `occasions` table (`catalog.ts:105-119`); join `perfume_occasions` (`:279-293`). Occasions are only used inside `rebuildPerfumeSearchText` and the search `EXISTS` subquery. | Missing | Published-perfume-scoped query, endpoint |
| Gender | enum `women/men/both` (`database-enums.ts:17`) | Static | UI labels; `unisex` token maps to `both` only |
| Temperature | enum `cold/warm` (`database-enums.ts:18`) | Static | UI labels |
| Price bounds | none | Missing | min and max across published perfumes of the lowest enabled-size price (and per size when `size` is set). Requires the same price aggregate as the price sorts. Spec price range is inclusive integer Toman, based on lowest enabled-size price, or the selected size's price (`spec.md:83`, `decision-log.md:45`). |
| Size | `bottle_sizes.enabled` (`catalog.ts:124-139`) | Admin-only read (`server/api/v1/admin/bottle-sizes/`) | Public list of enabled sizes if the UI offers a size selector; `size` must be an enabled size or is ignored (`spec.md:109`). |
| Availability | `perfumes.availability` (`catalog.ts:155`) | Column exists | The map adds an `available` parameter, but `catalog-browsing/spec.md:110` says "There is no in-stock/out-of-stock parameter" and `:161` bans an inventory-based filter. The map says the spec is to be amended; the spec text currently conflicts. |
| Category | no own parameter; women/men/cold/warm are `gender`/`temperature` values and Popular is `sort=popular` (`spec.md:107`) | n/a | none |

Filter semantics that need code: groups AND, values within a group OR (`spec.md:83`); invalid values ignored individually without an error (`:109`). `app/` has no URL-query parsing for these. Server query validation helpers exist: `server/utils/parse-query.ts` throws a 400 on bad input (`:5-16`), which is the opposite of the ignore-silently rule, so the shop endpoint would need its own lenient parse (`popular.handler.ts` and `favorites.handlers.ts` use strict `safeParse` and throw as well).

### `search_text`

- Normalizer: `shared/utils/search-normalize.ts:22-33`. NFKD, strips Latin marks, unifies Yeh/Kaf, strips Arabic marks/tatweel/ZWNJ, maps Persian/Arabic digits to ASCII, lowercases, collapses whitespace. The file header says it is the single definition for queries and stored text (`:1-9`).
- Perfume text: `rebuildPerfumeSearchText` joins perfume fa/en names, brand en/fa, all note fa/en names and all occasion fa/en names, normalizes, and updates `perfumes.search_text` (`perfume-search.repository.ts:11-37`). Callers: `admin-products.service.ts:295`, `admin-brands.service.ts:85` (brand rename), `admin-taxonomy.service.ts:106` (note/occasion rename). Brand and taxonomy `search_text` is `normalize(nameEn + " " + nameFa)` (`admin-brands.service.ts:25`, `admin-taxonomy.service.ts:29`).
- So `perfumes.search_text` already contains brand, note and occasion names; the three `EXISTS` subqueries in `matchingPerfumes` (`search.repository.ts:39-55`) are an additional path, not the only one.
- Matching: `LIKE '%q%'` with `%`, `_`, `\` escaped (`search.repository.ts:6`, `:56`; pattern builder exported and reused by admin lists, e.g. `admin-products.service.ts:11,37`). Trigram GIN indexes exist on perfumes, brands, notes, occasions (`catalog.ts:169`, and the `*_search_trgm_idx` indexes on the three taxonomy tables).
- Category names (women/men/cold/warm, Persian and English) are matched by a private `CATEGORY_NAMES` table inside `server/services/search-suggestions.service.ts:10-27`, not in `search.repository.ts`. The spec lists "brand list, popular perfumes" as category names too (`spec.md:23`); only the four gender/temperature names are implemented. The shop `q` filter would have to reuse or extract this.
- Suggestions use a bounded newest-first window of 40 candidates (`search-suggestions.service.ts:29`, `search.repository.ts:65`); a full results page cannot reuse `matchingPerfumes` as is because of that limit and the lack of cursor/other filters.
- Minimum query length of 2 and max 100 apply to suggestions (`shared/schemas/search-suggestions.ts`, `SUGGESTION_LIMITS`). The `/shop?q=` length rule is not defined in the spec.

---

## 4. Reusable code

| Piece | Status | Where | Notes for the shop page |
|---|---|---|---|
| `useFavorites` | Exists | `app/composables/useFavorites.ts:20-71` | Optimistic toggle with rollback (`:54-68`); guest click opens the sign-in dialog with a `favorite` intent (`:55-58`); the lookup is enabled only for signed-in users (`:34`). 24-id cap, see section 2. Error toast key is `landing.popular.favoriteFailed` (`:48`), a landing-scoped message key. |
| Favorite intent | Exists | `app/utils/favorite-intent.ts:18-24`; registered `app/plugins/sign-in-intents.client.ts:10-16`; intent kinds `favorite`, `review`, `checkout` `shared/utils/sign-in-intent.ts:1` | `review` handler only navigates to `returnPath` (`sign-in-intents.client.ts:22-24`); the comment says the review feature focuses the form. Intent TTL 30 minutes (`sign-in-intent.ts:13`). |
| Favorites endpoints | Exists | `server/api/v1/me/favorites/index.get.ts`, `[perfumeId].put.ts`, `[perfumeId].delete.ts`; `server/services/favorites.handlers.ts` | 401 for guests, `private, no-store` (`:22-25`). |
| `PopularCard` | Exists | `app/components/shop/PopularCard.vue:9-57` | Image, name, price or unavailable label, heart at `end-5 top-5`. No brand, no notes line, no add-to-cart. `large` prop is landing-bento specific. Link uses `routes.perfume(slug)` (`:27`), a plain `NuxtLink`; there is no dialog-on-click mechanism. Dimming via `opacity-50` on the picture (`:37`). |
| `LandingSearch` | Exists | `app/components/shop/LandingSearch.vue` | ARIA combobox with debounced `useQuery` (`:31-50`), keyboard handling (`:127-165`), real GET form to `/shop` (`:170-176`). Hard-coded id `landing-search` (`:20`) and `landing.search.*` keys. Does not read the current `q` from the route; text starts empty (`:27`). A `/shop` search box would reuse its logic, not the component as is. |
| `CartPopover` | Exists (shell only) | `app/components/shop/CartPopover.vue:18-66` | Props `count` and `status`, default slot for filled content (`:2-11`). Rendered without props at `app/components/shop/SiteHeader.vue:79`, so the badge never shows. Has a badge span (`:38-44`) but no ring/counter animation and no fly-to-cart target. Escape/aria covered by `tests/components/cart-popover.test.ts`. |
| `useCartPopover` | Exists | `app/composables/useCartPopover.ts:4-16` | Open state via the `header-overlay` store; the comment says "the later cart effort drives it from add-to-cart" (`:3`). |
| Header cart button | Exists | trigger inside `CartPopover.vue:36-45` (`IconButton` + `IconShoppingBag`); mobile tab bar links to `routes.cart()` `app/components/shop/MobileTabBar.vue:33` | Desktop dropdown only; mobile goes to the (missing) cart page. |
| `useShopRoutes` / `catalogLinks` | Exists, incomplete | `app/composables/useShopRoutes.ts:10-37`; `shared/utils/catalog-routes.ts:8-23` | Builders exist for `brand`, `note`, `search`, `popular`, `perfume`, `shopGender`. None for `occasion`, `temperature`, price range, `size`, `sort` (other than popular), `available`, or a combined state. The spec requires one shared typed helper for catalog URLs (`catalog-browsing/spec.md:89`). |
| Vue Query setup | Exists | `app/plugins/vue-query.ts:17-24` | One client per SSR request; defaults `retry: shouldRetryRequest`, `refetchOnWindowFocus: false`; state dehydrated on SSR (`:28-34`). No `useInfiniteQuery` use anywhere in `app/` (grep). Existing pattern for SSR-fetch: `app/composables/useLandingFeed.ts` (`onServerPrefetch` + `useQuery`). |
| Route rules | Exists | `shared/utils/route-rules.ts` | `/shop/**` and `/perfume/**` are shared-cached SEO pages with `swr: 60` (`:26-27`, `:66`); `/cart` is private (`:32`). Cache behaviour for query strings not verified. |
| Cart store | Missing | `app/stores/` contains only `admin-session.ts`, `header-overlay.ts`, `sign-in-dialog.ts` | Pinia (`package.json`: `pinia`, `@pinia/nuxt`) and `@vueuse/core` are installed; no cart code, no `localStorage` cart key, no cart tests. Cart rules: `.specs/cart/spec.md` (qty 1-5, one line per perfume+size, 7-day expiry, browser-local). |
| Add-to-cart feedback (fly animation, bell ring) | Missing | none | `header-overlay` store only knows `cart/menu/avatar/language`. |
| Reviews: table | Exists | `reviews` `server/database/schema/engagement.ts:41-79`; public-list index `reviews_public_list_idx` `:65-67`; one active (pending/verified) per user+perfume `:62-64`; ranking 1-5, body max 1000 `:71-72` | Buyer badge is derived from orders at read time (comment `:39-40`). |
| Reviews: API, service, UI | Missing | grep for "reviews" in `server/api`, `server/services`, `shared/schemas`, `app/composables` finds nothing; `app/pages/admin/reviews.vue:1-8` is a placeholder | Needs a list-with-cursor endpoint (10 per page, `reviews/spec.md:140-152`), average over all verified, submit endpoint, form. |
| Perfume detail | Missing | no `server/api/v1` route and no `app/pages/perfume/` | Slug redirect rules: `catalog-browsing/spec.md:270-295`. The slug history table exists (`perfume_slugs`, `catalog.ts:191-213`). |
| Route-dialog mechanism (dialog over `/shop`, URL `/perfume/{slug}`) | Missing | none; `sign-in-dialog` store and `SignInDialogHost.vue` is a separate dialog | Shadcn `Dialog` primitives exist under `app/components/ui/dialog/`. |
| Sheet / filter UI primitives | Primitives exist | `app/components/ui/sheet/`, `switch/`, `select/`, `popover/`, `dropdown-menu/`, `skeleton/`, `pagination/` | Storefront wrappers must live in `components/design-system/` or `components/shop/` and use `--shop-*` tokens (AGENTS.md). Existing design-system components (`app/components/design-system/`): `IconButton`, `OtpField`, `PillNav`, `ShopAccordion`, `ShopButton`, `ShopLogo`, `ShopTabs`. |
| i18n | Exists | `i18n/locales/en.json`, `fa.json`; parity test `tests/unit/i18n/messages.test.ts` | Keys such as `cart.title` exist; the `shop` namespace holds only `shop.name` (`i18n/locales/en.json:35-37`), and no listing/filter/review copy was found (landing keys exist; not exhaustively checked). |

---

## 5. Test setup

| Layer | Config / convention | Example to extend |
|---|---|---|
| Runner | `vitest.config.ts:4-17`: includes `tests/unit`, `tests/components`, `tests/integration`; Nuxt environment with happy-dom; `clearMocks`, `restoreMocks`. Scripts `test`, `test:unit`, `test:integration`, `test:e2e`, `test:a11y` in `package.json`. | |
| Unit (pure) | `// @vitest-environment node` for server/shared code | `tests/unit/shared/route-rules.test.ts`, `tests/unit/services/landing-feed.test.ts`, `tests/unit/server/favorites-endpoints.test.ts`, `tests/unit/app/favorite-intent.test.ts` |
| Component | `mountSuspended` from `@nuxt/test-utils/runtime`, `attachTo: document.body`, manual `settle()` helper | `tests/components/cart-popover.test.ts:1-26`, `tests/components/popular-favorites.test.ts`, `tests/components/landing-search.test.ts`, `tests/components/landing-popular.test.ts` |
| Integration (real PostgreSQL) | Suite skipped unless `TEST_DATABASE_ADMIN_URL` is set; creates a throwaway database, runs the committed migrations, raw-SQL fixture helpers (`brand`, `note`, `size`, `perfume` with options for status/availability/notes/prices/image), per-test table cleanup; PopularRanking faked with a closure | `tests/integration/catalog-menu.test.ts:13-90` (helpers), `tests/integration/landing-popular.test.ts`, `tests/integration/favorites.test.ts`. CI sets the variable at `.github/workflows/ci.yml:58`. |
| e2e | Playwright, one worker, one shared database, dev server on 127.0.0.1:3000 with `NUXT_SMS_PROVIDER=mock` (`playwright.config.ts:9-13,22-31`) | `tests/e2e/landing.spec.ts` with `tests/e2e/support/landing-seed.ts` (seeds a brand, notes, an occasion, 12 perfumes with images/prices, 2 FAQs, serves media through `page.route`, and removes exactly its own rows: `landing-seed.ts:1-13,27-43`), `tests/e2e/support/{admin-session,page,test}.ts` |
| Architecture tests | `tests/unit/architecture/{surface-boundary,tokens,admin-guard,panel-removed}.test.ts` guard the admin/storefront token boundary | New shop components must satisfy these |
| i18n | `tests/unit/i18n/messages.test.ts` compares the `en` and `fa` key sets and scans sources | New copy needs both files |

Gaps for a shop-page effort: no fixture with multiple prices per perfume across enabled and disabled sizes at more than a handful of perfumes (the menu test builds them per test; the landing e2e seed has 12 perfumes), no more than 24 perfumes anywhere (so the first full batch plus a second page is untested), no orders or favorites seeded for ranking fixtures, no reviews fixtures, no cart/`localStorage` helper, no test for `useInfiniteQuery` behaviour. The decision log states seeds must not create products or reviews (`decision-log.md:256`), so shop fixtures belong in test support code, as the landing seed already does.

---

## Spec and map observations (facts, not decisions)

- `catalog-browsing/spec.md:110` ("no in-stock/out-of-stock parameter") and `:161` conflict with the map's `available` parameter until amended.
- `catalog-browsing/spec.md:97` names the gender URL values `women`, `men`, `unisex`; the stored value for unisex is `both` (`:106`, `:301`).
- `catalog-browsing/spec.md:203` requires `sort=popular` to list zero-score perfumes; the `PopularRanking` interface (`popular-ranking.ts:9-11`) is specified as the only source of Popular order (`spec.md:192`) but cannot enumerate beyond `limit` and excludes zero scores.
- The spec states Best seller and Suggested are catalog sorts only, not landing sections (`spec.md:263`), while the decision log still describes Suggested as also a landing section in one entry (`decision-log.md:48`) and records its removal in another (`:21`).
- The Figma product card has a brand and a notes line (per ticket); `catalog-browsing/spec.md:163-175` and `landing/spec.md:63` define cards without them.
