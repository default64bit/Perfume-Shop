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
