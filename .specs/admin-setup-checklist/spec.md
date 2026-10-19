# admin-setup-checklist

## Scope

Phase: **v1**. This feature is included in the first release.

Defines the reusable **setup checklist** pattern: a non-blocking list shown in an admin list page's empty state that tells the admin which records to create first, with an action per item. v1 declares exactly one entry, **Products**. The pattern is UX guidance only; servers validate independently (`admin-products`).

Source decisions: GitHub map #71, ticket "Prerequisite-guidance pattern and empty states" (#75). Prerequisite audit: `docs/research/spec-prerequisites.md` (branch `research/spec-prerequisites`).

## Purpose

The admin panel should inform and direct the admin to what to do next, instead of presenting an empty form or table with no explanation, without ever blocking the admin from continuing.

## Terms

- **Setup checklist**: the list of prerequisites for one creatable record type.
- **Prerequisite**: one item of the checklist (for Products: Brand, Scent note, Occasion, Enabled bottle size).
- **Met**: the server says the prerequisite exists (count above zero, or at least one enabled size).

## Requirements

### Requirement: Typed prerequisite map

One typed file in `shared/` (next to `admin-nav.ts`) maps each creatable record type to its prerequisites. Each prerequisite declares a stable `key`, a translated label, the record it needs, the **permission needed to create it**, and an **action**: `{ type: 'dialog', dialogId }` (opens that record's create dialog in place) or `{ type: 'route', routeName }` (navigates). v1 has one entry:

| Record | Prerequisites (in order) | Action |
|---|---|---|
| Products | Brand | dialog: brand create (`manage-brands`) |
| | Scent note | dialog: scent-note create (`manage-scent-notes`) |
| | Occasion | dialog: occasion create (`manage-occasions`) |
| | Enabled bottle size | route: Bottle sizes page (a placeholder in this slice) |

A doc comment in the file explains how to add the next entry (for example the shop-settings checkout warning); other records are added only when their own spec states a prerequisite. The audit found none for brands, scent notes, occasions or discounts.

### Requirement: Server-computed status

`GET /api/v1/admin/prerequisites?record=products` returns `{ key, met }` per item, computed server-side from counts. It requires the page's own permission (`view-products`), so an admin never needs `manage-brands` merely to see the checklist, and it is `private, no-store`. Clients cache it with Vue Query; they never derive "met" from the taxonomy list endpoints.

### Requirement: Placement and behavior

The checklist appears **only** in the Products list empty state (zero perfumes and no search or filter active), below the illustration and the "No products yet" text and above the **New product** button. With filters active and zero rows the page shows "No products match" and Clear filters, never the checklist. The product form has **no** banner; each picker handles its own empty case (see `admin-products`). New product is never disabled by the checklist.

- All items are shown; met items are ticked; unmet items are actionable; the first unmet item's button is the primary action.
- **No permission:** an unmet item whose create permission the admin lacks is shown as plain text "Ask an admin who can manage brands" (and likewise for notes/occasions), with no link or button. It is never hidden.
- **Dialog items** open the record's create dialog **in place** (no navigation, no URL state). The dialog is the same component used by the record's list page and the product form pickers and emits `created(id)`; the checklist then invalidates the status query so the item turns met.
- **Route items** navigate to the declared route.
- **Loading:** a skeleton. **Failure:** fall back to the plain "No products yet" empty state with New product and a Retry link (never an error wall).
- The Enabled bottle size item links to the Bottle sizes page; it only appears unmet if every size is disabled.

#### Scenario: Creating the first brand from the checklist

- **GIVEN** a fresh database and an admin holding `view-products` and `manage-brands`
- **WHEN** they press the Brand item's button, create "Dior" in the dialog and confirm
- **THEN** the dialog closes in place, the Brand item is ticked, and the first unmet item's button (Scent note) becomes primary

#### Scenario: Admin who cannot create brands

- **GIVEN** an admin holding `view-products` and `create-products` only
- **THEN** the Brand item reads "Ask an admin who can manage brands" with no button, and New product still works

#### Scenario: Status request fails

- **WHEN** `GET /api/v1/admin/prerequisites` fails
- **THEN** the page shows the plain empty state with New product and Retry

#### Scenario: Filters active

- **GIVEN** zero perfumes match an active filter
- **THEN** no checklist is shown

## API and data contract notes

- Map file e.g. `shared/constants/admin-prerequisites.ts`; component `AdminSetupChecklist.vue` in `components/admin/`; server `server/api/v1/admin/prerequisites.get.ts`, service `admin-prerequisites.service.ts`.
- Dialog hosting: each consumer mounts the dialog component (`v-model:open`); there is no global dialog host or route state.

## Out of scope

- Server-side blocking based on the checklist (the server enforces the product rules itself).
- Checklists for other records until their specs state prerequisites; shop-settings warning banners.
- Dismissing or hiding the checklist; onboarding wizards.

## Verification and acceptance

- **Integration:** status endpoint for each combination of counts, permission gating, no-store.
- **Component/E2E (fa RTL, en LTR, axe):** every scenario above; keyboard activation of dialog items; skeleton and failure states.

## Constitution check

- **I. Minimal first:** one typed map, one component, one endpoint; no engine.
- **VII. Security:** the status endpoint exposes booleans only; server rules unchanged.
- **VI. Accessible UI:** ticked state is conveyed by text/icon, not colour alone.

## Assumptions (owner may change)

- The Setup checklist term and its definition are added to `CONTEXT.md`.
- Persian copy is drafted and unapproved.

## Open items and hand-offs

- The shop-settings spec's "admin-facing setup warning" for unset delivery fee/threshold is a candidate second entry.
