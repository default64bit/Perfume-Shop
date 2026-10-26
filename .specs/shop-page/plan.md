# Shop page: build plan and test plan

Status: planning artifact for the wayfinder map "Shop page, product dialog and add-to-cart" (final ticket). Implementation is a separate step: each slice below is a GitHub issue labelled `ready-for-agent` (linked from the map). Specs: `.specs/shop-page/spec.md` (new), amended `catalog-browsing`, `seo-and-performance`, `products`, `reviews`, `cart`, `storefront-shell`; decisions in `.specs/decision-log.md`.

## Constitution check

Minimal first (one list endpoint, one detail endpoint, one cart store, one modal-route mechanism, no new tables); security (all prices from the server, review writes authenticated and rate limited, Zod at every boundary, `no-store` on anything personal or unbounded, cached HTML carries no session, favorite or cart state); accessible, surface-aware UI (storefront `--shop-*` tokens, Reka UI behavior preserved, RTL and LTR, light and dark); Core Web Vitals as acceptance criteria; layering per ADR-0005 (handlers validate, services decide, repositories own SQL); no stock tracking and no payment code.

## Assumptions and dependencies

- No migration is required by the decided specs: perfumes, prices, images, notes, occasions, detail rows, favorites, reviews, `catalog_events` and order tables already exist. A slice that finds it needs an index (for example for the cheapest or expensive sorts) must add it through `just db-generate <name>` with the SQL inspected (ADR-0007).
- Popular event recording, checkout and the moderation UI do not exist; Popular and Best seller sorts and the Buyer badge are written to the spec, tested with fixtures, and return zero scores and no badge in production until those efforts land.
- `@nuxt/image`, `@nuxtjs/seo`, the shadcn carousel, Reka UI and Vue Query are already declared; no new package is expected (Playwright Firefox and WebKit are browser installs, not packages).
- Persian copy is drafted by the implementer and flagged `unapproved`.

## Build tasks (small, ordered; each ends green on typecheck, lint and its tests)

| # | Task | Depends on |
| --- | --- | --- |
| 1 | Shared shop URL contract: lenient query parser, normalized state and cache key, route helpers (adds `available`), route-rule and canonical helpers (unit tests) | none |
| 2 | `GET /api/v1/catalog/filter-options` | 1 |
| 3 | `GET /api/v1/catalog/perfumes`: filters, search with the shared category-name table, keyset cursor, Newest/Oldest/Cheapest/Most expensive, card payload (brand, notes, size price) | 1 |
| 4 | Ranking sorts: Suggested, Popular, Best seller with fixtures | 3 |
| 5 | `/shop` page core: SSR first batch, infinite scroll, grid and card, loading, error and end states, search box | 2, 3 |
| 6 | Shop SEO and cache: normalized cache key, `noindex` and canonical for query URLs, sitemap entries | 1, 5 |
| 7 | Desktop filter rail with the price slider and Clear all | 5 |
| 8 | Mobile filter drawer, sort sheet, active chips | 7 |
| 9 | Favorites on the grid: heart on cards, per-batch lookup rework | 5 |
| 10 | `GET /api/v1/catalog/perfumes/{slug}` (canonical slug, 404, rating summary) | 1 |
| 11 | Dedicated perfume page: gallery carousel, sizes, unavailable state, structured data, 301 for historical slugs, perfume sitemap entries | 10 |
| 12 | Product dialog: modal route, Pinia store, host, opener, phone behavior | 5, 11 |
| 13 | Reviews read: API with Buyer flag, Reviews card UI | 10, 11 |
| 14 | Reviews write: submit API, my-review lookup, composer, viewer states, guest intent | 13 |
| 15 | Cart store with add rules and error toasts (no UI) | none |
| 16 | Cart check API, header dropdown, counter, phone drawer | 15 |
| 17 | Add-to-cart control and motion | 11, 15, 16 |
| 18 | Verification pass: e2e and axe matrix, cross-browser subset, acceptance walkthrough | all |

Tasks 1 and 15 can start immediately and in parallel; once 1 lands, 2, 3 and 10 run in parallel (and 16 after 15). Tasks that share files do not run at the same time: 5, 7, 8, 9 touch the shop page; 11, 12, 13, 14, 17 touch the perfume view.

## Test plan

See "Verification" in `.specs/shop-page/spec.md`: unit, component, real-PostgreSQL integration, Playwright with axe at 1440 and 390 px, `fa` and `en`, light and dark for the shop, dialog and cart dropdown, and a tagged `@cross-browser` subset in Firefox and WebKit.

## Open items (not blocking the build)

Persian copy approval; bullet styling and sparkle colour tuning against the prototype; implementation of detail-view event recording for Popular (separate effort); the cart page and checkout (separate efforts, which add Discount code, Delivery, Total and Checkout through the dropdown's `footer` slot).

## Verification (slice 18, run 2026-10-21)

What was verified **by running it**, and what is **not claimed**.

### Verified by running

- **Unit, component and integration (Vitest, real PostgreSQL for the integration files):** the whole suite, green at the end of this slice, including the shop URL contract, cursors, the seven sorts, filter options, perfume detail, reviews read and write, cart-check endpoints, the cart store (expiry, corruption, clamping, 20-line cap, add rules, tab sync, blocked storage), the motion path maths and reduced-motion branch, the modal-route logic, and the component tests for cards, filters, chips, review composer and viewer states, gallery, size picker and the cart dropdown, drawer and badge.
- **E2E (Playwright, Chromium):** 11 spec files, 159 tests, all passing in one run against a dev server started on a **freshly created, migrated and seeded throwaway database** (the e2e specs seed and remove their own rows): `shop`, `shop-filters`, `shop-mobile`, `shop-seo`, `perfume-dialog`, `perfume-page`, `perfume-reviews`, `shop-review-write`, `shop-cart`, `shop-add-to-cart`, `shop-verification`.
- **axe matrix (WCAG 2 A/AA and 2.1 A/AA, zero violations):** the shop at 1440 and 390 px in `fa` (RTL) and `en` (LTR), light and dark (`shop-verification`); the open product dialog at 1440 px in `fa` and `en`, light and dark (`shop-verification`; below `lg` there is no dialog, the page is used); the open cart dropdown at 1440 and the cart drawer at 390 px, `fa`/`en`, light/dark (`shop-cart`); the filter drawer, sort sheet and active chips at 390 px (`shop-mobile`); the review composer on desktop and phone (`shop-review-write`); the perfume page (`perfume-page`, `perfume-reviews`).
- **Acceptance walkthrough** (`shop-verification`): filter by Men, open a perfume in the dialog, add two sizes (the cart holds both), sign in from the review bar, the composer opens empty and nothing is stored, submit a review (stored `pending`), the cart is unchanged after sign-in, after a refresh and after a sign-out.
- **Guards:** `GET` and `POST /api/v1/me/reviews/{perfumeId}` answer a guest 401 with `no-store`; a cross-origin submit is refused and stores nothing.
- **Core Web Vitals probe:** a browser `PerformanceObserver` for LCP and CLS on `/shop` and the perfume page at 1440 and 390 px (`shop-verification`). Result on the dev server with mocked media: CLS 0.0001 to 0.0006 (limit asserted: 0.1) and LCP 60 to 105 ms.

### Defects found and fixed by this pass

- Signing in from the **product dialog** closed the dialog and the review composer: the guest intents recorded `useRoute().fullPath`, which is still the shop behind the dialog, so the intent handler navigated to the shop. They now use the router's current route (reviews and favorites).
- The review composer, filter drawer and cart drawer used `<header>` inside a dialog, which axe counted as a second banner landmark; they are plain containers now.
- The cart dropdown used a menu primitive (`role="menu"`) around non-menu content; it is a popover now (slice 16).

### Not claimed

- **Firefox and WebKit were not run.** The Playwright projects, the `@cross-browser` tags (dialog open and close, focus return, Back/Forward) and the CI step (`just test-e2e-cross-browser`, which installs both browsers) exist, but those browsers were not installed or run here. Safari and Firefox behavior is unverified.
- **Lighthouse was not run and INP was not measured.** The probe above is a dev-server measurement with mocked media and says nothing about a production build, real images, a network or a phone CPU. LCP, CLS and INP are **not** claimed verified for production.
- **The Buyer badge against real orders** is not claimed: there is no checkout yet; it is verified with fixture orders only (integration).
- **RTL pixel details** beyond the axe checks, the explicit direction assertions and the screenshots taken on failure are not claimed; no pixel comparison was done.
- **Figma was not inspected** during implementation (the Figma MCP was not authorized); layouts follow the spec text and the storefront tokens, and the bullet, sparkle and drawer styling were not compared with the prototype or the frames.
- **Persian copy** drafted in these slices is unapproved (`i18n/unapproved.md`).
- The e2e suites need a server on a throwaway database; run against a development database that holds real published perfumes, the older exact-count assertions in `shop.spec` and `shop-filters.spec` do not hold. On a dev server the first page load after a code change can reload once while dependencies are optimised, which is why several specs retry or wait before the first click.
