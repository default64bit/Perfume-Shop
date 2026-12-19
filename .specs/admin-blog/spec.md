# admin-blog

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Blog** destination (`/admin/blog`, `/admin/blog/new`, `/admin/blog/[id]`, and `/en/admin/blog/**`; nav key `blog`, Merchandising group, icon `IconArticle`, page permission `manage-blog`) on the default shadcn-vue admin surface (`data-surface="admin"`, ADR-0012): the tabbed Articles and Categories lists, Table | Cards view toggle (ADR-0033), inline Category dialog, full-page two-zone Article editor with Tiptap 3 rich-text authoring, inline image uploads, typed internal/external links, inline Perfume card insertion, live SEO snippet preview, per-locale Publish/Unpublish workflow, optimistic concurrency, admin `/api/v1/admin/blog/**` APIs, and append-only audit events.

Storefront rendering, URL/redirect behavior, and public APIs live in `.specs/blog/spec.md`. Technical SEO rules live in `.specs/seo-and-performance/spec.md`. The ProseMirror JSON AST and Tiptap 3 architecture live in `docs/adr/0035-blog-rich-text-json-ast-and-vue-renderer.md`, media upload/staging in `.specs/admin-media/spec.md`, permissions in `.specs/admin-accounts/spec.md`, and database schema in `docs/architecture/data-model.md`.

Source decisions: wayfinder map [Map: storefront blog and admin article manager (editorial SEO)](https://github.com/default64bit/Perfume-Shop/issues/473) and closed tickets #475, #476, #477, #480. Decision record: `.specs/decision-log.md` ("Blog and editorial SEO").

## Purpose

Give authorized admins full self-service control over bilingual educational Articles, Blog categories, inline images, live Perfume cards, URL slugs, and per-article SEO metadata without developer intervention, while preserving strict server-side validation, privacy of draft media, and append-only auditability.

## Terms

Use `CONTEXT.md`: **Blog**, **Article**, **Blog category**, **Perfume**, **Admin user**, **Setup checklist**, **Audit event**, **Action key**.

## Requirements

### Requirement: Permission and access control

- Seed one new permission key **`manage-blog`** under Merchandising (`.specs/admin-accounts/spec.md`; no prerequisites; automatically granted to `super`).
- Every admin Blog page (`/admin/blog`, `/admin/blog/new`, `/admin/blog/[id]`, and `/en/` mirrors) declares `definePageMeta({ permission: "manage-blog" })`, gated by the admin 404 gate for non-admins and admins lacking `manage-blog`.
- Every handler under `/api/v1/admin/blog/**`, `POST /api/v1/admin/media?purpose=blog`, and `GET /api/v1/admin/media/:id/file` (for `blog` media) MUST be `private, no-store`, pass the request-origin CSRF guard (ADR-0026), and call `requirePermission(event, "manage-blog")` first (`401 unauthenticated` for guests, `403 forbidden` without permission).
- `GET /api/v1/admin/blog/perfumes?q=...` is a minimal blog-scoped Perfume search picker endpoint authorized by `manage-blog` alone, so an admin who manages the Blog does not need `view-products`.

#### Scenario: Admin without manage-blog

- **GIVEN** an admin holding `manage-shop-content` but not `manage-blog`
- **WHEN** they open `/admin/blog` or call `GET /api/v1/admin/blog/articles`
- **THEN** the page returns the storefront 404 and the API returns `403 forbidden`

### Requirement: Navigation, tabs, and Table | Cards views

- `shared/constants/admin-nav.ts` declares **`Blog`** (`key: "blog"`, group `merchandising`, `order: 3` after `shop-content`, Tabler icon `IconArticle`, route `admin-blog`, path `/admin/blog`, permission `manage-blog`, no `countKey`).
- `/admin/blog` (`app/pages/admin/blog/index.vue`) displays `AdminPageHeader` ("Blog") with a primary **New article** button (when on Articles) or **New category** button (when on Categories), and two tabs controlled by URL query `?tab=articles|categories` (default `articles`, `replace`):
  - **Articles** tab
  - **Categories** tab
- Both tabs MUST support the standard **`Table | Cards`** view toggle (`.specs/admin-shell/spec.md`, ADR-0033): default `Table`, held in page memory only (never in URL/storage), same 20-row Previous/Next pagination and actions.
- All admin UI uses stock `components/ui/` shadcn-vue primitives and `components/admin/` compositions; never imports `components/design-system/` or `components/shop/` (ADR-0012).

### Requirement: Articles list

- **Pagination:** 20 rows per page with explicit Previous / Next controls and "Showing from–to of total" (no page-size selector).
- **Toolbar (reflected in URL query params except view toggle):**
  - Search input (`q`, debounced 300 ms): normalized partial match against `titleFa`, `titleEn`, and `slug`.
  - **Category** filter dropdown (`category=<id>`).
  - **Status** filter (`status=all|published|draft|fa_published|en_published|missing_translation`).
  - `Table | Cards` toggle.
- **Default ordering:** `updatedAt DESC, id DESC`.
- **Table columns / Card content:**
  1. Cover thumbnail (private preview or public URL; clean placeholder icon when unset) + Title in the admin's UI language (falling back to the sibling locale's title if blank) + monospace `slug` (or "No slug" on an unslugged draft),
  2. Blog category badge (or "Uncategorized" on a draft),
  3. **Persian (`fa`)** status badge (`Published` / `Draft`),
  4. **English (`en`)** status badge (`Published` / `Draft`),
  5. Last updated date (admin locale format/digits, `Asia/Tehran`),
  6. Row actions menu: **Edit** (`/admin/blog/{id}`), **View Persian** (when `fa` published, new tab `/blog/{slug}`), **View English** (when `en` published, new tab `/en/blog/{slug}`), and **Delete**.
- **Delete confirmation:** Opening **Delete** displays a destructive confirmation dialog explicitly naming the Article and warning which locale(s) are currently live on the storefront (and that deleting removes the Article permanently, drops its 301 redirects, and frees its slugs; suggest **Unpublish** inside the editor if the admin only wants to hide one language).
- **Empty state & Setup checklist:** When zero Articles exist and zero Blog categories exist, display the standard non-blocking **Setup checklist** prerequisite ("Create a Blog category") linking to `?tab=categories`.

#### Scenario: Deleting a live bilingual Article

- **GIVEN** an Article is `published` in `fa` and `draft` in `en`
- **WHEN** an admin chooses Delete and confirms in the dialog
- **THEN** the dialog warned that the Persian version is live, confirmation hard-deletes the Article and its slug/media-join rows, invalidates the blog page cache, writes a `blog_article.delete` audit event, and the Article disappears from the list

### Requirement: Blog categories tab and inline dialog

- **List:** 20 rows per page (Previous / Next pagination), search by `nameFa`/`nameEn`/`slug`, `Table | Cards` view toggle. Columns/cards show Persian name, English name, monospace `slug`, referencing Article count, updated date, and actions (**Edit**, **Delete**).
- **Create / Edit dialog:** Inline modal form with:
  - `nameFa` (required, 1–80 chars),
  - `nameEn` (required, 1–80 chars, case-insensitively unique after trimming),
  - `slug` (required, unique ASCII `^[a-z0-9]+(-[a-z0-9]+)*$`, 1–80 chars; auto-suggested from `nameEn` on creation only — never auto-changed when `nameEn` is edited; when editing an existing category's slug, show an inline notice that saving creates a permanent 301 redirect from the old category URL).
- **Delete protection:** Deleting a Blog category is permitted **only while zero Articles (draft or published) reference it**. If referenced, the Delete action is blocked with a clear in-use message showing the Article count (enforced server-side with `409 in_use` and DB `ON DELETE RESTRICT`).

#### Scenario: Deleting a category still used by a draft Article

- **GIVEN** Blog category "Buying guides" is referenced by 1 draft Article and 0 published Articles
- **WHEN** an admin attempts to delete it
- **THEN** the server rejects with `409 in_use` and the category remains intact

### Requirement: Full-page two-zone Article editor

`/admin/blog/new` and `/admin/blog/[id]` render a full-page editor with breadcrumb (`Blog › New article` or `Blog › [Title]`):

- **Two-zone responsive layout** (desktop ~2/3 main column + ~1/3 sticky sidebar; single column on mobile):
  - **Main column — Persian (`fa`) | English (`en`) locale tabs:** Each tab stays mounted so edits survive switching tabs, sets explicit `dir="rtl"` (`fa`) or `dir="ltr"` (`en`) on its fields regardless of admin UI language, and shows status + unsaved indicator dots. Inside each locale tab:
    1. **Title** (`1–160` chars; at least one of `titleFa` or `titleEn` required to save a draft; required for that locale to publish),
    2. **Short description** (`20–300` chars plain text with live character counter; required to publish),
    3. **Rich-text body editor** (Tiptap 3, client-only dynamic import, `injectCSS: false`, ADR-0035):
       - Toolbar: H2, H3, Bold, Italic, Bullet list, Ordered list, Blockquote, **Link** dialog, **Insert image**, **Insert Perfume card**, Undo, Redo.
       - **Typed Link dialog:** three modes — **Perfume** (searchable autocomplete over `GET /api/v1/admin/blog/perfumes`), **Shop page** (allowlisted public storefront paths, optionally `/shop` filter queries), and **External URL** (`https`/`http`/`mailto`/`tel` via `isAllowedLinkUrl`).
       - **Inline image block (`articleImage`):** uploads via `POST /api/v1/admin/media?purpose=blog`, shows private preview while draft, editable `alt` input (`1–150` chars, required to publish that locale), optional `caption` input (`≤ 200` chars), and Move up / Move down / Remove controls.
       - **Inline Perfume card block (`perfumeCard`):** picked via Perfume search (unique `perfumeId` per locale, max 10 per locale), renders live preview inside the editor with Move up / Move down / Remove controls, and displays an explicit **"Archived — hidden on public page"** warning badge if the referenced Perfume is archived or draft.
    4. **SEO settings section:**
       - **SEO title** (optional, `≤ 120` chars, soft ~60-char guidance indicator, placeholder showing fallback to Title),
       - **Meta description** (optional, `≤ 300` chars, soft ~160-char guidance indicator, placeholder showing fallback to Short description),
       - **Live search-snippet preview** rendering the effective SEO title, canonical URL (`/blog/{slug}` or `/en/blog/{slug}`), and effective meta description.
  - **Sidebar — shared fields & publishing:**
    1. **Publishing card:** displays `fa` and `en` status badges (`Draft` / `Published`) plus `Published` and `Last updated` dates, a primary **Save** button (persists all edits without changing publish state), and explicit per-locale **Publish Persian / Unpublish Persian** and **Publish English / Unpublish English** controls. When required publish fields for a locale are missing (shared `slug`, `categoryId`, `coverMediaObjectId`, or locale `title`, `shortDescription`, non-empty `body`, `coverAlt`, and non-blank `alt` on every inline image in that locale), show a clear inline readiness checklist naming every missing item.
    2. **URL Slug:** shared ASCII slug (`^[a-z0-9]+(-[a-z0-9]+)*$`, 1–120 chars) with a one-click **"Generate from English title"** button. Whenever editing the slug of an Article that has ever been published, display an inline notice: *"Saving a new slug creates a permanent 301 redirect from the old URL."*
    3. **Blog category** select (with a link to Categories when none exist).
    4. **Cover image** (`AdminImageField` with `purpose="blog"` + separate `coverAltFa` and `coverAltEn` inputs; alt is required for a locale only when publishing that locale).
- **Unsaved edits guard:** Leaving the page, switching admin language, or reloading with unsaved changes shows the standard discard confirmation dialog and browser `beforeunload` warning.
- **Optimistic concurrency:** Saving or publishing sends the loaded `updatedAt` timestamp; if another admin saved first, the server responds `409 stale_content` and changes nothing.

#### Scenario: Publishing Persian while English is empty

- **GIVEN** an Article has valid shared `slug`, `category`, `coverImage`, complete Persian fields (including `coverAltFa` and inline image alts), and empty English fields
- **WHEN** the admin clicks **Publish Persian**
- **THEN** Persian transitions to `published` (setting `publishedAtFa` and `contentUpdatedAtFa`), the cover and Persian inline images promote to the public bucket, English stays `draft` (with any English-only draft inline images staying private), and the blog page cache is evicted

#### Scenario: Concurrent edit conflict

- **GIVEN** two admins open the same Article and Admin A saves first
- **WHEN** Admin B submits edits with the older `updatedAt`
- **THEN** the server rejects with `409 stale_content` and Admin A's saved version remains untouched

#### Scenario: Unsupported rich-text payload sent to API

- **WHEN** a request posts a body JSON containing a disallowed node (e.g. `script`, `heading` level 1, nested `perfumeCard` inside a `blockquote`) or unsafe link scheme (`javascript:`)
- **THEN** the server rejects with `422 unsupported_content` and stores nothing

### Requirement: Validation bounds and media promotion

- **Per-locale body limits:** max **50,000 visible characters**, max **256 KiB** serialized JSON, max **20 inline images**, max **10 inline Perfume cards** (unique `perfumeId` per locale).
- **Media attach & promotion:** Every newly attached `mediaObjectId` (cover or inline) MUST pass `admin-media` attach verification (staged or already owned by this Article, `purpose = 'blog'`, same uploading admin if staged, else `422 media_invalid`). On saving a published locale or publishing a locale, promote every referenced media object whose `bucket === "private"` to `public` in the same transaction and discard staging copies after commit. Never demote promoted objects.
- **Security route rule:** `nuxt.config.ts` MUST configure `"/api/v1/admin/blog/**": { security: { xssValidator: false } }` so `nuxt-security`'s default `POST` filter does not reject benign `<`/`>` characters in ProseMirror JSON text before the strict Zod AST validator runs (ADR-0035).

### Requirement: Append-only audit events

Register 8 action keys under the **`merchandising`** group in `shared/constants/audit-actions.ts` (and `.specs/admin-audit-log/spec.md`):

| Key | Entity | Safe summary fields |
| --- | --- | --- |
| `blog_category.create` | `blog_category` | `nameEn`, `slug` |
| `blog_category.update` | `blog_category` | `slug`, `previousSlug?`, `changedFields` |
| `blog_category.delete` | `blog_category` | `nameEn`, `slug` |
| `blog_article.create` | `blog_article` | `slug?`, `categoryId?`, `changedFields` |
| `blog_article.update` | `blog_article` | `slug?`, `previousSlug?`, `changedFields` |
| `blog_article.publish` | `blog_article` | `slug`, `locale` (`fa` \| `en`) |
| `blog_article.unpublish` | `blog_article` | `slug`, `locale` (`fa` \| `en`) |
| `blog_article.delete` | `blog_article` | `slug?`, `wasPublishedLocales` (`["fa"]`, `["en"]`, `["fa", "en"]`, or `[]`) |

Audit summaries and server logs MUST NEVER store full Article body JSON, prose text, or short descriptions.

## API contract

All handlers live under `server/api/v1/admin/blog/`, are `private, no-store`, guarded by request-origin CSRF, require `manage-blog`, and validate inputs/outputs with Zod (`shared/schemas/admin-blog.ts`). Layering follows ADR-0005 (`route → service → repository`).

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/admin/blog/categories?q=&page=` | Paginated (20/page) list of Blog categories with Article counts |
| `POST /api/v1/admin/blog/categories` | Create Blog category (`201`); `409 duplicate_name` / `duplicate_slug` |
| `PATCH /api/v1/admin/blog/categories/{id}` | Update Blog category (records historical slug in `blog_category_slugs` on rename, evicts blog page cache) |
| `DELETE /api/v1/admin/blog/categories/{id}` | Delete unreferenced Blog category (`204`); `409 in_use` if any Article references it |
| `GET /api/v1/admin/blog/articles?q=&category=&status=&page=` | Paginated (20/page) Articles list with `fa`/`en` status badges, category, cover preview URL, updatedAt |
| `POST /api/v1/admin/blog/articles` | Create draft Article (`201`) |
| `GET /api/v1/admin/blog/articles/{id}` | Full Article for editor: shared fields, per-locale fields & JSON bodies, resolved media URLs (`public` or private preview), referenced Perfume status cards (including archived/draft warning flags), historical slugs, `updatedAt` |
| `PATCH /api/v1/admin/blog/articles/{id}` | Save edits (`updatedAt` concurrency check → `409 stale_content`; strict Zod AST → `422 unsupported_content`; slug collision → `409 duplicate_slug`; bumps `contentUpdatedAt` per rules; promotes new `private` media on published locales; evicts blog page cache) |
| `POST /api/v1/admin/blog/articles/{id}/publish` | Body `{ locale: "fa" \| "en", updatedAt }`: validates publish readiness (`422 incomplete_article` with missing field keys), promotes private media for cover + locale, sets `publishedAt` (if first publish) & `contentUpdatedAt`, evicts blog page cache |
| `POST /api/v1/admin/blog/articles/{id}/unpublish` | Body `{ locale: "fa" \| "en", updatedAt }`: transitions locale to `draft`, evicts blog page cache |
| `DELETE /api/v1/admin/blog/articles/{id}` | Hard-deletes Article, cascades slug/media/perfume join rows, evicts blog page cache (`204`) |
| `GET /api/v1/admin/blog/perfumes?q=` | Minimal Perfume picker search (`id`, `slug`, `nameFa`, `nameEn`, `brandName`, `status`, `availability`, `thumbnailUrl`, `fromPriceToman`) authorized by `manage-blog` |

Client composables live under `app/composables/admin/blog/` using Vue Query (`@tanstack/vue-query`); `$fetch` is used only inside query/mutation functions.

## Constitution check

- **I. Minimal first:** Single permission key, reuses `AdminPageHeader`, `AdminImageField`, `AdminSearchInput`, Table | Cards toggle, and existing Tiptap 3 stack (+3 MIT extensions).
- **VI. Admin UI isolation:** Stock shadcn-vue primitives only; zero storefront token or component imports (enforced by ESLint).
- **VII. Security:** Server-enforced `manage-blog`, CSRF origin guard, strict Zod AST validation (`422 unsupported_content`), private draft media staging, metadata-only audit events.
- **IX. Data models before implementation:** Complete schema in `docs/architecture/data-model.md`, Zod contracts above.
- **X / XI. Frontend architecture:** TypeScript, composables + Vue Query, same-origin `/api/v1/admin/blog/**`, client-only dynamic import for Tiptap.

## Verification and acceptance

- **Unit:** Zod AST validator XSS/malformed-node corpus (`422 unsupported_content` on disallowed tags/marks/attrs/nesting/URLs/caps, idempotent accept on valid docs); `isAllowedInternalShopPath` traversal/prefix/scheme rejection; publish-readiness validator; audit action registry test.
- **Integration:** Permission checks (`401`/`403` without `manage-blog`, allowed with `manage-blog` without `view-products`); category CRUD + `409 in_use` delete block + slug rename 301; article create/edit/publish/unpublish/delete lifecycle; `409 stale_content`; `slug` uniqueness, draft overwrite vs published 301 + self-reclaim; per-locale media promotion (including draft-sibling reuse) and `media-gc` protection; `POST` with `<`/`>` in body text passing `xssValidator: false`; audit event persistence without body prose.
- **Playwright + axe:** Admin Blog Articles & Categories tabs (`Table | Cards`, 20-row pagination, Setup checklist, RTL/LTR, light/dark); full-page editor workflow (creating, uploading cover & inline image, inserting typed Perfume link & Perfume card, SEO snippet preview, publishing Persian independently, slug rename 301 warning, unsaved-edits guard); zero `securitypolicyviolation` on production build.
