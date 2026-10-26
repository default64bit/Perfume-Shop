# Admin catalog slice: build plan and test plan

Status: planning artifact for map #71 (final task). Implementation is a separate step. Specs: `.specs/admin-shell` (amended), `admin-products`, `admin-taxonomy`, `admin-media`, `admin-setup-checklist`. Decision record: `.specs/decision-log.md` ("Admin catalog slice").

## Constitution check

Minimal first (one document API, one page for create and edit, one dialog per taxonomy record, one checklist component); security (server-authoritative permissions, validation at every boundary, audited mutations, CSRF kept); accessible, surface-aware UI (stock admin tokens, shadcn primitives); layering (repositories, services, thin handlers); Vue Query for server state; money as integer Toman; no stock tracking. No principle is waived except the owner-approved placeholder carve-out recorded in `admin-shell`.

## Assumptions and dependencies

- Perfume, taxonomy and media tables already exist (`server/database/schema/catalog.ts`); every table starts empty in all environments (seeds create none).
- Three reviewed migrations are required (ADR-0007, `just db-generate <name>`, inspect SQL, commit): `perfumes(updated_at DESC, id DESC)` index; unique `lower(btrim(name_en))` on `brands`, `scent_notes`, `occasions`; `media_objects.purpose` and `uploaded_by_user_id`.
- `sharp` must be declared in `package.json` with the lockfile updated in the same change.
- No admin handlers, audit writer, shared S3 client, catalog repositories or `db.transaction` usage exist yet (research `docs/research/admin-foundations.md`); they are part of the foundation tasks below.
- Where the research and the repo disagree, the repo wins: a storefront search normalizer **does** exist (`shared/utils/search-normalize.ts`, `server/repositories/search.repository.ts`) and must be reused. `search_text` has no writer yet; the product and taxonomy writers added here are the first.

## Build tasks (small, ordered; each ends green on typecheck, lint and its tests)

| # | Task | Depends on | Spec |
|---|---|---|---|
| 1 | Placeholder pages for all 17 destinations, new icons, `AdminPlaceholderPage`; update nav tests (every nav item has a page; permission gating) and the shell e2e "Shell with placeholders" | none | admin-shell |
| 2 | Foundations: audit-event writer (repository plus service helper taking a transaction), `requireAnyPermission`, `DomainError` codes (`in_use`, `duplicate_name`, `forbidden_section`, `slug_taken`, `invalid_transition`, `stale_version`, `publication_invalid`, `media_invalid`), shared Zod helpers for pagination/search query, transaction helper for services; make the admin-guard architecture test accept `requireAnyPermission` | none | admin-products, admin-taxonomy |
| 3 | Server-driven `DataTable` (`manualPagination`, `rowCount`), Previous/Next-only pagination, `admin.table.*` i18n, component tests (also removes the broken `applications.*` keys) | none | admin-products |
| 4 | Brands end to end: unique-name migration, repository, service (transaction, `search_text`, audit, `in_use`), API plus options endpoint, list page, `BrandFormDialog` (image slot stubbed until task 8) | 2, 3 | admin-taxonomy |
| 5 | Scent notes end to end (same pattern as 4, including renaming rebuilds referencing perfumes' `search_text`) | 4 | admin-taxonomy |
| 6 | Occasions end to end (no image, no icon) | 4 | admin-taxonomy |
| 7 | Media server: `media_objects` migration, `sharp` dependency, CSRF allowlist, shared S3 client, upload handler (validation, processing, staging), admin file preview endpoint, promotion helper, attach check | 2 | admin-media |
| 8 | `AdminImageField` component; wire brand and scent-note dialogs to it | 4, 5, 7 | admin-media |
| 9 | `media-gc` one-shot job and `just media-gc`, with integration tests | 7 | admin-media |
| 10 | `evaluatePublicationReadiness` and the shared product Zod schemas in `shared/` (truth-table tests) | none | admin-products |
| 11 | Products read side: list repository and endpoint (`updated_at` index migration), document `GET` | 2, 10 | admin-products |
| 12 | Products write side: `POST` and `PUT` (section permissions, draft vs publication validation, slug rules and history, images, `search_text`, audit, `expectedUpdatedAt`) | 7, 10, 11 | admin-products |
| 13 | Products state actions: publish (with media promotion), archive, restore, availability | 12 | admin-products |
| 14 | Prerequisites endpoint, `shared/` prerequisite map, `AdminSetupChecklist`, empty-state illustration | 4, 5, 6 | admin-setup-checklist |
| 15 | Products list page (toolbar, URL state, states, row actions, empty state) | 3, 11, 13, 14 | admin-products |
| 16 | Product page (tabs, cards, pickers with inline create dialogs, detail rows, prices, images) | 4, 5, 6, 8, 12, 13 | admin-products |
| 17 | Verification pass: Playwright and axe matrix (fa/en, light/dark, mobile/desktop), guard matrix, full integration suite, fresh-database walkthrough | all | all |

Tasks 1, 2, 3, 7 and 10 can run in parallel; tasks 4 to 6 share the pattern set by 4 and run sequentially or after 4 lands.

## Test plan (summary; details in each spec's Verification section)

- **Unit:** `evaluatePublicationReadiness` truth table; query-string and document schemas; slug generation and format; prerequisite map; nav-has-a-page and permission-key tests.
- **Integration (PostgreSQL):** every endpoint for success, validation (`400 validation_failed` with `fieldErrors`), every business code, permission denial including section permissions and the options endpoints; transaction rollback when the audit write fails; `search_text` rebuild (including referencing perfumes on rename); slug history; lifecycle transitions; `stale_version`; primary-image invariant; media attach check; `media-gc` respects order-line references; rate limit.
- **Security:** CSRF allowlist is exact (other `/api/v1` routes still reject non-JSON with 415; cross-origin upload is 403); upload spoofing; draft images are not publicly reachable.
- **Component/E2E:** per-page scenarios from the specs in `fa` (RTL) and `en` (LTR), light and dark, mobile and desktop, with axe: placeholder pages, list URL-state round trip, empty state with illustration and checklist, dialog flows (list, checklist, picker), tabs with dots, publish rejection feedback, read-only admin, archive/restore.
- **Fresh-database walkthrough (acceptance):** from an empty database, an admin creates a brand, a scent note and an occasion from the checklist, then creates, prices, images and publishes a perfume, and sees it in the Products list; the storefront shows it only after publication.
- **Not claimed verified until actually run:** RustFS promotion against the pinned build; Docker image carrying `sharp` binaries.

## Intentional deviations recorded

- "Products" label versus glossary "perfume" (owner decision).
- Placeholder pages versus the earlier "no premature pages" rule (owner decision).
- `Previous/Next` replaces the numbered pagination of the existing `DataTablePagination` (matches the AGENTS.md admin-table rule).

## Open items (not blocking the build)

Persian copy approval for all new `admin.*` strings; the empty-state illustration asset; prices for newly staged bottle sizes (resolved in `admin-bottle-sizes`); a possible second checklist entry (shop-settings setup warning); scheduling of `media-gc`.

## Verification status (final slice ticket)

Verified by running it:

- **Fresh-database walkthrough:** `tests/integration/admin-catalog-walkthrough.test.ts` runs on a throwaway migrated database with no rows: the checklist starts with every item unmet; a brand, a scent note, an occasion and an enabled size are created; a draft is created, completed (classification, price, staged image) and published; it appears in the Products list; the storefront search finds it only after publication; the audit trail holds the whole sequence. `tests/e2e/admin-catalog-walkthrough.spec.ts` drives the same story through the browser against the shared development database (unique names, because that database is not empty), including a refused publish, publish, list, storefront and archive.
- **Playwright and axe matrix:** `tests/e2e/admin-catalog-matrix.spec.ts` loads the four lists, their four empty states, the new-product page and the edit page in fa (RTL) and en (LTR), light and dark, desktop and mobile (8 runs): no axe violations (colour contrast is excluded, as in the suite's other axe checks), the right `dir`, `lang` and scheme, and no horizontal page scroll. It found and fixed three shell problems: a nested `<main>`, sidebar content outside any landmark, and the brand filter's accessible name not containing its visible text.
- **Guard matrix:** `tests/e2e/admin-guard-matrix.spec.ts` calls every admin endpoint as a visitor (401), as an admin with no qualifying permission (403), and as an admin holding exactly one qualifying permission (allowed only where it qualifies), including the options endpoints, the three upload purposes and the product state actions. A file check fails when a handler is missing from the table. Section permissions on a save and `forbidden_section` are covered in `admin-product-document.test.ts` and `admin-product-images.spec.ts`.

Not verified, and not claimed:

- **RustFS promotion on the pinned build.** No test has uploaded to, copied within, or deleted from a real RustFS: this environment's S3 identity is not provisioned (it answers 403) and it was deliberately not provisioned here. Staging, promotion and discard are exercised against the in-memory `ObjectStorage` double only, and the browser walkthrough attaches its image with a database row.
- **`sharp` in the runtime image.** `sharp` loads and encodes in the running development container (same `node:24-bookworm-slim` base) and imports from a locally built `.output/server` on the host's Node 22. The `runtime` stage of the production `Dockerfile` was not built, so its copy of the traced native binaries is untested.

## Verification status: Bottle sizes (final ticket of #99)

Spec: `.specs/admin-bottle-sizes/spec.md`. Verified by running it:

- **API-seam integration (PostgreSQL, throwaway migrated databases):** `tests/integration/admin-bottle-sizes.test.ts` covers create (duplicate, concurrent duplicate), list (order, coverage, usage, `enabledCount`, paging), enable (blocked by a published-unavailable perfume, drafts and archived not blocking, re-enable, wrong-state and unknown), disable (last size allowed, prices kept), delete (never-used only; price row and order line both block; a price added at the same moment is waited for), and the price panel (ordering, scopes, paging, bulk upsert, only changed prices written and audited with old and new values, `updated_at` bump, unknown perfume, enabled size, rollback when the audit write fails, `stale_version` on a product form opened earlier). The two directions of the publish/enable race are tested with held transactions; removing the publish-side lock makes the test fail (checked by hand).
- **Regression:** a product-form save keeps the stored price of a disabled size; the storefront "From" price comes from enabled sizes only and a perfume left with none is not shown; the Products checklist item ticks and unticks with the last enabled size.
- **Fresh-database walkthrough:** `tests/integration/admin-catalog-walkthrough.test.ts` now continues past publication: stage a size, enable refused, price it in the panel, enable, see it in the product form and the storefront price, disable, and the audit trail has the whole sequence. `tests/e2e/admin-catalog-walkthrough.spec.ts` drives the same chapter through the browser.
- **Guard matrix:** every new handler has a row (`tests/e2e/admin-guard-matrix.spec.ts`); the two price endpoints need both keys, so no single permission qualifies, and a separate check shows an admin with both keys gets past the guard.
- **Playwright and axe matrix:** `tests/e2e/admin-catalog-matrix.spec.ts` now also loads the Bottle sizes list and empty state, the create dialog, the Disable confirmation and the price panel, in fa (RTL) and en (LTR), light and dark, desktop and mobile (8 runs): no axe violations (colour contrast excluded, as elsewhere), right `dir`, `lang` and scheme, no horizontal scroll. It found and fixed one problem: the price panel's table footer overflowed the screen on a phone.
- **Browser behaviour:** `tests/e2e/admin-bottle-sizes.spec.ts` (list, stage, duplicate and invalid size, Enable blocked and allowed, Disable confirm, Delete blocked and allowed, bulk pricing with the leave guard, forbidden panel, enabled-size notice, Persian page, guest 404/401).

Not verified, and not claimed:

- **The migration on the shared development database.** Every integration run applies it to a fresh database (it is two indexes), but `just db-migrate` was not run against the development database; the pages do not depend on the indexes.
- **Lighthouse and performance.** Not run for these pages.
- **`pnpm typecheck` is not clean in this environment (125 existing errors in other files, none in the Bottle sizes files).**

Observed, not changed: with **no** enabled size the "prices" publication requirement cannot be met (`publication-readiness`, "nothing to sell"), so after the last size is disabled a published perfume cannot be saved through the product form until a size is enabled again. The Disable dialog warns that shoppers cannot buy anything; it does not mention this. The owner may want the dialog to say so, or the readiness rule to treat "no enabled size" differently.

