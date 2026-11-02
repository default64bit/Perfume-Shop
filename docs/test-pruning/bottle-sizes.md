# Test prune list: bottle sizes (pilot)

Status: **applied.** The kept e2e test also had a stale assertion, already failing at HEAD: it expected the price field to read
`1500000`, but the field groups thousands (`1,500,000`). That is corrected. Scope: the five files dedicated to the feature, plus the bottle-size parts of the
shared walkthrough, guard and accessibility specs. Tests that only use a size as fixture data (cart, checkout, catalog) are out of
scope.

## Ownership rule used

Each behavior is checked at one layer, the cheapest one that can observe it:

| Behavior | Owning layer |
|---|---|
| Input rules (range, digits, body shape, 100-entry cap) | Unit: `admin-bottle-sizes-schema.test.ts` |
| Business rules, transitions, concurrency, audit, rollback, coverage counts | Integration: `admin-bottle-sizes.test.ts` |
| UI states, error-to-message mapping, URL state, RTL/digits | Component: `admin-bottle-sizes.test.ts`, `admin-bottle-size-prices.test.ts` |
| Permissions per endpoint | `e2e/admin-guard-matrix.spec.ts` (one matrix for every admin handler) |
| Axe, RTL/LTR, light/dark, mobile/desktop | `e2e/admin-catalog-matrix.spec.ts` |
| One cross-layer journey (stage → price → enable → product form → disable) | `e2e/admin-catalog-walkthrough.spec.ts` steps 7–10, `integration/admin-catalog-walkthrough.test.ts` |
| Only what needs a real browser router | E2E (the price panel's leave guard) |

Every item in the spec's "Verification and acceptance" section stays covered by at least one kept test.

## Summary

| File | Tests now | After | Change |
|---|---|---|---|
| `tests/e2e/admin-bottle-sizes.spec.ts` | 7 | 1 | delete 6, trim 1 |
| `tests/components/admin-bottle-sizes.test.ts` | 24 (2 are tables of 5 and 3 cases) | 23 (tables of 3 and 2) | merge 2, trim 2 tables, add 1 moved from e2e |
| `tests/components/admin-bottle-size-prices.test.ts` | 20 | 19 | merge 1 |
| `tests/integration/admin-bottle-sizes.test.ts` | 40 | 38 | delete 1, merge 1 |
| `tests/unit/shared/admin-bottle-sizes-schema.test.ts` | 10 | 10 | keep all |

Almost all the excess is in e2e. Those tests repeated the walkthrough, the component tests and the matrices, at the highest cost per
test (sign-in, hydration, a real server and database). The unit and integration layers hold very little duplication.

## E2E: `tests/e2e/admin-bottle-sizes.spec.ts`

| Test | Decision | Reason / covered by |
|---|---|---|
| an admin sees the sizes, stages a new disabled one, and is refused a duplicate or invalid size | **Delete**, and move the past-the-end part to a component test (see below) | Staging: walkthrough step 7. Duplicate: integration "rejects a duplicate size…", component "shows a duplicate size as a field error". Invalid range: schema unit, component "refuses %j". The page-past-the-end redirect is copied into each page, not shared, so it moves to the bottle sizes component test. |
| Enable waits for a price on every published perfume; Disable asks first and keeps the size listed | **Delete** | Walkthrough steps 7, 8 and 10: blocked Enable, price, enable, disable confirm, price kept. Tooltip text and no Set prices without the key: component "explains why Enable is disabled…". The confirm copy and last-size warning are component tests. |
| Delete removes a never-used size, and is blocked for a size that has a price | **Delete** | Component: "deletes an unused disabled size…" and "disables Delete for a used size…". Integration: delete, in_use (price and order line), and the race. The guard matrix already calls the real DELETE handler. |
| an admin who may manage prices stages prices in bulk on the panel, then enables the size | **Keep, trimmed to the leave guard** | The leave guard (Keep editing on a scope switch and on Back) runs through the router, which component tests cannot render; the component file says so. Drop the rest: invalid entry (component "refuses a zero price…"), save, summary and enable (walkthrough step 8), and the stored price (integration "saves the prices…"). |
| without the price permission the panel says so, and an enabled size has no panel | **Delete** | Component: "shows the forbidden alert…" and "points back to the list for a size that is already enabled". Guard matrix: "the price panel endpoints need both…". |
| the Persian page uses Persian digits and the Persian unit | **Delete** | Component "(fa) uses Persian text, Persian digits and the Jalali date" for both pages. `admin-catalog-matrix` renders the pages in fa RTL. |
| a guest gets the 404 page and a 401 from the API | **Delete** | `admin-gate.spec.ts` (guest 404 on admin addresses) and the guard matrix (401 on every admin handler, including all seven bottle-size ones). |

## Component: `tests/components/admin-bottle-sizes.test.ts`

| Test | Decision | Reason |
|---|---|---|
| creates a size from the typed millilitres, closes, toasts, and reports created | Keep | Owning layer for the dialog's success path. |
| reads Persian digits | **Merge** into the test above (type `"۱۵"` there) | Digit parsing is the schema's (unit test). One input is enough to show the dialog uses the schema. |
| refuses %j without a request and says why (5 cases) | **Trim to 3**: `""`, `"abc"`, `"1001"` | Only three messages exist (required, invalid, out_of_range). `"12.5"` and `"0"` repeat a message, and the schema unit test covers those values. |
| shows a duplicate size as a field error and keeps the dialog open | Keep | 409 → field error mapping. |
| toasts when the request fails without a field error | Keep | Failure state. |
| keeps the millilitres field left-to-right | Keep | RTL rule. |
| lists the sizes with status and coverage | Keep, and absorb the header-button check | Owning layer for the coverage copy. |
| says when a disabled size has no published perfumes to price | Keep | Distinct copy. |
| shows the empty state Card with a New size button and no table | Keep | Empty state. |
| shows the New size button in the header when sizes exist | **Merge** into "lists the sizes…" | One assertion about the same render. |
| sends the page from the URL and offers no search | Keep | URL state. |
| shows an inline alert with Retry when the list cannot be loaded | Keep | Error state. |
| refreshes the list after a size is created | Keep | Query invalidation. |
| offers only Disable on an enabled size, and asks before disabling it | Keep | Confirm dialog copy. |
| warns that shoppers cannot buy anything when the last enabled size is being disabled | Keep | Spec scenario "Last enabled size" (UI side). |
| explains why Enable is disabled while published perfumes lack the price | Keep | Tooltip and accessible description. |
| enables a size with every published perfume priced, and shows it as Enabled | Keep | Success path. |
| tells the admin when the server still refuses to enable | Keep | 422 mapping. |
| says the size changed when the server answers invalid_transition | Keep | 409 mapping. |
| offers no Delete on an enabled size | Keep | Rule visible in UI. |
| disables Delete for a used size and says why (3 cases) | **Trim to 2**: the spec's "3 prices and 1 order line" and the singular "1 price" | The third case only repeats the plural form. |
| deletes an unused disabled size after confirmation and refreshes the list | Keep | Spec scenario "Delete a mistyped size" (UI side). |
| explains a 409 in_use answer from the server | Keep | 409 mapping. |
| (fa) uses Persian text, Persian digits and the Jalali date | Keep | Owning layer for fa formatting (replaces the e2e test). |
| *new:* moves a page past the end to the last page | **Add** (moved from e2e) | Mock list with `total: 25` and empty `items` on `?page=9`; expect the route query to become `page=2`. |

## Component: `tests/components/admin-bottle-size-prices.test.ts`

| Test | Decision | Reason |
|---|---|---|
| shows the size, its coverage, and a labelled Toman field for each perfume that lacks a price | Keep | Layout, labels, default scope. |
| links a perfume to its product page only for an admin who may edit products | Keep | Permission-dependent UI. |
| falls back to the other language's name, or Untitled draft | Keep | Spec'd fallback. |
| saves only the entered prices, leaves blank cells alone, then clears the entries and confirms | Keep, and absorb the test below | Core save path. |
| shows the typed price grouped in thousands, sends plain digits, and keeps the caret after the same digit | Keep | Unique input behavior. |
| sends several entries in one save and counts them | **Merge** into "saves only the entered prices…" | Type a second price in that test to check the plural toast and the two-entry body. |
| refuses a zero price next to its field without sending anything | Keep | Client validation (replaces the e2e part). |
| shows a server field error on the offending row and keeps the entries | Keep | Row-level error mapping. |
| toasts when saving fails without a field error | Keep | Failure state. |
| switches between the two scopes through the URL | Keep | URL state. |
| keeps Enable disabled, with the reason, while published perfumes still lack the price | Keep | Panel's own button. |
| keeps Enable disabled while there are unsaved entries | Keep | Unique rule. |
| enables the size once every published perfume is priced, and returns to the list | Keep | Empty "every perfume priced" state and redirect. |
| says so when the server still refuses to enable | Keep | 422 mapping. |
| explains an empty store of perfumes | Keep | Empty state. |
| points back to the list for a size that is already enabled | Keep | Replaces the e2e test. |
| says when the size no longer exists, and offers Retry on other failures | Keep | Error states. |
| shows the forbidden alert and asks for nothing without the price permission | Keep | Replaces the e2e test. |
| does not ask when nothing was entered | Keep | Negative path of the leave guard (the positive path stays in e2e). |
| (fa) uses Persian text, Persian digits and the right-to-left unit | Keep | fa formatting. |

## Integration: `tests/integration/admin-bottle-sizes.test.ts`

Keep everything except the two rows marked. This file owns the rules the spec lists under "Integration (PostgreSQL, API seam)":
concurrency, audit, rollback and `stale_version`. The concurrency and rollback tests are required by the constitution and AGENTS.md.

| Test | Decision | Reason |
|---|---|---|
| create: stages a disabled size and writes one audit event | Keep | |
| create: rejects a duplicate size as a field error with no second row or audit event | Keep | |
| create: lets exactly one of two concurrent creates of the same size win | Keep | Concurrency. |
| list: orders by millilitres and reports status and total | Keep | |
| list: reports how many sizes are enabled in all, whichever page is shown | Keep | Drives the last-size warning. |
| list: reports coverage of published perfumes and the drafts and archived ones that lack a price | Keep | |
| list: pages by 20 and returns an empty page past the end with the real total | Keep | |
| list: is empty when no size exists | **Delete** | The past-the-end test already covers an empty `items` page, and the component empty state owns the UI. |
| enable: 7 tests (audit, prices_incomplete, drafts/archived, re-enable, invalid_transition/404, two races) | Keep | Spec scenarios and races. |
| disable: disables an enabled size, keeps every price, and audits it | Keep | |
| disable: allows disabling the last enabled size | Keep | |
| disable: answers 409 invalid_transition for a disabled size and 404 for an unknown one | Keep | |
| disable: stops the size being offered in the product form while the stored price survives a product save | Keep, and absorb the test below | Spec regression item. |
| effects: drops a disabled size from a perfume's product form; with no size enabled the prices requirement cannot be met | **Merge** into the test above | Both disable a size and read `enabledSizes`. Only the "no size left → `readiness.missing` = prices" check is new: disable the second size at the end of the test above and assert it. |
| delete: 6 tests (audit, enabled refused, in_use by price, in_use by order line, 404, race) | Keep | Spec scenarios and race. |
| price panel: 12 tests | Keep | Ordering, scopes, paging, overwrite and audit, `updated_at` bump, no-op, unknown perfume, enabled size, rollback, `stale_version`, enable during save. |
| effects: derives the storefront "From" price from the enabled sizes only… | Keep | Spec regression item. |
| effects: ticks and unticks the Products checklist item with the last enabled size | Keep | Spec regression item. `admin-prerequisites.test.ts` checks only the enabled/disabled count, not the flip through these services. |

## Unit: `tests/unit/shared/admin-bottle-sizes-schema.test.ts`

Keep all 10. They're the owning layer for the input rules, and each runs in milliseconds.

## Seen in passing (outside this pilot)

- **The past-the-end redirect is copied into each admin list page, and tested in e2e for each one:** `admin-messages-tab`,
  `admin-orders`, `admin-reviews` and `admin-users`. The same move to a component test applies to each, or the logic could move into
  one shared composable tested once.
- **The per-effort guard specs repeat the guard matrix's 401/403/no-key checks:** `admin-reviews-wallets-guards`,
  `admin-discounts-users-roles-guards` and `profile-guards`. Their unique parts (CSRF, `no-store`) could become matrix columns.
