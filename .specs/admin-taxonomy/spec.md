# admin-taxonomy

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin management of **brands, scent notes and occasions**: three list pages (`/admin/brands`, `/admin/scent-notes`, `/admin/occasions`), one create/edit dialog per record type, delete-only-while-unreferenced, the REST API, the read-only options endpoints used by pickers and filters, and the audit and search side effects. The record rules (fields, images, no archive state, delete only while zero perfumes reference it) are owned by `.specs/products/spec.md`; this spec defines the admin surface. Bottle sizes are `admin-bottle-sizes`. Image upload is `admin-media`; the checklist that links to these dialogs is `admin-setup-checklist`.

Source decisions: GitHub map #71, ticket "Brands, scent notes, occasions: admin lists, dialogs and API" (#77), with #75, #76, #81.

## Purpose

Let admins create and maintain the reusable catalog entities a perfume depends on, from the page that needs them or from their own list, with a single reusable dialog per entity.

## Terms

- **Taxonomy record**: a brand, scent note or occasion.
- **Referenced**: used by at least one perfume (draft, published or archived).
- **Create dialog**: the self-contained component (`BrandFormDialog`, `ScentNoteFormDialog`, `OccasionFormDialog`) used by the record's list page, the setup checklist and the product form pickers.

## Requirements

### Requirement: List pages

Each page (`/admin/brands`, `/admin/scent-notes`, `/admin/occasions`, gated by the record's `manage-*` key: `manage-brands`, `manage-scent-notes`, `manage-occasions`) MUST show an `AdminPageHeader`, a primary button ("New brand", "New scent note", "New occasion") that opens the create dialog, one search box, and a server-driven data table with explicit Previous/Next pagination (20 rows per page, "Showing 21–40 of 87" text, no page-size selector). Order: English name ascending (then id). Search is normalized with `normalizeSearchText` and matched against the record's names (escaped contains-match). The URL carries `q` and `page`.

Columns: image thumbnail (brands and scent notes), names (brand: English name and Persian alias; note and occasion: Persian and English), the **number of perfumes using it**, updated date, and an Actions dropdown.

- **Edit:** opens the dialog prefilled.
- **Delete:** enabled only while the perfume count is 0 (opens a confirm dialog); otherwise disabled with a tooltip "Used by N perfumes". The server still rejects a delete of a referenced record with `409 in_use` (covers races); the database also restricts it.
- **Empty state** (no records at all, no search active): the page shows only its title and one **Card** in place of everything else: no table, no search bar and no header button. The Card holds the section's menu icon (large), "No <things> yet", one line of explanation, an optional requirements list, and the primary create button below. With a search that matches nothing the table and search bar stay, with "No results" and a Clear search control.
- Loading, error (inline alert with Retry) and RTL/LTR behavior follow `admin-products`.
- **Card view** *(2026-11-03)*: each page also offers the Table | Cards switch of `admin-shell` "Table and card views": Brands as row cards, Scent notes and Occasions as stat cards, with the same columns, actions and pagination.

#### Scenario: Delete an unreferenced brand

- **GIVEN** a brand no perfume references
- **WHEN** an admin with `manage-brands` confirms Delete
- **THEN** the brand is removed, the list refreshes, and an audit event `brand.delete` exists

#### Scenario: Referenced record

- **GIVEN** a scent note used by 3 perfumes
- **THEN** its Delete action is disabled with the tooltip "Used by 3 perfumes"; a direct API delete returns `409 in_use` and the note remains editable

### Requirement: Fields, validation, uniqueness

- **Brand:** English name required; Persian alias optional; optional image with Persian and English alt text (both required once an image is set).
- **Scent note:** Persian and English names required; optional image with the same alt rule.
- **Occasion:** Persian and English names required; **no icon field in v1** (the table has no icon column; the products spec only says icons "may" be used).
- Inputs are trimmed; blank after trimming is invalid. Image fields use the shared `AdminImageField` and submit a `mediaObjectId` (`admin-media`).
- **Uniqueness:** a new migration adds a unique index on `lower(btrim(name_en))` per table (`brands`, `scent_notes`, `occasions`). A duplicate returns `409 duplicate_name` identifying the field. Persian names are not required to be unique.

#### Scenario: Duplicate English name

- **GIVEN** a brand "Dior"
- **WHEN** an admin creates "  dior "
- **THEN** the response is `409 duplicate_name` for `nameEn` and the dialog shows the field error

### Requirement: Dialog behavior

One self-contained dialog per record type handles both create and edit. Persian fields are always `dir="rtl"`, English always `dir="ltr"`, regardless of UI locale. `400 validation_failed` and `409 duplicate_name` map to field errors and the dialog stays open on any error (a toast covers network failures). Success closes the dialog, shows a toast and emits `created(id)` or `updated(id)`. There is no "discard changes?" prompt. The submit button is disabled while the request is pending. The dialog owns its own mutation; consumers only react to the emitted event (list page: refresh; checklist: invalidate the status query; product picker: select the new record).

#### Scenario: Create from a picker

- **GIVEN** the product form's Brand card and an admin holding `manage-brands`
- **WHEN** they create "Dior" in the dialog
- **THEN** the dialog emits `created(id)`, the picker lists and selects it, and the product form keeps its unsaved values

### Requirement: Admin API

All handlers are under `/api/v1/admin`, `private, no-store`, CSRF-guarded, and call the permission helper first. Validation is `400 validation_failed` with `fieldErrors`.

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /brands`, `/scent-notes`, `/occasions` | the record's `manage-*` | List with `q`, `page`; each item includes `perfumeCount` |
| `POST` the same paths | same | Create |
| `PATCH /{brands\|scent-notes\|occasions}/:id` | same | Update |
| `DELETE /{brands\|scent-notes\|occasions}/:id` | same | Delete only while unreferenced (`409 in_use` otherwise) |
| `GET /options/{brands\|scent-notes\|occasions}` | any one of `view-products`, `create-products`, `edit-products` or the record's `manage-*` | Read-only picker/filter lookup |

Options endpoints take `q`, `limit` (maximum 50) and `ids` (to resolve selected values) and return only `id`, labels and the thumbnail URL. They need a new helper `requireAnyPermission(event, keys)` next to `requirePermission` (the guard architecture test must accept it). The inline **Create** action in the product form appears only with the record's `manage-*` key.

**Side effects, in the same transaction as the mutation:**
- Create and update rebuild the record's own `search_text`; **renaming a referenced record also rebuilds `search_text` on every perfume that references it**.
- Create, update and delete each write an audit event (`brand.create|update|delete`, `scent-note.*`, `occasion.*`) with actor, entity, outcome and a safe changed-field summary (the audit-log spec requires delete; create and update are added so the trail is complete). Names are not secrets and may appear in the summary; alt text is recorded as "changed".
- Saving an image attaches the staged media (checked per `admin-media`: exists, staged, matching purpose, same admin; otherwise `422 media_invalid`) and promotes it to the public bucket.

#### Scenario: Rename a referenced scent note

- **GIVEN** a note used by 5 perfumes
- **WHEN** an admin renames it
- **THEN** in one transaction the note, its `search_text` and the five perfumes' `search_text` are updated, and Products search finds the new name immediately

#### Scenario: Picker access without manage permission

- **GIVEN** an admin holding `edit-products` but not `manage-brands`
- **THEN** `GET /options/brands` succeeds, `GET /brands` returns 403, and `/admin/brands` is the 404 page

## API and data contract notes

- Migration (`just db-generate admin-catalog`, reviewed per ADR-0007): unique indexes on `lower(btrim(name_en))` for `brands`, `scent_notes`, `occasions`. Existing rows must be checked for duplicates by the migration (the tables start empty in all environments, since seeds create none).
- New helper `requireAnyPermission`; `DomainError` codes `in_use`, `duplicate_name`.
- Repositories: `brands.repository.ts`, `scent-notes.repository.ts`, `occasions.repository.ts` (plus a shared search-text rebuild helper); services own the transactions.
- i18n under `admin.brands.*`, `admin.scentNotes.*`, `admin.occasions.*`, shared `admin.table.*`.

## Out of scope

- Archiving or soft-deleting taxonomy records (forbidden by spec); reordering; merging duplicates.
- Occasion icons; occasion images.
- Bottle size management (see `admin-bottle-sizes`).
- Public pages for brands/notes (storefront catalog specs).

## Verification and acceptance

- **Integration:** CRUD and permission matrix per record; `409 in_use` with and without a concurrent perfume reference; `409 duplicate_name` (case and whitespace variants); `search_text` rebuild on rename including referencing perfumes; audit events; options endpoints with each qualifying permission and without; image attach checks.
- **Component/E2E (fa RTL, en LTR, light/dark, mobile/desktop, axe):** list URL state, Delete disabled with tooltip, dialog field errors, dialog reuse from list, checklist and picker, empty states.

## Constitution check

- **I. Minimal first:** three small lists and one dialog each; no merge/archival machinery.
- **VI. Accessible UI:** stock Dialog/AlertDialog/DropdownMenu/Table; tooltip text duplicated as the disabled button's accessible description.
- **VII. Security:** server-authoritative permissions; the options endpoints expose labels only; every mutation audited.
- **X/XI:** repositories/services/handlers layering; Vue Query composables.

## Assumptions (owner may change)

- English names are unique case-insensitively; Persian names may repeat.
- Occasion icons are not stored in v1.
- Create and update are audited in addition to the delete the audit-log spec requires.

## Open items and hand-offs

- Persian copy for the new strings is drafted and unapproved.
- The storefront spec for brand pages (if any) must reuse `search_text` and image fields as defined here.
