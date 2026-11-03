# admin-bottle-sizes

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Bottle sizes** destination (`/admin/bottle-sizes`, `/en/admin/bottle-sizes`; nav key and route `bottle-sizes`, permission `manage-bottle-sizes`, English label "Bottle sizes", icon `IconRulerMeasure`): the list page, the create dialog, enable / disable / delete, the **bulk price panel** (`/admin/bottle-sizes/:id/prices`) used to price a staged size across existing perfumes, and the `/api/v1/admin/bottle-sizes*` API behind them. The size and price rules themselves (global list, one price per perfume-size, activation only when every published perfume is priced, history preserved on disable) are owned by `.specs/products/spec.md`; this spec only says how the admin surface and API expose them. The product form's Prices tab is `admin-products`; the checklist item that links here is `admin-setup-checklist`; the shell, menu and placeholder carve-out are `admin-shell`.

Source decisions: GitHub map #71, the open hand-off "how prices for a newly staged bottle size are entered across perfumes" (`admin-products`, decision log), and the owner's answers recorded in the decision log under "Admin bottle sizes".

## Purpose

Let an admin stage a new global bottle size, price it across the perfumes that already exist, enable it atomically, and later disable it, without ever leaving a published perfume unpriced for an enabled size and without touching order history.

## Terms

- **Bottle size**: one global row with `size_ml`; see `CONTEXT.md` ("Bottle"). Not part of a perfume.
- **Enabled / Disabled**: the `enabled` flag. A newly created size is **Disabled**; the UI calls a disabled size that has never been enabled "staged" only in copy such as "Staged sizes are not offered to shoppers". There is no separate stored state.
- **Blocking perfumes**: published perfumes (including published-but-unavailable) that have no price row for the size. Drafts and archived perfumes never block.
- **Price panel**: the bulk price-entry page for one **disabled** size.
- **Coverage**: for a size, `publishedPriced` of `publishedTotal` published perfumes.

## Requirements

### Requirement: List page

`/admin/bottle-sizes` (page permission `manage-bottle-sizes`; others get the 404 of the admin gate) MUST show an `AdminPageHeader` titled "Bottle sizes", a primary **New size** button (opens the create dialog) and a server-driven data table with explicit Previous/Next pagination (20 rows per page, "Showing 1–5 of 5" text, no page-size selector, no column sorting, no search box: the list is short). Order: `size_ml` ascending. The URL carries `page` only; a `page` past the end makes the client move to the last page (the API answers 200 with empty `items`).

Columns: **size** ("50 ml" / «۵۰ میلی‌لیتر», digits per locale), **status** badge (Enabled / Disabled), **coverage**, **updated** date, and an **Actions** dropdown.

- **Coverage cell:** for an enabled size "Priced on N perfumes"; for a disabled size "X of Y published perfumes priced" (or "No published perfumes" when Y is 0) and, when drafts or archived perfumes lack a price, a muted "and N drafts/archived without a price" line.
- **Actions** (labelled trigger "Actions"):
  - **Enable** (disabled sizes): disabled with the tooltip "N published perfumes still need a price" while blocking perfumes exist; otherwise enables immediately and shows a toast. The server still decides (`422 prices_incomplete`).
  - **Set prices** (disabled sizes; shown only to an admin who also holds `manage-product-prices`): navigates to the price panel.
  - **Disable** (enabled sizes): opens a confirm dialog (below).
  - **Delete** (disabled sizes only, to avoid removing a size that is on sale): enabled only while the size is **never used**, meaning no perfume price row and no order line references it; otherwise disabled with the tooltip "Used by N prices and M order lines". Opens a confirm dialog. The server still rejects with `409 in_use` (covers races; the foreign keys also restrict).
- **Disable confirm dialog:** states that shoppers can no longer add this size or check it out, that browser carts keep the line with a warning until removed, that pending-payment orders and all order history are unchanged, and that the size can be enabled again. If it is the **last enabled size**, the dialog says that shoppers will be unable to buy anything until a size is enabled again. Disabling the last enabled size is allowed.
- **Empty state** (no sizes at all): the page shows only its title and one **Card** in place of everything else, as in `admin-taxonomy`: the menu icon, "No bottle sizes yet", one line saying shoppers cannot buy until a size is enabled, and the **New size** button. No table, no header button.
- Loading (skeleton rows; previous rows dimmed while paging), error (inline alert with Retry; a 401 uses the shell's session-ended dialog) and RTL/LTR behavior follow `admin-products`.
- **Card view** *(2026-11-03)*: a toolbar row holds only the Table | Cards switch of `admin-shell` "Table and card views"; the cards are row cards with the size, status badge, coverage, updated date and the same Actions.

#### Scenario: Seeded list on a fresh database

- **GIVEN** the seeded sizes 10, 20, 30, 50 and 100 ml, all enabled, and no perfumes
- **WHEN** an admin with `manage-bottle-sizes` opens the page
- **THEN** five rows show in ascending order with status Enabled and coverage "Priced on 0 perfumes"; each row offers Disable and none offers Enable, Set prices or Delete

#### Scenario: Delete a mistyped size

- **GIVEN** a disabled size of 15 ml with no prices and no order lines
- **WHEN** an admin confirms Delete
- **THEN** the row is removed, the list refreshes, and an audit event `bottle-size.delete` exists

#### Scenario: Used size cannot be deleted

- **GIVEN** a disabled 15 ml size with 3 perfume prices and 1 order line
- **THEN** its Delete action is disabled with the tooltip "Used by 3 prices and 1 order line"; a direct API delete returns `409 in_use` and the row remains

#### Scenario: Admin without price permission

- **GIVEN** an admin holding `manage-bottle-sizes` but not `manage-product-prices`
- **THEN** the page works (create, enable, disable, delete) but no Set prices action is shown, and `GET /api/v1/admin/bottle-sizes/:id/prices` returns 403

### Requirement: Create a size

**New size** opens one dialog with one field, **Size (ml)**: a whole number from **1 to 1000** (digits typed in either numeral system are accepted and normalized, like other numeric admin fields). Submitting creates a **disabled** size. A size equal to an existing one is `409 duplicate_size` shown as a field error on the field (the database unique index on `size_ml` decides, so a race returns the same). The dialog stays open on any error (a toast covers network failures), disables submit while pending, emits `created(id)` and, on success, closes with a toast. A size's `size_ml` is **immutable** after creation (orders, carts and audit rows refer to it); there is no edit dialog.

#### Scenario: Stage a new size

- **GIVEN** the seeded sizes
- **WHEN** an admin creates 15
- **THEN** a disabled 15 ml row appears with an audit event `bottle-size.create`; it is not offered to shoppers and not shown in the product form's Prices tab

#### Scenario: Duplicate size

- **WHEN** an admin creates 50 while a 50 ml size exists
- **THEN** the response is `409 duplicate_size` and the dialog shows the field error

### Requirement: Enable a size

Enabling MUST succeed only when **no published perfume lacks a price for the size**. Drafts and archived perfumes never block; after enabling, an affected draft cannot be published, and an affected archived perfume cannot be republished, until priced (the existing publication rules). Enabling is a single transaction that locks the size row, counts the blocking perfumes and flips `enabled`; if any exist the response is `422 prices_incomplete` with `missingCount` and nothing changes. Enabling an already-enabled size is `409 invalid_transition`. Re-enabling a previously disabled size follows exactly the same rule (its old prices are kept, so it usually succeeds at once unless perfumes were published since).

**Publication race.** Publishing a perfume, and any save of an already-published perfume, MUST read the enabled sizes under a shared lock on those rows (or an equivalent mechanism), so that an enable that commits at the same moment as a publish can never leave a published perfume without a price for an enabled size: either the publish sees the size as enabled and is rejected for the missing price, or the enable sees the newly published perfume and is rejected.

#### Scenario: Enable blocked by a published perfume

- **GIVEN** a disabled 15 ml size and one published, unavailable perfume without a 15 ml price
- **WHEN** an admin enables the size
- **THEN** the response is `422 prices_incomplete` with `missingCount: 1` and the size stays disabled

#### Scenario: Drafts and archived do not block

- **GIVEN** every published perfume has a 15 ml price and one draft and one archived perfume do not
- **WHEN** an admin enables the size
- **THEN** it becomes enabled; publishing that draft is then rejected with `missing: ["prices"]` until it is priced

#### Scenario: Publish and enable race

- **GIVEN** a disabled 15 ml size, all published perfumes priced for it, and a complete draft that is not priced for it
- **WHEN** the draft is published and the size is enabled concurrently
- **THEN** exactly one of the two succeeds, and no published perfume lacks a price for an enabled size afterwards

### Requirement: Disable a size

Disabling sets `enabled = false` in one transaction and never modifies prices, perfumes, orders, item snapshots, carts or payment records. The size disappears from new product-size selection (product form Prices tab, storefront size selection, catalog price basis) and cannot be added to a new cart line or order (cart and order rules are in `products`, `cart` and `orders`). Prices for the size stay stored, so re-enabling restores the previous state. Disabling an already-disabled size is `409 invalid_transition`. There is no server-side minimum number of enabled sizes.

#### Scenario: Disable a size present in a browser cart

- **GIVEN** an enabled size that a shopper's browser cart contains
- **WHEN** an admin disables it
- **THEN** the cart line stays visible with the unavailable-size warning and remove action (cart spec), new additions of that size are blocked, an existing pending-payment order stays payable as quoted, and the audit event `bottle-size.disable` exists

#### Scenario: Last enabled size

- **GIVEN** one enabled size remains
- **WHEN** an admin confirms Disable
- **THEN** it succeeds; the Products setup checklist's "Enabled bottle size" item becomes unmet

### Requirement: Price panel for a staged size

`/admin/bottle-sizes/:id/prices` is the only place where prices are entered in bulk. It is reachable only for a **disabled** size (an enabled size answers `409 invalid_transition` from the API and the page shows a notice linking back to the list; price changes on an enabled size are made per perfume in the product form). It needs `manage-bottle-sizes` **and** `manage-product-prices`; a page visitor who lacks the second key sees the shell's forbidden alert, and the API answers 403. Price rows saved here are the same `perfume_size_prices` rows the product form edits.

Layout: `AdminPageHeader` titled "Prices for 15 ml" with a back link to the list and an **Enable size** button (disabled with the same tooltip while blocking perfumes exist). Below it a coverage summary: "X of Y published perfumes priced" plus muted counts for drafts and archived perfumes without a price. A scope switch **Needs a price** (default) / **All perfumes** (URL `scope=missing|all`). A server-driven table (20 rows, Previous/Next, `page` in the URL).

Columns: perfume name (active-locale name, other locale muted, "Untitled draft" fallback as in the Products list; a link to `/admin/products/:id` only for an admin with `edit-products`), status badge, availability badge, and a **Price** cell: an input group with a "Toman" end addon, whole positive Toman, labelled "Price of <perfume name> for 15 ml" (visible label or `aria-label`). Order: published first, then draft, then archived; within each, English name ascending, then id.

Saving: one **Save prices** button sends the entries changed **on the current page**; blank cells are left unchanged (the panel cannot clear a price). A leave guard (confirm dialog) protects unsaved entries when the admin moves to another page, switches scope or leaves the panel. Row-level errors map to the offending input; a success toast shows how many prices were saved and the table, summary and list coverage refresh. A page that becomes empty after saving moves to the last page. When the Needs-a-price scope has no rows, the panel shows "Every perfume has a price for 15 ml" with the **Enable size** button.

#### Scenario: Price a staged size across perfumes

- **GIVEN** a disabled 15 ml size, 3 published perfumes and 1 draft, none priced for it
- **WHEN** an admin enters prices for the 3 published perfumes and saves
- **THEN** the summary reads "3 of 3 published perfumes priced", Enable size is available, the draft remains listed under Needs a price, and one audit event `bottle-size.prices` records the three changes

#### Scenario: Open product form is protected

- **GIVEN** an admin has a published perfume open in the product form
- **WHEN** another admin saves a 15 ml price for that perfume in the panel and the first admin then saves the form
- **THEN** the form save returns `409 stale_version` with the current document; the 15 ml price is not lost

#### Scenario: Enabled size

- **GIVEN** an enabled size
- **WHEN** a client calls `PUT /api/v1/admin/bottle-sizes/:id/prices`
- **THEN** the response is `409 invalid_transition` and no price changes

#### Scenario: Unsaved entries

- **GIVEN** the admin typed two prices and has not saved
- **WHEN** they press Next
- **THEN** a confirm dialog offers to stay or discard

### Requirement: Admin API

All handlers live under `/api/v1/admin/bottle-sizes`, are `private, no-store`, covered by the global CSRF guard, and call the permission helper first. Bodies and queries are validated with Zod at the boundary (`400 validation_failed` with `fieldErrors`). Data access is in repositories, rules in services; handlers only validate, authorize and translate.

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /` | `manage-bottle-sizes` | List (`page`) |
| `POST /` | `manage-bottle-sizes` | Create a disabled size `{ sizeMl }` |
| `POST /:id/enable` | `manage-bottle-sizes` | Enable (`422 prices_incomplete`, `409 invalid_transition`) |
| `POST /:id/disable` | `manage-bottle-sizes` | Disable (`409 invalid_transition`) |
| `DELETE /:id` | `manage-bottle-sizes` | Delete while never used and disabled (`409 in_use`, `409 invalid_transition`) |
| `GET /:id/prices` | `manage-bottle-sizes` and `manage-product-prices` | Price panel data (`scope`, `page`) |
| `PUT /:id/prices` | `manage-bottle-sizes` and `manage-product-prices` | Upsert prices `{ prices: { [perfumeId]: integerToman } }` |

**List item:** `id`, `sizeMl`, `enabled`, `createdAt`, `updatedAt`, `coverage { publishedTotal, publishedPriced, draftMissing, archivedMissing }`, `usage { prices, orderLines }`, `pricedCount` (perfumes with a price row, any status). Response `{ items, total, page, pageSize }`; unknown or non-numeric `page` is `400`.

**Panel data:** `size { id, sizeMl, enabled }`, `coverage` as above, `items [{ perfumeId, name {fa,en}, status, availability, priceToman|null }]`, `total`, `page`, `pageSize` (20). `scope=missing` lists every perfume (all statuses) with no price for the size; `scope=all` lists every perfume.

**Bulk upsert:** at most 100 entries per request; every key must be an existing perfume id of any status (unknown id is `400 validation_failed` with `prices.<perfumeId>: ["not_found"]`); every value uses the same positive integer-Toman rule as the product document; existing prices for the size are overwritten; entries not sent are unchanged. All in one transaction with the size row locked shared (so a concurrent enable cannot interleave), the **`updated_at` of every affected perfume bumped** (so an open product form fails with `409 stale_version` instead of silently deleting the price it did not know about), and one audit event. Section-permission semantics are unchanged: the endpoint requires `manage-product-prices` exactly like a prices change in a product save.

**Transaction and audit.** Each mutation is one database transaction with its audit event; if the audit write fails everything rolls back. Events: `bottle-size.create`, `bottle-size.enable`, `bottle-size.disable`, `bottle-size.delete` (summary: `sizeMl`), and `bottle-size.prices` (summary: `sizeMl`, count, and `perfumeId` to `{from,to}` Toman pairs for the entries that changed). Audit entity type `bottle_size`, entity id the size id. Prices are scalar non-prose values and may appear in the summary.

#### Scenario: One transaction

- **WHEN** the audit write fails during a bulk price save
- **THEN** no price row and no `updated_at` changes remain

#### Scenario: Guard matrix

- **GIVEN** a visitor, an admin with no qualifying permission, an admin with only `manage-bottle-sizes`, and an admin with both keys
- **THEN** the visitor gets 401 everywhere; the admin with no qualifying permission gets 403 everywhere; the admin with only `manage-bottle-sizes` is allowed on the five size endpoints and gets 403 on both price endpoints; the admin with both keys is allowed everywhere

### Requirement: Storefront and checklist effects

No storefront or product-form code changes are needed for the new rules; the following existing behaviors MUST hold and are covered by tests: the catalog and product reads offer only enabled sizes and derive "From" prices from enabled sizes; the product form's Prices tab shows enabled sizes only but a save keeps the stored prices of disabled sizes (they round-trip in the document); the Products setup checklist's "Enabled bottle size" item is met exactly when at least one size is enabled and links here; `GET /api/v1/admin/options/bottle-sizes` keeps returning enabled sizes only and also accepts `manage-bottle-sizes`. Public pages reflect size changes subject to the documented cache behavior of the shared-cached pages.

## API and data contract notes

- Handlers: `server/api/v1/admin/bottle-sizes/` (`index.get.ts`, `index.post.ts`, `[id].delete.ts`, `[id]/enable.post.ts`, `[id]/disable.post.ts`, `[id]/prices.get.ts`, `[id]/prices.put.ts`); services `admin-bottle-sizes.service.ts`; repository `admin-bottle-sizes.repository.ts`; shared Zod schemas in `shared/schemas/admin-bottle-sizes.ts` (reuse `admin-list` page size and the product price rule). The publish path in `admin-products.service.ts` gains the shared lock on enabled sizes.
- New `DomainError` codes: `duplicate_size`, `prices_incomplete` (`in_use` and `invalid_transition` already exist).
- Migration (reviewed per ADR-0007, `just db-generate admin-bottle-sizes`): index on `perfume_size_prices(bottle_size_id)` (the primary key leads with `perfume_id`) and on `order_items(bottle_size_id)`, for coverage counts and the usage check. No new columns or tables; `bottle_sizes` already has the unique `size_ml` index and the positive check. The 1 to 1000 range is enforced by Zod.
- Vue Query: feature composable `useAdminBottleSizes` (list, panel, mutations); `$fetch` only inside query and mutation functions; list and panel state live in the URL, not Pinia. Mutations invalidate the list, the panel, `prerequisites` and the enabled-sizes options queries.
- Components in `components/admin/`: `BottleSizeFormDialog`, `BottleSizeRowActions`, `BottleSizePricePanel`; the list reuses `AdminPageHeader`, `AdminEmptyState` and the server-driven `DataTable`. The placeholder page file is replaced.
- i18n: all new strings under `admin.bottleSizes.*` (and shared `admin.table.*`); the Persian wording is drafted and unapproved.

## Out of scope

- Editing `size_ml`; reordering sizes; a custom display label; per-size images or descriptions.
- Changing prices of an **enabled** size in bulk, percentage or rule-based repricing, import/export of prices, price history.
- Clearing a price in the panel; removing a perfume from a size.
- Sale or compare-at prices, scheduled markdown (forbidden in v1).
- Stock, availability counts or reservations per size (forbidden).
- Cart, checkout and storefront behavior for disabled sizes (owned by `cart`, `orders`, `catalog-browsing`).
- A "stage and enable in one step" shortcut; bulk enable/disable.

## Verification and acceptance

- **Integration (PostgreSQL, API seam):** CRUD and transitions; `409 duplicate_size` (including a concurrent create), `409 in_use` with and without a concurrent price or order line, `409 invalid_transition` for each wrong-state call, `422 prices_incomplete` for a published-unavailable perfume, drafts and archived not blocking, bulk upsert (validation, overwrite, unknown perfume, enabled size, 100-entry cap), `updated_at` bump and the resulting `stale_version` on a stale product save, the publish/enable race with two concurrent transactions, audit events with from/to prices, transaction rollback when the audit write fails, coverage and usage counts, the permission matrix including the both-keys price endpoints, and the seeded-database list.
- **Regression:** a product-form save keeps the stored price of a disabled size; the checklist item flips with the last enable/disable; catalog reads ignore disabled sizes.
- **Guard matrix:** extend `admin-guard-matrix` with every new handler (the file check fails when a handler is missing from the table).
- **Component/E2E (Playwright, axe; fa RTL, en LTR; light and dark; mobile and desktop):** list URL state and past-the-end page, create dialog and field errors, enable disabled with tooltip, enable success, disable confirm (including the last-size wording), delete disabled with tooltip and delete success, empty state, price panel (scope switch, entry, save, leave guard, per-row error, empty "every perfume priced" state, forbidden alert without the price key), loading and error states.
- **Walkthrough:** extend the fresh-database walkthrough: stage a size, price the published perfume, enable, see the size in the product form and the storefront.

## Constitution check

- **I. Minimal first:** one list, one create dialog, one bulk price panel, seven handlers; no editing, reordering, price import or repricing tools.
- **VI. Accessible, surface-aware UI:** stock shadcn Table, Dialog, AlertDialog, DropdownMenu, Tooltip, InputGroup; each price input is labelled with its perfume; tooltip text is duplicated as the disabled control's accessible description; status is never colour alone; RTL-safe logical classes.
- **VII. Security:** server-authoritative permissions (the price endpoints need both keys), Zod at the boundary, CSRF guard, audited mutations in the same transaction, no client-trusted prices or sizes.
- **IX/X/XI:** repositories/services/handlers layering; Vue Query via feature composables; money as integer Toman.
- **Inventory rule (AGENTS.md):** no stock tracking; enabling or disabling a size is a catalog flag only.

## Assumptions (owner may change)

- Confirmed by the owner (decision log): bulk panel on the Bottle sizes page for price entry; delete allowed only while a size is never used; disabling the last enabled size is allowed with a warning.
- Inferred, not yet confirmed: `size_ml` immutable; range 1 to 1000; a delete additionally requires the size to be disabled; no search box; the panel is for disabled sizes only; the price panel needs `manage-product-prices` as well as `manage-bottle-sizes`; bulk saving bumps affected perfumes' `updated_at` (so those perfumes float to the top of the Products list, which orders by `updated_at`); no confirm dialog for Enable.
- Prices entered for a staged size count as "use" for deletion (a prices row exists), so a staged size that has been bulk-priced can be disabled but not deleted.
- Persian copy for `admin.bottleSizes.*` is drafted and unapproved.

## Open items and hand-offs

- Owner copy approval for the new `admin.*` strings (joins the existing copy-approval item).
- Whether deleting a never-enabled size should also clear its unpublished price rows (today it cannot be deleted once any price row exists).
- Whether the Products list should stop treating a bulk size-price save as an "update" for ordering (it uses `updated_at`).
