# Blog (storefront)

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the customer-facing **Blog** on the storefront surface (`data-surface="storefront"`): the Blog listing page (`/blog`, `/en/blog`), Blog category pages (`/blog/category/{slug}`, `/en/blog/category/{slug}`), dedicated Article reading pages (`/blog/{slug}`, `/en/blog/{slug}`), historical slug 301 redirects, rich-text body and inline **Perfume** card rendering, bilingual independent publishing rules, public `/api/v1/public/blog/**` read contracts, bounded `ownCache` LRU caching with invalidation, and structured data.

Admin authoring, category management, permissions, and audit events live in `.specs/admin-blog/spec.md`. Cross-cutting crawler, sitemap, `robots.txt`, and site-verification rules live in `.specs/seo-and-performance/spec.md`. Header, mobile top bar, footer, `site-info.hasBlogArticles`, and language-switch fallback live in `.specs/storefront-shell/spec.md`. The ProseMirror JSON AST and native Vue renderer architecture is recorded in `docs/adr/0035-blog-rich-text-json-ast-and-vue-renderer.md`, and the PostgreSQL schema in `docs/architecture/data-model.md`.

Source decisions: wayfinder map [Map: storefront blog and admin article manager (editorial SEO)](https://github.com/default64bit/Perfume-Shop/issues/473) and its closed tickets (#474, #475, #476, #477, #478, #479, #480); prototype on throwaway branch `prototype/blog-storefront` (`prototypes/blog-storefront/index.html`, Variant A — Editorial Magazine). Decision summary: `.specs/decision-log.md` ("Blog and editorial SEO").

## Purpose

Publish educational fragrance guides and perfume buying advice in Persian and English so guests and logged-in users discover Peyda organically through Google and AI search engines (`OAI-SearchBot`), read cleanly on desktop and mobile, and navigate directly to featured Perfumes with live prices and availability.

## Terms

Use `CONTEXT.md`: **Blog**, **Article**, **Blog category**, **Perfume**, **Guest**, **Logged-in user**, **Promotion**, **Promoted price**, **List price**, **Unavailable**.

## Requirements

### Requirement: Bilingual Article model and independent locale visibility

One paired **Article** holds Persian (`fa`) and English (`en`) content behind one shared ASCII `slug` (`^[a-z0-9]+(-[a-z0-9]+)*$`, 1–120 characters), one shared **Blog category**, and one shared cover image (`media_objects`, `purpose = 'blog'`). Each locale (`fa` and `en`) publishes and unpublishes independently (`draft` ↔ `published`).

- A public route `/blog/{slug}` returns the Article only while its `fa` locale is `published`; `/en/blog/{slug}` returns it only while its `en` locale is `published`.
- If the requested locale is `draft`, unpublished, or the slug does not exist, the page MUST return HTTP **404 Not Found** (storefront `error.vue`). It MUST NEVER render draft content or substitute the sibling locale's text.
- The public listing and category pages list only Articles whose active locale is `published`, ordered newest-published first: `publishedAt DESC, id DESC` (using that locale's `publishedAt`, never `contentUpdatedAt`).

#### Scenario: Article published in Persian only

- **GIVEN** an Article with slug `winter-perfume-guide` is `published` in `fa` and `draft` in `en`
- **WHEN** a guest opens `/blog/winter-perfume-guide` and then `/en/blog/winter-perfume-guide`
- **THEN** `/blog/winter-perfume-guide` returns `200` with the Persian Article and `/en/blog/winter-perfume-guide` returns `404`
- **AND** `/en/blog` does not list the Article

#### Scenario: Article unpublished after being live

- **GIVEN** an Article was `published` in `fa` and cached on the storefront
- **WHEN** an admin unpublishes `fa` back to `draft`
- **THEN** the blog page cache is evicted and subsequent requests to `/blog/{slug}` return `404` immediately (never serving a stale cached `200`)

### Requirement: Blog listing and category pages (Variant A — Editorial Magazine)

`/blog` and `/en/blog` render the **Blog listing page** using the `--shop-*` storefront design system (light and dark modes, RTL in `fa`, LTR in `en`, desktop and mobile) following approved **Variant A (Editorial Magazine)**:

- **Header & category filter bar:** Eyebrow, H1 page title, short localized lead, and a horizontal pill filter bar listing "All articles" (`/blog` or `/en/blog`) followed by every **Blog category** that has at least one published Article in the active locale, linking via `<NuxtLink>` to `/blog/category/{slug}` (or `/en/blog/category/{slug}`). The active category pill is highlighted (`aria-current="page"`).
- **Page 1 composition (19 items):**
  - The first (newest-published) Article renders as a full-width two-column split **featured lead card** (`16:10` cover image beside category pill, publication date, H2 title, and short description; stacked on mobile).
  - Below it, up to **6 rows × 3 columns (18 smaller cards)** on desktop (2 columns on tablet, 1 column on phone), each showing a `16:10` cover image, Blog category pill, publication date, H3 title, and short description.
- **Pages 2+ composition (18 items):** No repeated lead card — renders up to **6 rows × 3 columns (18 smaller cards)** per page so every full page has zero orphan grid holes on both 3-column desktop and 2-column tablet layouts.
- **Crawlable numbered pagination:** Explicit `<NuxtLink>` pagination bar (`Previous`, page numbers, `Next`) using `?page=2`, `?page=3`, … (page 1 links to the clean path without `?page=1`). No JavaScript-only infinite scroll.
- **Category pages (`/blog/category/{slug}`, `/en/blog/category/{slug}`):** Reuse the same Variant A layout, with the category's localized name as H1 and a `Home › Blog › Category` breadcrumb. An unknown category slug returns HTTP **404**. A valid category with zero published Articles in the active locale returns HTTP `200` with a clean localized empty state and `noindex,follow`.
- **Empty, loading, and error states:**
  - When zero Articles are published in the active locale on `/blog` or `/en/blog`, render a clean localized empty state (`EmptyState`) with `noindex` and a link back to `/shop`.
  - Loading shows a skeleton matching the lead + grid card rhythm.
  - API failure shows an inline error alert with Retry (`InlineRetry`) without replacing the storefront shell.

#### Scenario: Listing page 1 and page 2 item counts

- **GIVEN** 40 Articles are published in `fa`
- **WHEN** a visitor opens `/blog` and then follows page `۲` (`/blog?page=2`)
- **THEN** page 1 renders 1 featured lead card + 18 smaller cards (19 total) and page 2 renders 18 smaller cards with no lead card, and page 3 renders the remaining 3 smaller cards

#### Scenario: Category page with no published articles in English

- **GIVEN** Blog category `buying-guides` has published Persian Articles but zero published English Articles
- **WHEN** a visitor opens `/en/blog/category/buying-guides`
- **THEN** the response is `200` with the localized empty state and `robots` `noindex,follow`

### Requirement: Dedicated Article reading page (Variant A)

`/blog/{slug}` and `/en/blog/{slug}` render the dedicated **Article reading page**:

- **Centered editorial header:** Breadcrumb (`Home › Blog › [Category] › [Title]`), Blog category pill linking to `/blog/category/{slug}`, H1 Article title, short description/lead, and dates:
  - Always show the locale's **Published** date (`publishedAt`, formatted in `Asia/Tehran` as Jalali with Persian digits in `fa`, Gregorian with Western digits in `en`).
  - Show **Last updated** (`contentUpdatedAt`) **only** when `contentUpdatedAt` falls on a later `Asia/Tehran` calendar day than `publishedAt`.
  - No per-admin author byline (single-brand attribution to Peyda / پیدا).
- **Cover image:** Wide `16:9` rounded cover (`rounded-shop-card`) delivered via `<NuxtImg>` (`/_media`), rendered eagerly with `loading="eager"`, `fetchpriority="high"`, explicit `width`/`height`, and localized cover `alt` to meet LCP ≤ 2.5 s and CLS ≤ 0.1.
- **Prose body:** Single-column centered reading measure (~680 px) rendered by the native Vue `BlogBodyRenderer` from the validated ProseMirror JSON AST (ADR-0035, **zero `v-html`**):
  - Supports H2, H3, paragraph, bullet list, ordered list, bold, italic, blockquote (inline-start border + `--shop-soft` surface), typed links, inline images (`<figure>` with `<NuxtImg loading="lazy">` + explicit dimensions + localized `alt` + optional `<figcaption>`), and inline **Perfume cards**.
  - Adjacent text runs sharing an identical link mark group into a single `<a>` / `<NuxtLink>`.
- **Typed links rendering:**
  - `perfume` link: renders `<NuxtLink :to="routes.perfume(currentSlug)">` using the Perfume's current canonical slug (zero 301 hop). If the Perfume is archived or draft, renders the anchor text as plain text (zero 404 link).
  - `shop` link: renders `<NuxtLink :to="localizedPath(path, locale)">` with no `rel="noopener noreferrer"`.
  - `external` link: renders `<a :href="href" rel="noopener noreferrer">`.

#### Scenario: Published and Last updated date display

- **GIVEN** an Article was first published on 24 Azar and edited on 28 Azar (Tehran time)
- **WHEN** the Persian Article page renders
- **THEN** both the Published date (`۲۴ آذر ۱۴۰۵`) and Last updated date (`۲۸ آذر ۱۴۰۵`) are shown in Persian digits
- **AND** an Article edited only on the same Tehran calendar day shows only the Published date (while JSON-LD still emits both `datePublished` and `dateModified`)

#### Scenario: Perfume linked in prose is later archived

- **GIVEN** an Article body contains a typed `perfume` link pointing to Perfume P
- **WHEN** Perfume P is archived and a guest loads the Article
- **THEN** the link text renders as plain text with no `<a>` tag and no 404 link

### Requirement: Inline Perfume cards

Each `perfumeCard` block inside the Article body renders **Style A (Horizontal Split Card)** hydrated server-side via `perfumeCards()` (live catalog data under the shared page cache):

- Visual layout: `--shop-surface` fill, `1px --shop-line` border, `rounded-shop-card`, square Perfume thumbnail (`<NuxtImg loading="lazy">`), localized Brand name, localized Perfume name, lowest enabled-size price ("From … Toman" / «از … تومان» — showing promoted price, crossed-out list price, and percentage badge when a Promotion is active), and an inverse pill CTA ("View perfume" / «مشاهده عطر») linking to `/perfume/{slug}` (or `/en/perfume/{slug}`).
- **Unavailable Perfume:** Remains visible with the localized Unavailable badge and link to its Perfume page (matching the catalog grid and mega menu).
- **Archived or draft Perfume:** Silently omitted from the rendered Article body (zero broken card or 404 link).

#### Scenario: Promoted and unavailable inline Perfume cards

- **GIVEN** an Article contains inline Perfume cards for a promoted available Perfume, an unavailable Perfume, and an archived Perfume
- **WHEN** the Article renders publicly
- **THEN** the promoted Perfume shows its promoted price, crossed-out list price and discount badge; the unavailable Perfume shows its Unavailable badge; and the archived Perfume card is omitted

### Requirement: Permanent 301 redirects on Article and Category slug changes

- Server middleware (`server/middleware/46.blog-redirect.ts`, matching `45.perfume-redirect.ts`) runs on `GET` and `HEAD` **before** page rendering and page caching:
  - A historical **Article** slug in `article_slugs` (`isCurrent = false`) answers **`301 Moved Permanently`** to `/blog/{currentSlug}` (or `/en/blog/{currentSlug}`) **only while that requested locale is currently `published`**. If that locale is `draft`, both current and historical slugs return `404` (never redirecting to a 404 target).
  - A historical **Blog category** slug in `blog_category_slugs` (`isCurrent = false`) answers **`301 Moved Permanently`** to `/blog/category/{currentSlug}` (or `/en/blog/category/{currentSlug}`), preserving valid `?page=N` query params.
- All dynamic blog `301` responses MUST explicitly set **`Cache-Control: public, max-age=300`** (preventing RFC 9110 indefinite heuristic browser caching if a slug is later reclaimed).
- If an Article or Category was hard-deleted, its slug rows are removed and old URLs return `404`.

#### Scenario: Published Article slug renamed

- **GIVEN** an Article published in `fa` (draft in `en`) changes its slug from `old-guide` to `winter-guide`
- **WHEN** a crawler requests `/blog/old-guide` and `/en/blog/old-guide`
- **THEN** `/blog/old-guide` returns `301` to `/blog/winter-guide` with `Cache-Control: public, max-age=300`
- **AND** `/en/blog/old-guide` returns `404`

### Requirement: Shared-cached SSR, bounded `ownCache`, and metadata

- `/blog`, `/blog/**`, `/en/blog`, and `/en/blog/**` are **SEO pages** (ADR-0023): server-rendered, identical HTML bytes for every visitor (zero session data, zero `Set-Cookie`, never `Vary: cookie`).
- Because Nitro `2.13.4` `swr` does not evict an already-cached `200` on a subsequent `404` revalidation and hashes unbounded query strings, Blog pages use `ownCache: true` in `shared/utils/route-rules.ts` backed by a **bounded in-process LRU cache** (`server/middleware/41.blog-page-cache.ts`, matching `40.shop-page-cache.ts`):
  - Fresh TTL 60 s, bounded capacity (200 entries), keyed by canonical path + valid positive integer `page` (unknown query params stripped from cache key), caching `200` responses only.
  - **Active eviction:** any admin Blog Article or Blog Category create/update/publish/unpublish/rename/delete clears the blog page cache immediately so unpublished/deleted Articles never serve stale cached `200` HTML.
- **Metadata & JSON-LD:**
  - `<title>` uses `seoTitle ?? title`; `<meta name="description">` and `og:description` use `metaDescription ?? shortDescription`; `og:image` uses the cover image's public URL, width, and height.
  - Canonical, `hreflang` (`fa-IR`, `en`, `x-default` when both locales are published; self-canonical only when single-locale), `X-Robots-Tag` overrides for unknown query params, and manual `BlogPosting` + `BreadcrumbList` JSON-LD (`shared/utils/blog-jsonld.ts`) follow `.specs/seo-and-performance/spec.md`.

## API contract

All public blog handlers live under `server/api/v1/public/blog/`, are public, read-only, unaudited, Zod-validated (`shared/schemas/blog-public.ts`), and listed on `PUBLIC_API_ALLOWLIST` / `PUBLIC_API_PATTERN_RULES` (`Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, no cookies).

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/public/blog/articles?locale=fa\|en&category=<slug>&page=<int>` | Paginated published Articles for `locale` (page 1: up to 19 items; page 2+: up to 18 items), active category list (categories with ≥ 1 published Article in `locale`), active category metadata (if filtered), `total`, `page`, `totalPages`. Returns `404` if `category` slug does not exist; returns `200` with `items: []` if category exists with 0 published Articles in `locale`. |
| `GET /api/v1/public/blog/articles/{slug}?locale=fa\|en` | Single published Article in `locale`: `slug`, `category`, `cover` (`url`, `width`, `height`, `alt`), `title`, `shortDescription`, `seoTitle`, `metaDescription`, `publishedAt`, `contentUpdatedAt`, `siblingPublished` (boolean — drives `hreflang` and footer language-switch fallback), `body` (validated ProseMirror JSON AST), `media` map (`bucket = 'public'` only: `url`, `width`, `height`), `perfumes` map (hydrated via `perfumeCards()` for inline cards and typed `perfume` links). Returns `404` if not published in `locale`. |

Client composables (`app/composables/blog/useBlogArticles.ts`, `useBlogArticle.ts`) use Vue Query (`@tanstack/vue-query`) with `$fetch` inside query functions and unconditional `onServerPrefetch` (preserving SSR hydration IDs).

## Constitution check

- **I. Minimal first:** Flat categories, no comments/likes/ratings/authors/search/RSS/TOC, reuses existing `perfumeCards()`, `/_media`, and `ownCache` patterns.
- **II. Guest browsing:** Fully public for guests and crawlers; zero auth required.
- **VI. Accessible, surface-aware UI:** Storefront uses `--shop-*` tokens and `components/shop/` / `components/design-system/`; light/dark and RTL/LTR supported; semantic landmarks, headings (H1 owned by page, H2/H3 in prose), required image alt text.
- **VII. Security:** Zero `v-html`, strict Zod AST storage, public media queries filtered to `bucket = 'public'`, CSP-safe JSON-LD (ADR-0025).
- **VIII. Performance & SEO:** Shared-cached SSR with active eviction, crawlable pagination, canonical/`hreflang`, automatic sitemap, `BlogPosting` + `BreadcrumbList` JSON-LD, LCP cover image (`fetchpriority="high"`), CLS ≤ 0.1.
- **IX. Data models before implementation:** Schema specified in `docs/architecture/data-model.md` and Zod contracts above.
- **X / XI. Frontend architecture:** TypeScript, composables + Vue Query, same-origin `/api/v1/public/blog/**`.
- **XII. Constrained public content:** Explicitly amended for Blog Articles (structured, typed rich-text JSON AST, still no general page builder).

## Verification and acceptance

- **Unit:** `shared/utils/blog-jsonld.ts` (`BlogPosting` + `BreadcrumbList`, `<` escaping, single-locale vs bilingual); `blog-page-cache` key normalization & pagination offsets (19 on p1, 18 on p2+); `BlogBodyRenderer` inline link-run grouping and archived-perfume omission; date display rule ("Last updated" shown only on later Tehran day).
- **Integration:** Public list/detail API contracts (draft hidden, single-locale 404 on unpublished sibling, live promoted/unavailable/archived Perfume card hydration, `bucket = 'public'` defense-in-depth); `46.blog-redirect.ts` 301s with `Cache-Control: public, max-age=300` and 404 on unpublished locale; `41.blog-page-cache.ts` eviction on unpublish/delete/rename; identical cached HTML for guest vs signed-in user.
- **Playwright + axe:** `/blog`, `/en/blog`, `/blog/category/{slug}`, `/blog/{slug}`, `/en/blog/{slug}` in light/dark and RTL/LTR on desktop and 390 px phone; zero hydration mismatches; zero `securitypolicyviolation` on production build; footer language-switch fallback to `/en/blog` when sibling locale is unpublished; zero Tiptap bytes in storefront bundles.
