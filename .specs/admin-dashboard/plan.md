# Admin Dashboard and shop analytics: build plan and test plan

Status: accepted 2026-11-01. Planning artifact for the wayfinder map "Admin Dashboard and shop analytics" (GitHub #344, final ticket #361). It covers `.specs/admin-dashboard/spec.md` and `.specs/admin-analytics/spec.md`.

Implementation is a separate effort. Each slice below is a GitHub issue labelled `ready-for-agent`; each ends green on typecheck, lint and its own tests (AGENTS.md "Verify").

## Constitution check

- **Minimal first:**
  - one new table (`admin_dashboard_preferences`);
  - two indexes;
  - one in-process cache;
  - no rollups, services, queues or polling;
  - three exact-pinned packages (Chart.js, vue-chartjs, Pragmatic drag and drop with two helpers).
- **Security:**
  - every analytics request re-checks its permission before the cache;
  - the layout API touches only the caller's row;
  - no new data collection.
- **Money:** integer Toman, and each definition encodes the money traps.
- **Localization:** one Business calendar, Jalali labels and Persian digits in `fa`.

## Assumptions and dependencies

- **Province key migration:** it maps names or stops (#362). The shop has not launched, so only local databases are affected.
- **`view-analytics`:** added to the permission catalogue and seeded to the super role in #374.
- **Packages:** each is added with the lockfile by the first slice that needs it.
  - `chart.js@4.6.1` and `vue-chartjs@5.3.4` in #365.
  - `@atlaskit/pragmatic-drag-and-drop@4.0.0`, `-hitbox@3.0.0` and `-live-region@2.1.0` in #373.
- **Strings:** Persian copy not quoted in the specs is drafted and listed in `i18n/unapproved.md`.
- **Seed script:** the analytics volume seed is a development tool only, never run against staging or production.

## Build slices

Each slice is a vertical tracer bullet published as a GitHub issue labelled `ready-for-agent`, with native blocking edges (published 2026-11-01).

| Issue | Slice | Blocked by |
| --- | --- | --- |
| #362 | Choose the address province from Iran's 31 provinces | none |
| #363 | Dashboard with the Needs attention module (prefactor: split the Orders needs-action count) | none |
| #364 | Sales summary module with its range menu (Business calendar, cache, timeout) | #363 |
| #365 | Sales trend module with the chart kit, in the Soft style | #364 |
| #366 | Order pipeline and Payment health modules | #365 |
| #367 | Top perfumes, Customers and New accounts modules | #365 |
| #368 | Cancellations, Wallet, Discounts & promotions and Reviews modules | #365 |
| #369 | Chart style picker with the Glow style | #365 |
| #370 | Pro chart style | #369 |
| #371 | Customize mode: arrange, resize, Fill, Move menu and save | #363 |
| #372 | Choose modules dialog with sample previews | #371, #366, #367, #368 |
| #373 | Drag-and-drop reordering on the Dashboard | #371 |
| #374 | Reports page with the Sales report (`view-analytics`) | #362, #365 |
| #375 | Products, Customers and Orders & fulfilment reports | #374, #366, #367 |
| #376 | Payments, Cancellations & refunds, Wallet and Discounts & promotions reports | #374, #366, #368 |
| #377 | Analytics strip pattern on the Orders and Users pages | #365 |
| #378 | Analytics strips on Products, product edit and Reviews | #377, #367, #368 |
| #379 | Analytics strips on the money pages (cancellation requests, reconciliation, wallets, discounts, code, promotion) | #377, #366, #368 |
| #380 | Final analytics verification pass | all of the above |

Slices #362 and #363 can start at once. After #365, slices #366 to #369 and #377 can run in parallel.

## Test plan (per slice, as AGENTS.md "Verify" scopes it)

- **Unit tests:**
  - each metric against fixtures: a later-day cancellation, a negative day, mixed wallet and bank payments, no denominator;
  - the calendar (Jalali month and week edges, Nowruz, a shorter previous month);
  - comparisons, buckets and partial flags;
  - the registry and schemas;
  - the lenient repair;
  - Fill packing;
  - the hidden-module merge.
- **API tests:**
  - every unit's permissions, including extra keys and `view-analytics` without a source key;
  - permission checked before the cache;
  - the TTLs;
  - the timeout answer;
  - every preferences endpoint, including `409 stale_layout`, a range change during a draft, and Reset keeping ranges and style;
  - Needs attention matching nav counts.
- **Playwright** (only the touched pages):
  - Reports in `fa` and `en` at `lg` and phone width, with URL carry-over;
  - the Dashboard: first visit, few permissions, no modules;
  - Customize with the Move menu, drag in both directions, Cancel, Save, conflict and reduced motion;
  - the Chart style picker;
  - each strip on its page.
- **Visual test pages** for Soft, Glow and Pro, light and dark, both directions.
