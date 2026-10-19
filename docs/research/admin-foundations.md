# Admin foundations: what exists for tables, uploads, API guards and audit

Research for GitHub issue #72 (child of map #71). Facts only: no recommendations, no decisions. Every claim cites a file and line in the repository at the commit this branch was cut from (`1e1d743`). "Absent" means a search of the repo found nothing; the search patterns used are noted where the absence matters.

Sources read first, as the issue requires: `AGENTS.md` and `.specs/admin-shell/spec.md`.

## Summary of what exists and what does not

| Area | Exists | Absent |
|---|---|---|
| Table | `ui/data-table` (TanStack Table v9 wrapper), `DataTablePagination`, `DataTableEmpty`, `ui/table`, `ui/pagination` | Any page that uses them; any server-driven (manual) pagination/filter/search wiring; loading and error states; a search input component |
| Admin page chrome | `AdminPageHeader`, layout, sidebar, top bar, breadcrumbs, 401 dialog, 403 alert component | Any admin feature page except the Dashboard |
| Uploads / media | S3 client dependency, buckets and policy script, `media_objects` table, public media URL plumbing | `server/api/v1/admin/**` (directory does not exist), any upload handler, multipart handling, image validation or transformation, any code that writes to S3 or `media_objects` |
| API guard | `requirePermission`, `AdminActor`, 401/403 mapping, repo guard test | Any real handler under `/api/v1/admin/**` |
| Audit | `admin_audit_events` table with append-only triggers | Any writer, repository or service that inserts into it; any reader |
| Layering | repositories and services for auth/session/site-info/catalog-menu; `parseBody` | Any repository/service that writes catalog rows; any transaction-owning service (the only `db.transaction` is in the seed) |
| Catalog schema | Tables, CHECKs, FKs, partial unique indexes, slug history table | Service-level publication rules; any code that maintains `search_text` |
| Search normaliser | Spec text only | Any normaliser function (query side or index side) |
| i18n | `admin.*` namespace, key-parity test | Any key for tables, forms, uploads or audit |
| Form / dialog | `ui/form` (vee-validate), `ui/dialog`, `ui/alert-dialog`; dialog examples | Any form built with `ui/form`; any admin form dialog |

---

## 1. Data table and `AdminPageHeader`

### 1.1 `components/ui/data-table`

Files: `app/components/ui/data-table/{DataTable.vue, DataTableEmpty.vue, DataTablePagination.vue, features.ts, index.ts}`.

Dependencies: `@tanstack/table-core ^9.3.1` and `@tanstack/vue-table ^9.2.8` (`package.json:48,50`); lockfile resolves both to 9.3.1 (`pnpm-lock.yaml:3023,3039`).

**`features.ts`** registers exactly these TanStack features (`features.ts:24-33`):
- `columnFilteringFeature`, `columnVisibilityFeature`, `rowSortingFeature`
- row models `createFilteredRowModel()` and `createSortedRowModel()` (`features.ts:28-29`), which are the client-side filter and sort row models
- `filterFns: { includesString }`, `sortFns: { alphanumeric, text }`
- a custom `columnMeta` of `{ headerless?: boolean }` (`features.ts:14-22,32`)

`rowPaginationFeature` is **not** registered, and no paginated row model is created. There is no pagination state, `manualPagination`, `pageCount` or `rowCount` option set anywhere in the wrapper.

**`DataTable.vue`**:
- Props: `columns`, `data`, `clickableRows?` (`DataTable.vue:14-18`). Emits `rowClick` (`:20-22`).
- Calls `useTable({ features, data, columns })` and nothing else (`:24-28`). It passes no `state`, no `onXChange` handlers, and no `manual*` flags.
- Renders `table.getRowModel().rows` (`:44-55`). Because the sorted and filtered row models are registered, whatever the table's internal state is would be applied client-side to the `data` prop. The component exposes no way to set or read filter/sort state: the `table` instance is not returned, emitted, or slotted.
- Header cells: no sort toggle or sort indicator is rendered; the header renders only `FlexRender` (`:35-42`). A column with `meta.headerless` renders an empty `<td>` (`:37-40`).
- Empty state: a named `empty` slot rendered when there are no rows (`:57`). No `loading` or `error` slot or prop exists.

**TanStack v9 capability, from the installed package (`node_modules/@tanstack/table-core@9.3.1`, type declarations):**
- `manualPagination?: boolean`, `pageCount?: number`, `rowCount?: number` exist in `dist/features/row-pagination/rowPaginationFeature.types.d.ts:24,34,38`; the doc comment at `:22` says that with `manualPagination` the table does not paginate rows itself.
- `manualFiltering?: boolean` exists in `dist/features/column-filtering/columnFilteringFeature.types.d.ts:178`.
- `manualSorting?: boolean` exists in `dist/features/row-sorting/rowSortingFeature.types.d.ts:189`.
- These options belong to features (`rowPaginationFeature`, etc.) that must be registered via `tableFeatures(...)`; of the three, `columnFilteringFeature` and `rowSortingFeature` are registered in `features.ts`, `rowPaginationFeature` is not.

In short: the current wrapper is client-side for sort and filter (row models registered, no manual flags) and has no pagination feature; TanStack itself supports manual (server-driven) pagination, filtering and sorting through the options listed above. Nothing in the repo exercises them.

**`DataTablePagination.vue`**:
- A separate component, not connected to `DataTable`. It takes `v-model:page`, `total`, `pageSize` (`:12-17`) and renders the shadcn `Pagination` (Reka UI `PaginationRoot`).
- It renders only when `total > pageSize` (`:24`).
- It renders Previous, numbered page items with `show-edges` and `sibling-count=1`, ellipses, and Next (`:26-53`), i.e. numbered pagination, not Previous/Next only.
- Its screen-reader labels use `t("applications.paginationPrevious")` and `t("applications.paginationNext")` (`:36,50`). There is no `applications` key in `i18n/locales/en.json` or `fa.json` (`grep -n applications i18n/locales/*.json` returned nothing). The i18n parity test skips directories named `ui` (`tests/unit/i18n/messages.test.ts:29`), so it does not check this file.
- Icons are `@tabler/icons-vue` chevrons with `rtl:rotate-180` (`:2,35,51`). The underlying `ui/pagination/PaginationPrevious.vue` uses `@lucide/vue` and a hard-coded English `Previous` span (`PaginationPrevious.vue:30-31`); the data-table wrapper overrides the slot.

**`DataTableEmpty.vue`**: props `title`, `description`, optional `icon` and default slots; no i18n inside (`DataTableEmpty.vue:4-26`). `ui/table/TableEmpty.vue` also exists (a `colspan` row with a centred slot).

**Use in the app:** no page or component other than the data-table folder itself references `DataTable`, `DataTablePagination` or `DataTableEmpty` (`grep -rn "DataTable\|data-table" app tests`, excluding the folder, returned nothing). There are no tests for it (`ls tests/components` has no table test). The folder was added in the commit "Add new UI components…" (`git log -- app/components/ui/data-table` → `1ddbec3`).

**Policy statements that exist about admin tables** (not code):
- `AGENTS.md` "Figma: follow the style" section: admin tables use explicit Previous and Next pagination controls, default page size 20, no page-size selector in v1; FAQ table is the exception (all entries, no pagination, drag-and-drop ordering).
- `.specs/seo-and-performance/spec.md:34` carries the same rule for admin data tables.

### 1.2 `AdminPageHeader` and its use

`app/components/admin/AdminPageHeader.vue` (ported from the removed `panel` scaffold per `.specs/admin-shell/spec.md:434-447`):
- Props (`:9`): `crumbs?: Crumb[]` (default `[]`), `title?`, `icon?: Component`, `class?`.
- Layout (`:17-42`): optional in-page `Breadcrumb` when `crumbs` is non-empty (`:19-32`); a title row with an `h1` and an `aria-hidden` icon (`:33-37`); an `actions` slot at the inline end (`:38`); a `toolbar` slot row (`:40`); then the default slot (`:41`).
- The header does not read `useAdminBreadcrumbs`. The top bar does (see `app/components/admin/AdminTopBar.vue`); the header's `crumbs` prop is for "an in-page trail" per its comment (`:7-8`).
- The header has no slot or prop for a search box, filters, or pagination; `toolbar` is a generic flex row.

Existing usage: exactly one page, the Dashboard: `app/pages/admin/index.vue:7-11` uses `<AdminPageHeader :title="t('admin.dashboard.title')">` with a muted paragraph as default slot. It passes no `icon`, `actions`, `toolbar` or `crumbs`. No other admin page exists (`app/pages/admin/` contains only `index.vue`).

Other shell pieces that exist and are relevant to pages that will be added:
- `app/pages/admin.vue:1-5`: parent page holding `definePageMeta({ middleware: "admin", layout: "admin" })`.
- `app/layouts/admin.vue`: `SidebarProvider`, `AdminSidebar`, `AdminTopBar`, `<main id="admin-main">` wrapping the slot in `<NuxtErrorBoundary>` with an inline alert and Retry button, and `AdminSessionEndedDialog`.
- `app/middleware/admin.ts:1-27`: reads `to.meta.permission` and 404s via `adminRouteAccess`.
- `app/components/admin/AdminForbiddenAlert.vue`: inline "permission lost" alert for a read that returned 403. No page uses it yet (`grep -rn AdminForbiddenAlert app tests` found only the file itself).
- `app/composables/admin/useAdminBreadcrumbs.ts:1-23` and `useAdminNav.ts`.
- `app/plugins/vue-query.ts:11-22`: one `QueryClient` whose `QueryCache`/`MutationCache` `onError` call `handleAdminFailure` (`app/utils/admin-failure.ts:14-21`): 401 from `/api/v1/admin/**` opens the session-ended store, 403 invalidates the session query and toasts for mutations. Default query options: `retry: shouldRetryRequest`, `refetchOnWindowFocus: false`; mutations `retry: false` (`:21`).

---

## 2. Uploads, S3/RustFS and `media_objects`

### 2.1 Endpoint state

- `server/api/v1/admin/` **does not exist**. `ls server/api/v1` returns `auth`, `catalog`, `public` and `[...path].ts`. There is no `uploads` route and no other admin route. `git ls-files | grep -i upload` returns nothing.
- `grep -rniE "upload|presign|mediaObject|media_object"` across `app/`, `server/`, `shared/` (excluding `.specs`, docs, lockfile, migration snapshots) finds only: the schema (`server/database/schema/{catalog,orders}.ts`), `server/repositories/catalog-menu.repository.ts` and `server/services/catalog-menu.service.ts` (reads), and `server/api/v1/catalog/menu.get.ts`.

### 2.2 S3 integration that exists in code

- Dependency: `@aws-sdk/client-s3 ^3.1149.0` (`package.json:35`). It is imported in exactly two files: `server/api/health/ready.get.ts:2` (`HeadBucketCommand` on both buckets, path-style, `ready.get.ts:20-32`) and `scripts/storage/ensure-buckets.mjs:1-6` (create buckets, put the public-read policy).
- `ready.get.ts` builds a new `S3Client` per request and destroys it (`:21-26,39`). There is no shared S3 client helper in `server/utils/`.
- Runtime config: `nuxt.config.ts:93-100` declares `runtimeConfig.s3 { endpoint, region, accessKey, secretKey, privateBucket, publicBucket }`; `nuxt.config.ts:113-115` declares `public.mediaBaseUrl`. Schema validation: `server/utils/runtime-config-schema.ts:25-32` (all non-empty, `endpoint` a URL) and `:33` (`public.mediaBaseUrl` a URL).
- `scripts/storage/ensure-buckets.mjs`: requires private and public bucket names to differ (`:21-23`); applies an anonymous `s3:GetObject`-only policy to the public bucket only (`:72-83`). It runs with RustFS root credentials in the `storage-init` job (`justfile:77-79`; `compose.yaml:194-199`).
- Compose: `rustfs` service bound to loopback (`compose.yaml:32-50`); app and worker receive the least-privilege `NUXT_S3_*` identity, not root keys (`compose.yaml:66-71,116-121`). `scripts/ops/compose-check.mjs:8,24-42` fails the check if a non-RustFS service receives root credentials.
- README states `/api/health/ready` returns 503 until the least-privilege application identity is provisioned in RustFS (`README.md:59,134`).
- Public delivery: `Caddyfile:19-30` serves `MEDIA_DOMAIN`; only `GET`/`HEAD` on `/{$NUXT_S3_PUBLIC_BUCKET}/*` is proxied to `rustfs:9000`, everything else on that host returns 404. `.env.example:57` sets `NUXT_PUBLIC_MEDIA_BASE_URL=http://127.0.0.1:9000/perfume-public`; `scripts/ops/release-lib.sh:26` requires production's value to equal `https://${MEDIA_DOMAIN}/${NUXT_S3_PUBLIC_BUCKET}`.
- CSP: `server/utils/csp.ts:109-110` adds the media origin to `img-src` and `media-src` (`server/plugins/csp.ts:21` supplies it from `public.mediaBaseUrl`).
- Reading side: `server/services/catalog-menu.service.ts:20-32` builds an image URL as `mediaBaseUrl` + `objectKey` (trailing/leading slashes trimmed). The repository joins `media_objects` for `objectKey`, `width`, `height` (`server/repositories/catalog-menu.repository.ts:39-41,59-61,100-104`) without filtering on the `bucket` column.

### 2.3 `media_objects` table (`server/database/schema/catalog.ts:24-44`)

Columns: `id` (uuidv7 PK), `bucket` (enum `private|public`, `shared/constants/database-enums.ts:19`), `object_key`, `mime_type`, `byte_size` (integer), `width`, `height` (integers, all NOT NULL), `created_at`. No `updated_at`, no status/promoted/original-filename/checksum column.

Constraints: unique `(bucket, object_key)` (`:39`); MIME in `image/jpeg|image/png|image/webp` (`:40`); `0 < byte_size <= 10485760` (`:41`); width and height > 0 (`:42`).

References to it, all `ON DELETE RESTRICT`: `brands.image_media_object_id` (`catalog.ts:54`), `scent_notes.image_media_object_id` (`:77`), `perfume_images.media_object_id` (`:226-228`), `order_items.image_media_object_id` (`orders.ts:155-157`). `occasions` has no image column (`catalog.ts:94-108`).

Related alt-text constraints: `brands_image_requires_alt` and `scent_notes_image_requires_alt` require both `image_alt_fa` and `image_alt_en` non-blank whenever the image id is set (`catalog.ts:63-66,86-89`). `perfume_images.alt_fa/alt_en` are nullable with no CHECK (`:229-230`); the products spec requires alt text "before publication" (`.specs/products/spec.md:98`).

`perfume_images`: unique `(perfume_id, media_object_id)` (`:239`), at most one primary via a partial unique index (`:240-242`), `position >= 0` (`:243`), non-unique ordering index (`:238`). No DB-level cap of 10 images per perfume.

Nothing in the repo writes to `media_objects`; only the schema tests insert rows (`tests/integration/database/schema.test.ts` `newMedia` helper, used e.g. at `:254-258`).

### 2.4 Request-path constraints relevant to an upload route

- The CSRF guard (`server/middleware/10.csrf.ts`, logic in `server/utils/csrf.ts`) applies to every `POST|PUT|PATCH|DELETE` under `/api/v1`. After the origin check, any request that declares a body or a `Content-Type` that is not `application/json` gets **415 `unsupported_media_type`** (`csrf.ts:69-72`, `isJson` at `:57-59`). The only bypass is `CSRF_EXEMPT_PATHS`, which is an empty list reserved for cross-site provider callbacks (`csrf.ts:12-15`). So a `multipart/form-data` upload to `/api/v1/**` is rejected by the current guard.
- `/api/v1/**` responses get `private, no-store` by route rule except two allowlisted public reads (`shared/utils/route-rules.ts:42-45,96`; header applied also by `server/error-handler.ts:17` on errors).
- h3 in the lockfile is `h3@1.15.11` (and `2.0.2`); `readMultipartFormData(event)` is declared in h3 1.15.11 (`node_modules/.pnpm/h3@1.15.11/node_modules/h3/dist/index.d.ts:546`). No code in the repo calls it.
- Image tooling: `sharp@0.35.5` and `ipx@4.0.0-beta.1` are present in `pnpm-lock.yaml` only transitively (via `@nuxt/image`, which is a declared dependency, `package.json:42`); neither is declared in `package.json`. No `file-type`, `image-size`, `busboy` or `formidable` package is present in the lockfile (`grep` of package names). `AGENTS.md` says not to import a package not declared in `package.json`.
- `nuxt.config.ts` has no body-size or `nitro` upload limit setting (`grep -n nitro` shows only the `nitro:config` hook at `:59-65`).

### 2.5 Documents that describe the intended pipeline (not implemented)

- `docs/architecture/local-development-deployment.md:61` (Storage workflow): private bucket for pending/draft assets, public bucket for approved media; server verifies real file type, size (max 10 MiB), decoding, dimensions/pixel safety and transformations before promoting to public storage; app uses a least-privilege identity.
- `docs/architecture/data-model.md:25` (Media): `media_objects` registers every stored object; "Storage cleanup must delete from the registry first and from RustFS only afterwards." `:92-96` (`perfume_images`): draft images use private staging objects; published images are promoted to the public bucket after server-side validation and transformation; store object keys, not presigned URLs.
- `.specs/products/spec.md:98` (up to 10 images per perfume, JPEG/PNG/WebP, 10 MiB, reorder, one primary, alt text before publication, server-side validation) and `:124` (brand image: same limits, alt text).
- `CONTEXT.md:203`: "server-mediated uploads, max 10 MiB, real file validation, private staging bucket for drafts, public bucket only for approved/published images".
- `docs/adr/0016-security-baseline.md:13`: upload size/type limits, storage outside the web root, malware scanning "as required".

---

## 3. `requirePermission`, layering, audit writer, error and validation conventions

### 3.1 Guard

- `server/utils/require-auth.ts:12-20`: `requirePermission(event, key: PermissionKey, resolve = resolveAuthSession): Promise<AdminActor>`; the third parameter exists so tests can inject a session (`:16`). `requireUser` (any valid session) is at `:8-10`.
- `server/services/authorization.ts`: `AdminActor { userId, permissions, has(key) }` (`:6-10`); `authorizeUser` throws `DomainError(401, "Unauthorized", "unauthenticated")` for a null session (`:12,16-19`); `authorizePermission` throws 403 `forbidden` when the session is not an admin or lacks the key (`:13,26-34`).
- `PermissionKey` is a hand-written `as const` array in `shared/constants/permissions.ts:4-52` (37 keys), consumed by the seed to insert permissions and grant them to `super` (`server/database/seeds/index.ts:37-53`, `reconcilePermissionCatalog`). The spec describes the union as "generated from the seeded permission catalog" (`.specs/admin-shell/spec.md:132`); in the code the array is the source and the seed reads it.
- The set of `manage-*` keys for catalog: `manage-brands`, `manage-scent-notes`, `manage-occasions`, `manage-bottle-sizes`; product keys: `view-products`, `create-products`, `edit-products`, `publish-products`, `archive-products`, `manage-product-availability`, `manage-product-prices`, `manage-product-images`; `view-audit-log` for the audit page (`permissions.ts:16-23,25-28,49`).
- Repo guard test: `tests/unit/architecture/admin-guard.test.ts:18-26` walks `server/api/v1/admin` and fails if any `.get|.post|.put|.patch|.delete.ts` file lacks the text `requirePermission(`. Because the directory does not exist, `walk` returns `[]` and the test passes vacuously (`:9-15`). A behavioural test with a stand-in route is `tests/unit/server/admin-api-guard.test.ts:1-40`.
- Admin API routes are covered by the global rules: CSRF middleware (above), `private, no-store` (route rule `/api/v1/**`), and the `/api/v1` error handler (`server/error-handler.ts:7-20`).
- The admin spec requires every handler under `/api/v1/admin/**` to call `requirePermission` first (`.specs/admin-shell/spec.md:130-142`) and says the helper does not write audit rows (`:142`).

### 3.2 Layers as they exist

Handlers (`server/api/v1/**`) use Nitro auto-imports (`defineEventHandler`, `createError`, `getQuery`, `useDb`) and call services:
- Public reads: `catalog/menu.get.ts:7-19` (Zod `safeParse` of the query, `createError(400 … validation_failed)`, then `getCatalogMenu({ db: useDb(), … })`); `public/site-info.get.ts:5`.
- Auth: `auth/otp/request.post.ts` and `verify.post.ts` use `parseBody(event, schema)` (`parse-body.ts`); `auth/logout.post.ts:7-14` calls the session service and sets `private, no-store`; `auth/session.get.ts:5-8`.
- Services (`server/services/*.ts`) take a `deps` object with `db` (and e.g. `now`, `ranking`) and call repository functions; they depend on `Db`/`Executor` types from `server/database/types.ts:4-7`.
- Repositories (`server/repositories/*.repository.ts`) export plain async functions taking `db: Executor` (`Db` or a transaction); e.g. `site-info.repository.ts:5-35`, `catalog-menu.repository.ts`.
- `useDb()` (`server/utils/db.ts:12`) lazily creates one `pg` `Pool` and a Drizzle instance with `casing: "snake_case"`.
- Transactions: the only `db.transaction` call is in the seed (`server/database/seeds/index.ts:118`). No service currently opens a transaction. The seed defines its own `Tx` alias (`:7`); `server/database/types.ts:5` exports `Tx`.
- No catalog-writing repository or service exists. No `server/repositories` file for brands, notes, occasions, perfumes, or media.

### 3.3 Audit

- Table `admin_audit_events` (`server/database/schema/audit.ts:7-30`): `id` (uuidv7), `actor_user_id` (nullable FK to users, `ON DELETE RESTRICT`), `action` (NOT NULL, CHECK non-blank, `:28`), `entity_type` (NOT NULL), `entity_id` (nullable text), `outcome` (enum `success|denied|failed`, `shared/constants/database-enums.ts:96`), `change_summary` (nullable jsonb), `reason` (nullable text), `correlation_id` (nullable text), `created_at`. Indexes: by time, by `(entity_type, entity_id, created_at)`, by `(actor_user_id, created_at)` (`:25-27`). The file comment says `changeSummary` must be a safe, redacted summary (`:8-9`).
- Append-only: triggers reject UPDATE/DELETE per row and TRUNCATE per statement (`server/database/migrations/0002_immutability-and-singletons.sql:5-19`); verified at `tests/integration/database/schema.test.ts:659-662`.
- **No writer exists.** `grep -rn "adminAuditEvents\|admin_audit_events\|auditOutcome"` over `app/ server/ shared/ tests/` (excluding migrations) matches only the schema files and the schema test. There is no audit repository, no service, no helper, and no reader or endpoint for `view-audit-log`.
- Request correlation: `server/middleware/00.request-id.ts` and `server/utils/request-id.ts` exist, and `requestLogger(event)` is in `server/utils/logger.ts` (used at `server/error-handler.ts:13`, `logout.post.ts:10`). Whether the correlation ID is the value intended for `correlation_id` is not stated in code.
- What the audit spec requires (`.specs/audit-log/spec.md:13-37`): every admin mutation creates an audit event "in the same transaction as the mutation where practical"; where it cannot, a durable fail-safe must be defined; fields include actor, action/permission key, entity type and ID, UTC timestamp, outcome, safe changed-field summary, mandatory reason where specified, correlation ID; the minimum list includes catalog changes (brand/note/occasion deletion), pricing/availability, publication/archive; denied mutations SHOULD be recorded and a logging failure must not turn a denial into an allow (`:35-37`); secrets and full refund destinations must not appear (`:27-29`).

### 3.4 Error and validation conventions

- Body shape (ADR-0015): `{ statusCode, statusMessage, data: { code, retryAfter?, fieldErrors? } }` (`server/utils/api-error.ts:6-14`). Default codes by status: 400 `bad-request`, 401 `unauthenticated`, 403 `forbidden`, 404 `not-found`, 405 `method-not-allowed`, 409 `conflict`, 422 `validation-failed`, 429 `rate-limited`, 500 `internal-error` (`:16-26`). `data.code` from the thrown error wins over the default (`:69-72`). A 5xx never exposes its message (`:73-78`). `fieldErrors` must be `Record<string, string[]>` (`:45-54`).
- `server/error-handler.ts:7-20` converts any error on an `/api/v1` path to that body, logs 5xx, and sets `cache-control: private, no-store`; non-API paths fall through to Nuxt (`:8`).
- Domain errors: `DomainError(statusCode, statusMessage, code, { retryAfter?, fieldErrors? })` in `server/utils/domain-errors.ts:6-23`, with helpers `tooManyRequests` and `serviceUnavailable` (`:25-28`). Services throw it without importing h3. Existing uses: `unauthenticated`, `forbidden` (`authorization.ts:12-13`) and `auth.service.ts:221`, which throws `DomainError(422, "Unprocessable Entity", outcome.code)`; so 422 is in use by the auth service while `parseBody` and `menu.get.ts` use 400.
- Validation: `parseBody` (`server/utils/parse-body.ts:5-17`) uses Zod `safeParse` on `readBody`, groups issue messages by `issue.path[0]` (or `"body"`), and throws **400** with `data.code = "validation_failed"` (underscore) and `fieldErrors`. `menu.get.ts:10` also uses **400** `validation_failed` without `fieldErrors`. The default-code table uses **422** `validation-failed` (hyphen) and is not what these two call sites emit. ADR text: `docs/adr/0008-schema-validation-at-boundaries.md:16` ("422 (or 400)"); `docs/adr/0009-api-design-conventions.md:10` ("400/422 validation"). Other emitted codes use underscores too (`csrf_rejected`, `unsupported_media_type`, `csrf.ts:18-19`).
- There is no query-string parser helper (`getQuery` + `safeParse` is written inline) and no shared Zod schema for pagination, sorting or search parameters in `shared/schemas/` (files: `auth.ts`, `catalog-menu.ts`, `site-info.ts`).
- Zod version: `zod ^3.25.76` (`package.json:70`); `@vee-validate/zod ^4.15.1` is also declared (`:51`) but not imported anywhere in `app/` (see section 6).
- Client side: `shared/utils/api-error-client.ts` exists for reading error bodies in the browser; admin-specific classification is `shared/utils/admin-errors.ts:121-153` (`classifyAdminFailure`, `shouldRetryRequest`).
- Unknown `/api/v1/**` paths answer with the JSON 404 body (`server/api/v1/[...path].ts:2-8`).

---

## 4. What `server/database/schema/catalog.ts` enforces

All line numbers in `server/database/schema/catalog.ts`. Applied by migration `0001_initial-schema.sql`. Constraint names below are the names used by `tests/integration/database/schema.test.ts:210-290`, which exercise most of them against real PostgreSQL.

**Identifiers and timestamps** (`_helpers.ts:5-22`): UUIDv7 primary keys via PostgreSQL `uuidv7()`; `created_at` default `now()`; `updated_at` default `now()` plus Drizzle's `$onUpdate` (application-level, not a DB trigger); Toman columns `bigint` (JS number).

**`brands`** (`:48-69`): `name_en` NOT NULL with CHECK non-blank (`brands_name_en_not_blank`); `name_fa` nullable; `image_media_object_id` nullable FK RESTRICT; image alt both-or-neither check (`brands_image_requires_alt`); `search_text` NOT NULL default `''` with a GIN `gin_trgm_ops` index (`brands_search_trgm_idx`). No unique constraint on any name.

**`scent_notes`** (`:71-92`): `name_fa` and `name_en` NOT NULL and non-blank (`scent_notes_names_not_blank`); same image and alt rules; trigram index. No unique name.

**`occasions`** (`:94-108`): `name_fa`/`name_en` NOT NULL, non-blank; trigram index. No unique name, no image.

Deleting brands/notes/occasions: the comment at `:46-47` and the RESTRICT foreign keys from `perfumes.brand_id` (`:139`), `perfume_scent_notes` (`:255`) and `perfume_occasions` (`:271`) make PostgreSQL reject deletion while referenced. Test names: `perfumes_brand_id_brands_id_fk`, `perfume_scent_notes_scent_note_id_scent_notes_id_fk`, `perfume_occasions_occasion_id_occasions_id_fk` (`schema.test.ts:238-250`).

**`bottle_sizes`** (`:110-125`): unique `size_ml` (`bottle_sizes_size_ml_unique`), `size_ml > 0`, `enabled` default `false`. The seed inserts 10, 20, 30, 50, 100 ml as enabled (`server/database/seeds/index.ts:23,55-60`).

**`perfumes`** (`:127-173`):
- All content columns are nullable so a draft can be incomplete: `slug`, `name_fa/en`, `description_fa/en`, `brand_id`, `gender`, `temperature`, `published_at` (`:134-144`). `status` NOT NULL default `draft` (values `draft|published|archived`, `database-enums.ts:15`); `availability` NOT NULL default `available`.
- CHECK `perfumes_published_complete` (`:162-171`): when `status = 'published'`, then slug non-blank, both names non-blank, both descriptions non-blank, `brand_id`, `gender`, `temperature` and `published_at` NOT NULL. Nothing is enforced for `draft` or `archived`. No constraint ties `published_at` to status in the other direction, and nothing relates `archived` to anything.
- The header comment states that cross-table publication rules (images, notes, occasions, prices) are enforced by the service (`:127-129`). No such service exists yet. At the database level nothing requires a published perfume to have an image, a primary image, a note, an occasion or a price.
- Unique slug index (`perfumes_slug_unique`, `:150`), listing index `(status, published_at desc, slug)` (`:151`), indexes on brand, gender, temperature, and a trigram index on `search_text` (`:152-155`).
- Perfumes are never deleted: every FK that references `perfumes` is RESTRICT (`perfume_slugs` `:183`, `perfume_size_prices` `:206`, `perfume_images` `:224`, `perfume_scent_notes` `:252`, `perfume_occasions` `:268`, `perfume_detail_rows` `:284`, and the composite slug FK `:157-161`), and the data-model doc states "Perfumes are archived, never deleted" (`docs/architecture/data-model.md:37`). There is no `deleted_at` column and no DB trigger blocking `DELETE FROM perfumes` itself; the protection is the RESTRICT FKs (from `perfume_slugs.perfume_id` at minimum, since every perfume with a slug has a slug row) and application policy.

**Slug history** (`:175-199`, `perfumes_slug_owned_fk` at `:157-161`):
- `perfume_slugs` holds every slug a perfume has had; `slug` is globally unique (`perfume_slugs_slug_unique`, `:191`) so a slug can never be reused by another perfume, current or historical.
- `(perfume_id, slug)` unique (`:193`) so the composite FK from `perfumes (id, slug)` can reference it.
- At most one `is_current = true` row per perfume (partial unique index, `:194-196`).
- Slug format CHECK `^[a-z0-9]+(-[a-z0-9]+)*$` (`perfume_slugs_url_safe`, `:197`).
- `perfumes.slug` must equal a slug row owned by the same perfume (`perfumes_slug_owned_fk`, RESTRICT).
- The required write order (flip old `is_current`, insert new, update `perfumes.slug`, in one transaction) is documented at `docs/architecture/data-model.md:24`; no code performs it. The scenario is exercised in `schema.test.ts:224-236`. Redirect behavior for non-current slugs is a service/route concern; no route exists.

**`perfume_size_prices`** (`:201-217`): PK `(perfume_id, bottle_size_id)`, `price_toman > 0` (`perfume_size_prices_positive`). Staged (not yet enabled) sizes may hold prices (comment `:110-111`).

**`perfume_images`** (`:219-245`): see 2.3.

**`perfume_scent_notes`, `perfume_occasions`** (`:247-277`): composite PKs, secondary indexes on the taxonomy side. No minimum-one rule at the database level.

**`perfume_detail_rows`** (`:279-300`): `position >= 0`, all four text columns non-blank (`perfume_detail_rows_not_blank`), ordering index `(perfume_id, position, id)`.

**`search_text` maintenance:** the column exists with a default of `''` on `perfumes`, `brands`, `scent_notes`, `occasions` (`:57,80,100,145`). There is no generated column, trigger, or application code that populates it (searched: `grep -rniE "searchText|search_text"` outside schema and migrations returns only `tests/integration/database/schema.test.ts:283-285`, which sets it by hand). `docs/architecture/data-model.md:30` says a perfume's `search_text` includes its brand, note and occasion labels and is rebuilt transactionally when any of them change.

**Migrations present:** `0000_extensions.sql` (`pg_trgm`), `0001_initial-schema.sql` (generated), `0002_immutability-and-singletons.sql` (append-only triggers on `admin_audit_events`, `wallet_ledger_entries`, `order_state_history`; singleton rows).

---

## 5. Search normalisation helper

**There is no search normalisation helper in the repository.**

- Searches run: `grep -rniE "normali[sz]"` across `app/`, `server/`, `shared/`, `tests/`; `grep -rniE "search"` across `app/ server/ shared/` excluding schema/migrations; and a search for the Persian/Arabic characters Yeh/Kaf. The only "normalise" helpers in code are for phone numbers and digits: `shared/utils/phone.ts:5` (`normalizeDigits`) and `:21` (`normalizeIranianMobile`), reused by `shared/utils/locale-digits.ts:1,9`, `shared/schemas/auth.ts:2-20`, the OTP field and sign-in flow. `server/database/seeds/index.ts:28-35` has a separate `canonicalizeIranMobile`.
- There is no storefront search route, search composable, search box component, or suggestion panel in `app/` (the only `search` matches in `app/` are URL `search` strings in locale-switch code). `app/pages/` contains `admin.vue`, `admin/`, `index.vue`, `sign-in.vue`.
- The Popular-event table has a `normalized_query` column and its uniqueness index (`server/database/schema/engagement.ts:92,102,108`); nothing computes the value.

What the documents say the helper must do:
- `.specs/catalog-browsing/spec.md:21-25` (Bilingual normalized search): "Before matching, search text and indexed fields MUST be normalized consistently for Persian/Arabic variants of Yeh and Kaf, whitespace, diacritics, and English letter case"; partial matching, no fuzzy matching in v1; and "Search normalization MUST be shared between query handling and indexed/searchable data representation so behavior is consistent" (same line); unavailable published perfumes stay in results, drafts and archived never appear. `:44` says landing suggestions use the same normalisation. `:93` says the `q` URL parameter holds raw text, "normalized only server-side".
- `.specs/decision-log.md:46`: search covers Persian/English perfume names, localized brand names, scent-note labels, occasion labels and category names; full-description search is out of v1.
- `docs/architecture/data-model.md:30`: `search_text` holds app-normalised text produced "via a shared normalizer", with a `pg_trgm` GIN index; `server/database/migrations/0000_extensions.sql` creates the extension.
- The only query that uses the column today is the integration test: `search_text ilike '%' || $1 || '%'` (`schema.test.ts:283-285`).

---

## 6. Admin i18n key layout, and how forms and dialogs are composed

### 6.1 i18n

- Setup: `@nuxtjs/i18n`, `defaultLocale: "fa"`, `strategy: "prefix_except_default"`, `langDir: "locales"` with `fa.json` and `en.json`, `detectBrowserLanguage: false` (`nuxt.config.ts:124-145`). Message files: `i18n/locales/en.json`, `i18n/locales/fa.json` (the `admin` object starts at line 146 in both).
- Conventions (`i18n/README.md`): key shape `<area>.<element>.<property>`, all lowerCamelCase, nested objects, no dotted keys; named interpolation tokens; plurals via pipe syntax; digits formatted by locale utilities, never typed into messages; no cross-language fallback (a missing key renders the key); Persian copy added by an agent is to be flagged `unapproved` in the catalog (no `unapproved` marker was found in `fa.json`: `grep -n unapproved i18n/locales/fa.json` returned nothing).
- Test `tests/unit/i18n/messages.test.ts`: same key set in both files, no empty values, key-shape regex, same `{token}` set in both languages, and every `t('…')` literal in `app/` exists in both files. Source scan skips directories named `ui` and `panel` (`:29`).
- Current top-level areas: `language, theme, error, shop, a11y, nav, auth, home, cart, footer, admin, megaMenu`.
- The `admin` area today (en.json `admin`, all keys):
  - `admin.dashboard.{title, empty}`
  - `admin.shell.{userFallback, userMenu, backToShop, signOut, signOutFailed, toggleSidebar, pageError, retry, forbiddenToast}`
  - `admin.nav.groups.{dashboard, catalog, sales, merchandising, people, system}`
  - `admin.nav.items.{dashboard, products, brands, scentNotes, occasions, bottleSizes, orders, cancellationRequests, paymentReconciliation, wallets, discounts, reviews, shopContent, users, roles, shopSettings, auditLog}`
  - `admin.session.{endedTitle, endedBody, endedAction, forbiddenTitle, forbiddenBody}`
- Nav label keys are derived from the nav item key by camel-casing it: `admin.nav.items.${key}` (`shared/constants/admin-nav.ts:82`). Page titles are looked up per page (the Dashboard uses `admin.dashboard.title`).
- Admin nav declaration lives in `shared/constants/admin-nav.ts:5-111` (17 items: Dashboard plus 16 gated), not in `app/components/admin/admin-nav.ts` as `.specs/admin-shell/spec.md:352` suggests ("or equivalent path decided at implementation, one file"). Route names are `admin-<segment>` (`:83`). Filtering helpers: `shared/utils/admin-nav.ts`; tests: `tests/components/admin-nav.test.ts`, `tests/unit/shared/admin-*.test.ts`.
- No keys exist for: tables (column headers, empty, pagination, row counts), forms (labels, validation messages), upload UI, audit log, or any catalog entity. `applications.paginationPrevious` / `applications.paginationNext` (used by `DataTablePagination.vue`) do not exist (1.1).
- Hard-coded English in generated primitives: `ui/dialog/DialogContent.vue:56` (`<span class="sr-only">Close</span>`) and `ui/pagination/PaginationPrevious.vue:31`.

### 6.2 `ui/form` (vee-validate wrappers)

- Files `app/components/ui/form/{FormControl, FormDescription, FormItem, FormLabel, FormMessage}.vue`, `useFormField.ts`, `injectionKeys.ts`, `index.ts`.
- `index.ts:7` re-exports vee-validate's `Form`, `Field` (as `FormField`) and `FieldArray` (as `FormFieldArray`).
- `useFormField()` injects vee-validate's `FieldContextKey` and the item id; it throws if used outside a `FormField` (`useFormField.ts:5-12`); it derives ids `${id}-form-item`, `-description`, `-message` (`:25-27`).
- `FormItem.vue:12-13` uses Reka's `useId` and provides the id; `FormControl.vue:8-16` is a Reka `Slot` that sets `id`, `aria-describedby` (description id, plus message id when an error exists) and `aria-invalid`.
- `FormMessage.vue:15-22` renders vee-validate `ErrorMessage` with class **`sr-only`** by default (`cn('sr-only', props.class)`), i.e. visually hidden unless the caller passes a class.
- Only one consumer exists: `app/components/ui/date-picker/DatePicker.vue:9` imports `FormControl`. No form in the app (including `app/components/shop/SignInForm.vue`) uses `Form`, `FormField` or `useForm` (`grep -rn "vee-validate" app` matches only the `ui/form` files). `@vee-validate/zod` is declared in `package.json:51` and not imported anywhere.
- Other input primitives present in `app/components/ui/`: `input`, `input-group`, `input-otp`, `label`, `select`, `textarea`, `switch`, `calendar`, `date-picker`, `button`, `badge`, `card`, `tabs`, `table`, `pagination`, `sonner`, `skeleton`, `tooltip`, `popover`, `dropdown-menu`, `sheet`, `sidebar`, `alert-dialog`, `dialog`, `accordion`, `avatar`, `breadcrumb`, `carousel`, `navigation-menu`, `separator`, `stepper`. Not present: `checkbox`, `radio-group`, `alert`, `combobox`, `command`, `file`/`dropzone`, `scroll-area`, `empty`.

### 6.3 Dialog composition as it exists

- `ui/dialog` exports `Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger` (`ui/dialog/index.ts`). `DialogContent.vue:32-62` portals into an overlay, styles with `bg-popover text-popover-foreground`, `max-w-[calc(100%-2rem)] sm:max-w-sm`, and renders a close button (`showCloseButton` prop, default true; `:20-25`) positioned with logical `inset-bs-4 inset-e-4` utilities.
- Admin example (alert dialog, not a form): `app/components/admin/AdminSessionEndedDialog.vue:13-25` uses `AlertDialog` with `:open` bound to a Pinia store (`useAdminSessionStore`), `@escape-key-down.prevent`, header/title/description/footer, and a single action that hard-navigates (`:10`). `ui/alert-dialog` also exists (`app/components/ui/alert-dialog/`).
- Storefront examples: `app/components/shop/FooterContactDialog.vue:15-45` (`Dialog` with `v-model:open` through `defineModel`, content composed from `DialogContent`, `DialogTitle`, `DialogDescription`, storefront `shop-*` classes) and `app/components/shop/SignInDialogHost.vue`. Neither contains a vee-validate form. The admin layer is forbidden from importing `components/shop` and `components/design-system` (`.specs/admin-shell/spec.md:149-156`).
- No admin component uses `Dialog` with a form, and there is no confirm-delete pattern component in `components/admin/`. Components in `components/admin/`: `AdminForbiddenAlert, AdminPageHeader, AdminSessionEndedDialog, AdminSidebar, AdminTopBar, AdminUserMenu` and `admin-nav-icons.ts`.
- Toasts: `vue-sonner` `toast` (used in `app/plugins/vue-query.ts:3,15`); `ui/sonner` primitive exists; one app-level `Toaster` per the admin-shell spec (`.specs/admin-shell/spec.md:151`).
- `components.json:16-17` has `"rtl": true` and style `new-york`, base colour `neutral`, icon library `tabler` (`:15`), CSS `app/assets/css/tailwind.css`.

---

## 7. Spec/code observations that a reader of the child tickets may need

These are differences between a written source and the repository, reported without judging which is right:

1. `DataTablePagination` renders numbered pages with ellipsis; `AGENTS.md` and `.specs/seo-and-performance/spec.md:34` call for explicit Previous and Next controls with page size 20.
2. `DataTable` registers client-side filter and sort row models and no pagination feature; TanStack v9 supports `manualPagination`, `manualFiltering`, `manualSorting`, `pageCount`, `rowCount` (1.1).
3. `tests/unit/architecture/admin-guard.test.ts` passes while `server/api/v1/admin` does not exist (3.1).
4. The CSRF guard returns 415 for non-JSON bodies on `/api/v1` (2.4).
5. `parseBody` and `menu.get.ts` emit 400 `validation_failed`; `api-error.ts` defaults mention 422 `validation-failed`, ADR text says "422 (or 400)", and `auth.service.ts:221` throws a 422 (3.4).
6. `.specs/admin-shell/spec.md:132` says the `PermissionKey` union is generated from the seeded catalog; the code derives it from a hand-written array that the seed reads (3.1).
7. `.specs/admin-shell/spec.md:352` places the nav config in `app/components/admin/admin-nav.ts` (or equivalent); it is `shared/constants/admin-nav.ts` (6.1).
8. `DataTablePagination` uses i18n keys that do not exist and the key-parity test skips `ui/` (1.1).
9. `perfume_images` alt text is nullable and the spec requires it before publication; the publication CHECK does not look at images, notes, occasions or prices (2.3, 4).
