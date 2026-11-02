# admin-products

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Products** destination (`/admin/products`, `/en/admin/products`; nav key and route `products`; English label "Products", Persian «محصولات»): the paginated list with search and filters, the dedicated create/edit page, the state actions (publish, archive, restore, availability), and the `/api/v1/admin/products*` API that backs them. The perfume rules themselves (lifecycle, publication validation, slugs, images, prices, availability) are owned by `.specs/products/spec.md`; this spec only says how the admin surface and API expose them. Brands, scent notes and occasions are `admin-taxonomy`; the image upload pipeline is `admin-media`; the empty-state checklist is `admin-setup-checklist`; creating many perfumes from a file is `admin-catalog-import`; the menu and placeholder pages are `admin-shell`.

Source decisions: GitHub map issue #71 and its tickets: Products list API and page behavior (#76), Product create/edit page layout (#78, prototype branch `prototype/product-form`), Product create/update/archive API (#79), Prerequisite-guidance pattern (#75), Menu activation (#74).

## Purpose

Give admins one predictable place to find, create, edit, publish, archive and restore perfumes, with the server (never the form) enforcing every product rule, and with clear guidance when the catalog is not yet ready for a first perfume.

## Terms

- **Product** (here): the admin UI label for a **perfume** (see `CONTEXT.md`). The route, key and nav label say "Products" by owner decision; domain code and the storefront keep "perfume".
- **Document**: the whole editable perfume as one JSON object (fields, ids of brand/notes/occasions, detail rows, prices, images).
- **Version**: the document's `updatedAt`, used for optimistic concurrency.
- **Section**: one tab of the form, used as the unit of permission: `basics`, `classification`, `details`, `prices`, `images`.
- **Readiness**: the list of publication requirements and whether each is met, produced by the single pure function `evaluatePublicationReadiness(document)` in `shared/`.

## Requirements

### Requirement: Products list page

`/admin/products` MUST render, for an admin holding `view-products` (page permission; others get the 404 of the admin gate), an `AdminPageHeader` titled "Products" with a primary **New product** button (visible only with `create-products`, linking to `/admin/products/new`), a toolbar, and a server-driven data table with explicit Previous/Next pagination (20 rows per page, no page-size selector, no column sorting).

Columns: primary image thumbnail (neutral placeholder when none), name, brand, status badge (`draft`/`published`/`archived`), availability badge ("Unavailable" highlighted), gender (localized, "—" when empty), updated date (active locale and calendar), and an Actions column.

- **Name cell:** the active-locale name; if missing, the other locale's name muted with "(no Persian name)" / "(no English name)"; if both are missing, "Untitled draft". It is a link to `/admin/products/:id` only for an admin with `edit-products`, plain text otherwise.
- **Default view:** all statuses, ordered by `updated_at DESC, id DESC`; archived rows are slightly dimmed.
- **Toolbar:** one search box (debounced 300 ms) and filters for status, availability, brand, gender, temperature. The brand filter is a typeahead on `GET /api/v1/admin/options/brands` (`admin-taxonomy`) and also offers "No brand". A **Clear filters** control appears when any filter or search is active.
- **URL state:** every control is reflected in query parameters `q`, `status`, `availability`, `brand` (a brand id or `none`), `gender`, `temperature`, `page`, updated with `replace`; changing any filter or search resets `page` to 1; unknown or invalid values in the URL are dropped by the client.
- **Pagination footer:** "Showing 21–40 of 87" text plus Previous and Next buttons (disabled at the ends). A `page` past the end makes the client move to the last page.
- **Small screens:** the table scrolls horizontally inside its container with the name column first; the filters wrap beneath the search box.

#### Scenario: Admin searches by Persian or English name

- **GIVEN** a perfume named «عود سلطانی» / "Sultan Oud"
- **WHEN** the admin types "sultan" or «عود» (any Yeh/Kaf variant)
- **THEN** the URL gets `q=...`, the page resets to 1, and the perfume is listed

#### Scenario: Filter to drafts without a brand

- **WHEN** the admin sets status to Draft and brand to "No brand"
- **THEN** only draft perfumes with no brand are listed and the URL reads `?status=draft&brand=none`

#### Scenario: Page past the end

- **GIVEN** 45 perfumes and the URL `?page=9`
- **THEN** the API answers 200 with empty `items` and `total: 45`, and the client moves to page 3

#### Scenario: Loading, no results, error

- **WHEN** the first load is in flight **THEN** skeleton rows show; while paging or filtering the previous rows stay visible (dimmed)
- **WHEN** filters or search are active and zero rows match **THEN** "No products match" with a Clear filters button shows
- **WHEN** the request fails **THEN** an inline alert with Retry shows in the page region; a 401 uses the shell's session-ended dialog

#### Scenario: Admin without create permission

- **GIVEN** an admin holding `view-products` only
- **THEN** there is no New product button, the name is plain text, and the Actions column is absent

### Requirement: Empty state with setup checklist

When there are **zero perfumes and no search or filter is active**, the list region MUST show, in this order: an **illustration**, the text "No products yet", the **setup checklist** defined in `.specs/admin-setup-checklist/spec.md`, and the **New product** button (never disabled by the checklist). The illustration is an inline SVG component on stock admin tokens (no admin Figma frame exists; the owner may supply an asset later). If the checklist status request fails, the page falls back to the illustration, the plain text, New product and a Retry link. The empty state also carries one plain secondary line under the New product button, "Or import a catalog from a file", linking to the Import page. It is shown only to an admin holding `import-catalog`, only in this zero-perfumes state, and is never a checklist item (`.specs/admin-catalog-import/spec.md`).

#### Scenario: Fresh database

- **GIVEN** no brands, scent notes, occasions or perfumes exist and the admin may create all of them
- **WHEN** the admin opens Products
- **THEN** they see the illustration, "No products yet", a checklist with Brand, Scent note and Occasion unmet (each actionable) and Enabled bottle size met, and a New product button

### Requirement: Row actions

The Actions column is a dropdown with a labelled trigger ("Actions"), shown only when the admin may perform at least one action:

- **Edit** (`edit-products`): navigates to `/admin/products/:id`.
- **Archive** (`archive-products`; draft and published rows): opens a confirm dialog stating that the perfume leaves the shop while order history is kept.
- **Restore** (`archive-products`; archived rows): moves the perfume to **draft**; republishing then runs the full publication validation.

There is no hard delete in v1 (perfumes are archive-only). Actions call the state endpoints below and refresh the list; a failure shows an error toast.

#### Scenario: Archive a published perfume

- **WHEN** an admin with `archive-products` confirms Archive on a published row
- **THEN** the row becomes archived (dimmed), it disappears from public catalog, search and sitemaps, and an audit event `product.archive` exists

### Requirement: Product page (create and edit)

One dedicated page serves both modes: `/admin/products/new` (create, `create-products`) and `/admin/products/:id` (edit, `edit-products`; an admin with only `view-products` MAY open it read-only, every field disabled and no action buttons). There is no dialog for products.

Layout (owner-chosen "Variant B (tabs)", prototype on branch `prototype/product-form`): a single column of maximum width `3xl`. Header: title ("New product" or the English name), status badge and the action buttons. Below it a readiness line "N of 10 publication requirements met". A tab list spanning the full content width, with tabs **Basics, Classification, Detail rows, Prices, Images**, each marked with a dot while it still has unmet requirements. Basics, Detail rows, Prices and Images each render inside one Card; Classification renders five separate stacked Cards.

- **Basics:** Persian name and English name side by side; Persian description and English description side by side (plain text, line breaks preserved); URL slug below (generated from the English name until the admin edits it; helper text shows `/shop/<slug>`). Persian inputs are always `dir="rtl"`, English always `dir="ltr"`.
- **Classification (stacked Cards, each with its icon and a one-line hint):** Brand (store icon, one), Scent notes (flower, at least one), Occasions (calendar-event, at least one), Gender (gender-bigender: women, men, both), Temperature (thermometer: cold, warm). Brand, note and occasion pickers list existing records as toggle chips; when empty they say "No brands yet" etc. Each picker has an inline **New brand / scent note / occasion** button that opens the shared create dialog from `admin-taxonomy` (shown only with the matching `manage-*` permission) and selects the created record immediately.
- **Detail rows (optional):** each row is a bordered block with move up, move down and remove; every field has a visible label above its input; Persian and English fields are side by side (label fa | label en, then value fa | value en).
- **Prices:** one field per enabled bottle size, stacked, labelled "<n> ml", each an input group with a "Toman" end addon; integer Toman only.
- **Images:** compact rows built from the shared `AdminImageField` (`admin-media`): 64 px preview, file name, type and size beside the preview, **Select file / Replace file**, primary star, move earlier/later, remove; Persian and English alt text side by side below each row; maximum 10 with a counter.
- **Actions:** **Save draft** (create and update), **Publish** (or "Save and keep published" when already published), **Archive** (edit mode, draft or published), **Restore as draft** (archived), and the **Available / Unavailable** switch (edit mode, published only). Buttons the actor may not use are hidden; sections the actor may not edit are read-only.
- **Feedback:** a failed publish shows the server's `missing` keys by marking the tabs and the field-level errors; a successful save shows a toast. After create the page navigates to `/admin/products/:id`.

The checklist is **never** shown on this page; each picker handles its own empty case. Layout details (spacing, copy) may be refined later by the owner without a spec change.

#### Scenario: Create a draft with only a name

- **WHEN** an admin with `create-products` enters only an English name and presses Save draft
- **THEN** a draft is created with a generated slug, the page navigates to its edit URL, and the readiness line shows the remaining requirements

#### Scenario: Create a brand from the picker

- **GIVEN** no brands exist and the admin holds `create-products` and `manage-brands`
- **WHEN** they press "New brand" in the Brand card, create "Dior" and confirm
- **THEN** the dialog closes, "Dior" is listed and selected, and no form data was lost

#### Scenario: Picker without manage permission

- **GIVEN** the admin lacks `manage-brands` and no brand exists
- **THEN** the Brand card shows "No brands yet" and no create button

#### Scenario: Publish rejected

- **WHEN** an admin publishes a draft that lacks prices and an image
- **THEN** the server answers `422 publication_invalid` with `missing: ["prices","images"]`; the Prices and Images tabs show their dots, the perfume stays a draft, and nothing is saved

#### Scenario: Read-only admin

- **GIVEN** an admin holding `view-products` only
- **THEN** the edit page renders every field disabled with no Save, Publish or Archive buttons

### Requirement: Products API

All handlers live under `/api/v1/admin/products`, are `private, no-store`, covered by the global CSRF guard, and call `requirePermission(event, key)` first. Bodies and queries are validated with Zod at the boundary; validation failures are `400 validation_failed` with `fieldErrors` keyed by field path. Business failures use the codes below. Data access is in repositories, rules in services; handlers only validate, authorize and translate.

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /api/v1/admin/products` | `view-products` | Paginated list (below) |
| `GET /api/v1/admin/products/:id` | `view-products` | The document |
| `POST /api/v1/admin/products` | `create-products` (+ section permissions) | Create a draft from a document |
| `PUT /api/v1/admin/products/:id` | `edit-products` (+ section permissions) | Full-document save |
| `POST /api/v1/admin/products/:id/publish` | `publish-products` | draft → published |
| `POST /api/v1/admin/products/:id/archive` | `archive-products` | draft or published → archived |
| `POST /api/v1/admin/products/:id/restore` | `archive-products` | archived → draft |
| `POST /api/v1/admin/products/:id/availability` | `manage-product-availability` | Set `available` on a published perfume |
| `GET /api/v1/admin/prerequisites?record=products` | `view-products` | Checklist status (`admin-setup-checklist`) |

**List** (`GET`): query `q`, `status`, `availability`, `brand` (uuid or `none`), `gender`, `temperature`, `page` (default 1; fixed page size 20). One value each; literal gender matching (`both` is not folded into women or men); invalid values are `400 validation_failed`. Order `updated_at DESC, id DESC`, backed by an index on `perfumes(updated_at DESC, id DESC)` (new migration). `q` is normalized with `normalizeSearchText` (shared) and matched as an escaped contains-match (`containsPattern`) against `perfumes.search_text` **or** the slug; there is no minimum length. `search_text` also contains note and occasion labels, so results are a slight superset of the names/brand/slug the owner listed. Response: `{ items, total, page, pageSize }`; each item: `id`, `slug`, `name {fa,en}`, `brand {id,nameEn,nameFa}|null`, `primaryImage {url,width,height,altFa,altEn}|null`, `status`, `availability`, `gender`, `updatedAt`. A page past the end returns 200 with empty `items` and the real `total`.

**Document** (`GET/POST/PUT` body and response): `nameFa`, `nameEn`, `descriptionFa`, `descriptionEn`, `slug`, `brandId`, `noteIds[]`, `occasionIds[]`, `gender`, `temperature`, `detailRows[{labelFa,valueFa,labelEn,valueEn}]` (ordered), `prices` (map of enabled-size id to integer Toman), `images[{mediaObjectId,altFa,altEn}]` (ordered) plus `primaryMediaObjectId`. The `GET` response adds: selected brand/note/occasion objects (id and labels), all enabled sizes with their prices, images with `previewUrl` (public URL, or `GET /api/v1/admin/media/:id/file` while private), `status`, `availability`, `updatedAt` (the version), `readiness`, and `editableSections` (the sections the actor may change).

**Section permissions.** The server compares the incoming document with the stored one; each changed section needs its permission: basics, classification and detail rows = `create-products` (create) or `edit-products` (update); prices = `manage-product-prices`; images = `manage-product-images`. A change to a section the actor may not edit returns `403 forbidden_section` naming the sections; nothing is saved. Unchanged sections need no permission.

**Validation boundary.**
- *Draft save* (create, or update while `draft`/`archived`): every field is optional, but whatever is sent MUST be valid: trimmed text; ids that exist (brand, notes, occasions, media); slug format; positive integer-Toman prices for known bottle sizes; detail rows complete in both languages (the table forbids blank row values). Failure: `400 validation_failed`.
- *Publish, and any save of an already-published perfume*: the full publication rules of `.specs/products/spec.md` run inside the transaction. Failure: `422 publication_invalid` with `fieldErrors` and `missing`, a list of stable keys from `names`, `descriptions`, `slug`, `brand`, `notes`, `occasions`, `attributes`, `rows`, `prices`, `images`; nothing changes.
- Referenced ids MUST exist and be in a state the spec allows (today every existing brand, note and occasion is allowed because they have no archive state); the server never trusts the client's selection list.

**Slug.** Generated from the English name when the slug is empty and a name exists; otherwise empty for a draft. Format `^[a-z0-9]+(-[a-z0-9]+)*$`, at most 120 characters. A slug equal to any current or historical slug is `409 slug_taken`. A slug change keeps the old slug as a permanent redirect only once the perfume has been published at least once; before that the old slug row is deleted so abandoned draft slugs are reusable. Changing the English name never changes an existing slug.

**Images.** At most 10; new media MUST be staged, purpose `product`, uploaded by the same admin (`422 media_invalid` otherwise, see `admin-media`); exactly one primary whenever images exist (the first when none is given); positions are rewritten in saved order; alt text is required only for publication; a published perfume MUST keep at least one image, so removing the last one in a save fails with `422 publication_invalid`. Removed images are only detached (`media-gc` deletes later). Media is promoted to the public bucket at publish, or on attach when the perfume is already published.

**Lifecycle.** Allowed transitions are exactly: draft → published, draft → archived, published → archived, archived → draft. Anything else is `409 invalid_transition`. There is no unpublish. `publishedAt` is set on the first publish only and kept afterwards (including after restore and re-publish). Availability can be changed only while published (`409 invalid_transition` otherwise). Product writes never create stock, reservations or stock movements.

**Concurrency.** `PUT` and every state action REQUIRE `expectedUpdatedAt` (the document version); a mismatch returns `409 stale_version` with the current document. Create has no idempotency key (the UI disables the button while pending; a given slug cannot be duplicated).

**Transaction, search text, audit.** Each mutation is one database transaction covering the perfume row, all child rows (notes, occasions, detail rows, prices, images), the `search_text` rebuild (fa and en names, brand names, note labels, occasion labels, via `normalizeSearchText`) and one audit event: `product.create`, `product.update`, `product.publish`, `product.archive`, `product.restore`, `product.availability`. The summary lists changed sections and fields; old and new values appear only for scalar non-prose fields (status, availability, slug, brand, gender, temperature, prices); names, descriptions, alt text and detail rows are recorded as "changed" without their text. Recording denied attempts follows the audit-log spec's convention and is not specified here.

**Shared readiness.** `evaluatePublicationReadiness(document)` in `shared/` returns the ordered requirement list used by both the server (authoritative) and the form (live checklist): names, descriptions, slug, brand, notes, occasions, gender and temperature, detail rows complete, price for every enabled size, at least one image with Persian and English alt text. The UI MUST NOT enforce anything the server does not.

#### Scenario: Section permission

- **GIVEN** an admin with `edit-products` but not `manage-product-prices`
- **WHEN** they save a document that changes a price
- **THEN** the response is `403 forbidden_section` with `sections: ["prices"]` and nothing is saved; saving the same document without the price change succeeds

#### Scenario: Stale save

- **GIVEN** two admins load the same perfume and the first saves
- **WHEN** the second saves with the old `expectedUpdatedAt`
- **THEN** the response is `409 stale_version` with the current document and nothing is overwritten

#### Scenario: Unknown reference

- **WHEN** a request sends a `brandId` that does not exist
- **THEN** the response is `400 validation_failed` with a `brandId` field error, even though the form never offers it

#### Scenario: Slug already used

- **GIVEN** another perfume once used the slug `oud-royal`
- **WHEN** an admin sets that slug
- **THEN** the response is `409 slug_taken` and the canonical route is unchanged

#### Scenario: Slug change after first publication

- **GIVEN** a perfume published once, then archived and restored
- **WHEN** an admin changes its slug
- **THEN** the old slug remains as a permanent redirect

#### Scenario: Invalid transition

- **WHEN** an admin calls archive on an archived perfume, or availability on a draft
- **THEN** the response is `409 invalid_transition`

#### Scenario: Last image of a published perfume

- **WHEN** a save would leave a published perfume with zero images
- **THEN** the response is `422 publication_invalid` with `missing: ["images"]` and the images are unchanged

#### Scenario: One transaction

- **WHEN** the audit write fails
- **THEN** the whole mutation, including child rows and `search_text`, is rolled back

### Requirement: Analytics strip

**Products list** (`view-products`): Published, Draft and Unavailable (now), and Perfumes with no sales (90-day rule; needs `view-orders`). **Product edit** (strip key `product`): Bottles sold with a sparkline and Net sales from this perfume (last 30 days; both need `view-orders`), Favorites (now) and Average ranking with its count (all time).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API and data contract notes

- Handler files live under `server/api/v1/admin/products/`; services `server/services/admin-products.service.ts` (and helpers), repositories `server/repositories/admin-products.repository.ts`; shared Zod schemas and `evaluatePublicationReadiness` in `shared/`.
- Migration (reviewed per ADR-0007, `just db-generate admin-catalog`): index `perfumes_updated_idx` on `(updated_at DESC, id DESC)`. (Other migrations of this slice are in `admin-taxonomy` and `admin-media`.)
- Error body follows `server/utils/api-error.ts` (`{ statusCode, statusMessage, data: { code, fieldErrors? } }`); `DomainError` carries the business codes. New codes: `forbidden_section`, `slug_taken`, `invalid_transition`, `stale_version`, `publication_invalid`, `media_invalid`.
- Vue Query: feature composables `useAdminProducts`, `useAdminProduct`, and mutations; `$fetch` only inside query/mutation functions; list state lives in the URL, not Pinia.
- i18n: all new strings under `admin.products.*` and `admin.table.*`; Persian wording drafted and unapproved.

## Out of scope

- Hard delete of perfumes; bulk actions; sortable column headers; a page-size selector.
- Bottle size management and size/price activation across perfumes (see `admin-bottle-sizes`).
- Brand, note and occasion management (see `admin-taxonomy`); the upload pipeline (see `admin-media`).
- Per-image focal points, variants and responsive crops (storefront concern).
- Review, order and ranking behavior of perfumes.

## Verification and acceptance

- **Server (integration, PostgreSQL):** every endpoint for success, validation, each business code, each permission (including section permissions and demotion), transaction rollback on audit failure, `search_text` rebuild, slug history rules, lifecycle transitions, `stale_version`, publication rules, primary-image invariant.
- **Unit:** `evaluatePublicationReadiness` truth table; query-string schemas; slug generation.
- **Component/E2E (Playwright, axe, fa RTL and en LTR, light and dark, mobile and desktop):** list URL-state round trip, empty state with illustration + checklist, no-results and error states, Previous/Next, tabs with dots, inline brand create, publish rejection feedback, read-only admin, archive/restore flow.
- **Guard test:** the admin-guard architecture test now covers real handlers (each file calls `requirePermission(`).

## Constitution check

- **I. Minimal first:** one document API and one page for create and edit; no bulk actions, no page-size selector.
- **VI. Accessible, surface-aware UI:** stock shadcn primitives (Tabs, Card, InputGroup, DropdownMenu, AlertDialog, Dialog); labelled controls; keyboard-operable reorder; RTL-safe logical classes.
- **VII. Security:** server-authoritative permissions per section and action, Zod at the boundary, CSRF guard, audited mutations in the same transaction, no client-trusted ids or prices.
- **IX/X/XI:** repositories/services/handlers layering; Vue Query via feature composables; money as integer Toman.
- **Inventory rule (AGENTS.md):** no stock tracking; availability is a catalog flag only.

## Assumptions (owner may change)

- The glossary term "Perfume" (avoid "product") is overridden only for the admin label "Products" and its route/key, by explicit owner decision.
- The empty-state illustration is an inline SVG placeholder until the owner supplies an asset.
- `publishedAt` is stable across re-publication, so the landing "newest" order does not change when a perfume is restored and republished.
- Draft saves reject detail rows that are incomplete, because the database forbids blank row values; the form shows field errors instead of silently dropping rows.
- The prototype layout (Variant B) is accepted "for now"; spacing and copy may change.
- Persian copy for `admin.products.*` is drafted and unapproved.

## Open items and hand-offs

- Owner copy approval for the new `admin.*` strings (join the existing copy-approval item).
- Resolved in `admin-bottle-sizes`: prices for a newly staged size are entered in bulk on the Bottle sizes price panel; this form keeps showing enabled sizes only and its saves keep the stored prices of disabled sizes.
- A review/rating of `product.*` audit actions belongs to the audit-log feature when its UI is built.
