# seo-and-performance

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Server rendering, images, pagination, indexes, structured data, and Core Web Vitals for public perfume pages, including the about and contact pages. Relocated from constitution 1.0.0 Principle VIII. The landing page uses the rendering mode in constitution Principle VIII.

## Requirements

### Requirement: Server-rendered catalog pages

Product, category, about and contact pages MUST be server-rendered (Nuxt SSR) for both SEO and first-paint speed. The landing page follows constitution Principle VIII.

#### Scenario: Product page is requested

- **WHEN** a client requests a product, category, about or contact page
- **THEN** Nuxt server-renders that page

### Requirement: Responsive images

Images MUST go through `@nuxt/image` with responsive sizing. `@nuxt/image` is declared in `package.json`. Dependency installation, lockfile generation, and compatibility still require verification in the complete repository before implementation or release.

**Implementation.** The public bucket holds one processed object per image (admin-media spec), so the storefront resizes it on request. The default `@nuxt/image` provider is the app's own `media` provider (`app/providers/media.ts`): it recognises a public media URL by the runtime `public.mediaBaseUrl` (handed over by `app/plugins/media-image.ts`) and points it at `/_media/<object key>?w=&h=&fit=&f=&q=`; any other source is left unchanged. The `/_media` route reads the object from the public bucket with the app's S3 identity (never an outbound fetch of a URL), resizes it without enlargement, re-encodes it (WebP by default, quality 75), keeps the result in a bounded in-process LRU (64 MiB), and answers `Cache-Control: public, max-age=31536000, immutable`, which is safe because public keys are random and never rewritten. Only plain public keys, sides of 1–2400 px, the formats `webp`/`jpeg`/`png` and the sharp fit names are accepted; anything else is a plain-text `400`, a missing object a plain-text `404`. There is no IPX route. Every `<NuxtImg>` states the size it is shown at: a fixed `width`/`height` for fixed boxes, or a `sizes` value in `@nuxt/image` syntax (`sm:50vw md:34vw lg:416px`, never an HTML media-query string, and starting at `sm:` because a bare first value yields a 1 px candidate).

#### Scenario: A product image is rendered

- **WHEN** a product image is shown
- **THEN** it is delivered through `@nuxt/image` with responsive sizing

#### Scenario: A card image is requested at its shown size

- **WHEN** a catalog card shows a 2400 px stored image about 416 CSS px wide
- **THEN** the browser receives a WebP variant from `/_media` near that width (or twice it on a high-density screen), not the stored original

#### Scenario: A variant request is out of bounds

- **WHEN** `/_media` is asked for a key outside the public namespace, a side over 2400 px or an unknown option
- **THEN** it answers `400` with a plain-text body and reads nothing from storage

### Requirement: Paginated and indexed lists

Public storefront catalog lists MUST use cursor-based pagination to support infinite scrolling in batches of up to 24 products, with stable deterministic ordering. Admin data tables MUST use explicit Previous/Next pagination controls with a default page size of 20 rows and no v1 page-size selector, except the FAQ management list which is non-paginated by decision. Columns and normalized search representations used for filtering/search MUST be indexed at the database level when supported by the chosen query strategy.

#### Scenario: A filtered catalog list is queried

- **WHEN** a shopper filters or searches a list
- **THEN** the list is paginated and the filtered or searched columns are indexed

### Requirement: Product metadata and crawler files

Product pages MUST emit Product/Offer structured data (schema.org) and per-page metadata via `useSeoMeta`; a sitemap and `robots.txt` MUST be generated. The existing `@nuxtjs/seo` module is declared in `package.json` and should be configured rather than duplicating sitemap/robots generation.

#### Scenario: A product page is crawled

- **WHEN** a product page is rendered for a crawler
- **THEN** it includes schema.org Product/Offer data and `useSeoMeta` metadata, and the site exposes a sitemap and `robots.txt`

### Requirement: Shop catalog indexing, canonical and hreflang

Only the plain catalog pages `/shop` and `/en/shop` (no query string) are indexable. Any `/shop` or `/en/shop` URL that carries a query string (search `q`, any filter, `sort`, `size`, `available`, or an unknown parameter) MUST render `noindex,follow` and a canonical URL pointing at the plain catalog page in the same locale. Only the plain pair carries the reciprocal `fa`/`en` `hreflang` annotations. `robots.txt` MUST NOT disallow `/shop` query URLs, so crawlers can see their `noindex`. The sitemap MUST list `/shop`, `/en/shop` and the current-slug URL of every published perfume in both locales, and MUST NOT list filtered catalog URLs, drafts, archived perfumes or historical slugs. Perfumes beyond the first catalog batch are discovered through the sitemap and the perfume pages themselves.

#### Scenario: Filtered catalog URL is crawled

- **WHEN** a crawler requests `/shop?brand=B&sort=cheapest`
- **THEN** the page returns its results with `noindex,follow` and a canonical of `/shop`

#### Scenario: Plain catalog URL is crawled

- **WHEN** a crawler requests `/en/shop`
- **THEN** the page is indexable, self-canonical, and declares `/shop` as its Persian `hreflang` pair

### Requirement: Shop server rendering and shared-cache key

The first batch of up to 24 results MUST be server-rendered for every valid `/shop` URL state, so a copied URL paints its results on first load. Nitro's default shared-cache key hashes the full URL including its query string, which makes cache cardinality unbounded; the `/shop` cache key MUST therefore be rebuilt. A `/shop` page is shared-cached (`swr`, 60 seconds) only when its query uses only the facet parameters `brand`, `note`, `occasion`, `gender`, `temperature`, `available` and `sort`; its cache key is the normalized form of those parameters (invalid or unknown values dropped, repeated values deduplicated and sorted, parameter order ignored, `sort` omitted when it equals the default), so equivalent URLs share one entry. A URL carrying `q`, `priceMin`, `priceMax` or `size`, or more than 10 facet values in total, MUST still be server-rendered but MUST NOT be shared-cached and MUST answer `Cache-Control: no-store`. Cached `/shop` HTML MUST NOT contain session, favorite or cart state (ADR-0023).

**Implementation.** Nitro route rules cannot carry a key function or a bypass, so the shop pages have no `swr` rule (`ownCache` in `shared/utils/route-rules.ts`). A server middleware serves them from a bounded in-process LRU cache (200 entries, 60 s fresh, then one stale answer while a background render refreshes it) keyed by the canonical state; a miss renders the canonical URL through the normal renderer as an anonymous visitor (only a per-process secret header is sent, never cookies); only a `200` is stored; and each response reports `X-Shop-Cache: hit|stale|miss|bypass`. Because junk parameters are normalized away, a URL whose parameters are all ignored shares the plain page's entry, so its `X-Robots-Tag: noindex, follow` is written per request in the `beforeResponse` hook (the SEO module writes its own header) and the page's own `robots` meta follows the URL it was rendered from.

#### Scenario: Equivalent facet URLs share one cache entry

- **WHEN** `/shop?gender=women&brand=B&utm_source=x` and `/shop?brand=B&gender=women` are requested
- **THEN** both resolve to the same shared-cache entry

#### Scenario: Search and price URLs are not cached

- **WHEN** `/shop?q=oud` or `/shop?priceMin=100000` is requested
- **THEN** the page is server-rendered with its first batch and `Cache-Control: no-store`

### Requirement: About and Contact pages

`/about`, `/en/about`, `/contact` and `/en/contact` are SEO pages (ADR-0023): server-rendered, shared-cached with `swr: 60`, with identical bytes for every visitor (no session, user name or per-visitor value in the HTML). The route-rule table (`SEO_PAGES` in `shared/utils/route-rules.ts`) lists a `contact` page beside `about`, and its mirror test covers both locales. Each page emits a localized `<title>` and description, Open Graph title and description, a canonical URL and the reciprocal `fa`/`en` `hreflang` pair; neither page emits schema.org markup in v1. The About page returns HTTP 404 with `noindex` while About has never been saved (`.specs/about-page/spec.md`); the Contact page is always indexable. The sitemap lists the Contact pair always and the About pair only while About is published (inferred default, recorded as unconfirmed in the decision log). The About hero image is the largest above-the-fold element: it is rendered eagerly with high fetch priority, explicit width and height and a reserved box, so it causes no layout shift. The Contact page reads site-info during server rendering so its details come with the first HTML (no skeleton and no layout shift).

#### Scenario: Contact page is requested by two visitors

- **WHEN** two different visitors, one signed in, request `/contact`
- **THEN** both receive the same cached HTML with no session data

#### Scenario: About was never saved

- **WHEN** a crawler requests `/about` before About is first saved
- **THEN** the response is HTTP 404 with `noindex` and the page is not in the sitemap

### Requirement: Perfume structured data details

The perfume page's `Product` structured data MUST use an `AggregateOffer` whose `lowPrice` and `highPrice` are the lowest and highest current prices over the globally enabled sizes. schema.org requires an ISO 4217 currency, so the markup MUST use `priceCurrency` `IRR` with each price converted from integer Toman to rial (Toman × 10); the conversion exists only in the structured-data builder and visible prices stay in Toman (`تومان`/`Toman`). `availability` is `InStock` for an available perfume and `OutOfStock` for an unavailable one; this is markup only and does not introduce stock tracking. `aggregateRating` MUST be emitted only when the perfume has at least one verified review, using the full-precision verified average and the verified count. Name, brand, description and primary image follow the active locale. The markup is emitted by the server-rendered page (and therefore by the dedicated page, never by the dialog).

#### Scenario: Unavailable perfume markup

- **WHEN** a published unavailable perfume's page is rendered
- **THEN** its `Product` data has `availability` `OutOfStock` and still lists its `AggregateOffer`

#### Scenario: No verified reviews

- **WHEN** a perfume has no verified review
- **THEN** its `Product` data has no `aggregateRating`

### Requirement: The product dialog emits no SEO tags

The product dialog (opened from the shop grid; see the shop-page spec) shares the canonical perfume URL and MUST NOT emit its own canonical, `hreflang`, structured data or meta tags. While open it MUST set the document title to the perfume's localized name and MUST restore the shop's title when it closes.

#### Scenario: Dialog opens and closes

- **WHEN** a shopper opens a perfume from the shop grid and later closes the dialog
- **THEN** the tab title shows the perfume name while it is open and the shop title again after closing

### Requirement: Core Web Vitals are acceptance criteria

Core Web Vitals (LCP, CLS, INP) MUST be acceptance criteria on relevant specs, not optional polish.

#### Scenario: A public page spec is accepted

- **WHEN** a spec covers a public product, category, or landing page
- **THEN** LCP, CLS, and INP are part of that spec's acceptance criteria

### Requirement: Blog SEO, crawlers, sitemap, structured data, caching and site verification

*(Added 2026-12-19, wayfinder map GitHub #473, tickets #474, #478, #479.)*

- **URLs, canonicals and pagination:** `/blog` and `/en/blog` (listing), `/blog/category/{slug}` and `/en/blog/category/{slug}` (clean indexable category hubs backed by `blog_category_slugs` 301 redirects on rename), and `/blog/{slug}` and `/en/blog/{slug}` (Article pages backed by `article_slugs` 301 redirects on published slug rename) are server-rendered SEO pages. Listing and category pages use crawlable numbered `<NuxtLink>` pagination (`?page=2+`: 19 items on page 1 with the lead card, 18 on pages 2+); `?page=2+` is self-canonical and `index,follow`, while page 1 canonicalizes to the clean path without `?page=1`. An empty `/blog` or empty category page in the active locale renders `noindex,follow`. Any unknown query parameter (e.g. `?utm_source=x`) canonicalizes to the clean URL (or clean `?page=N`) and emits `X-Robots-Tag: noindex, follow` via a `beforeResponse` hook (overriding `@nuxtjs/robots`'s default header).
- **Reciprocal `hreflang`:** Published bilingual Articles emit absolute self-canonical plus reciprocal `hreflang="fa-IR"` (`/blog/{slug}`), `hreflang="en"` (`/en/blog/{slug}`), and `hreflang="x-default"` (`/blog/{slug}`). A single-locale published Article emits self-canonical only and **no** `hreflang` pointing to the unpublished `404` sibling. Blog listing and category pages emit reciprocal `fa-IR` / `en` / `x-default` `hreflang` on page 1 whenever both locales are indexable.
- **Automatic sitemap (`/sitemap.xml`):** `server/api/__sitemap__/urls.ts` lists `/blog` and `/en/blog` (each locale once ≥ 1 Article is published there), `/blog/category/{slug}` and `/en/blog/category/{slug}` (only while ≥ 1 Article is published in that category and locale), and every published Article locale URL with `lastmod = contentUpdatedAt.toISOString()`. Bilingual Articles emit explicit `alternatives` (`fa-IR`, `en`, `x-default`); single-locale Articles pass absolute `loc` + explicit `_sitemap` so `@nuxtjs/sitemap` never generates broken/self-only `<xhtml:link>` tags or false cross-pairings. Drafts, unpublished locales, deleted Articles, historical slugs, `?page=2+`, and query variants are never listed. `sitemap.cacheMaxAgeSeconds` MUST be set to **60 seconds**.
- **Crawler access (`robots.txt`):** `@nuxtjs/robots` MUST keep `blockAiBots: false` (its built-in list blocks `OAI-SearchBot`) and `disallowNonIndexableRoutes: false` (would emit `Disallow: /admin/*`, violating the admin 404 gate). `/robots.txt` MUST allow `Googlebot`, `Bingbot`, and `OAI-SearchBot` to crawl all public storefront and blog routes (`User-agent: * / Disallow:` + `Sitemap:`) and MUST NEVER mention `/admin`.
- **Structured data:** Published Article pages emit manual JSON-LD (`shared/utils/blog-jsonld.ts`, escaping `<` as `\u003c`, CSP-safe under ADR-0025) for **`BlogPosting`** (`headline`, `description`, `image`, `datePublished`, `dateModified`, `inLanguage`, `articleSection`, `author`/`publisher` as Peyda `Organization`, `mainEntityOfPage`) and **`BreadcrumbList`** (`Home › Blog › Category › Article`). Blog listing and category pages emit **`BreadcrumbList`**.
- **Bounded `ownCache` and 301 redirect headers:** `/blog/**` and `/en/blog/**` use `ownCache: true` in `shared/utils/route-rules.ts` backed by a bounded in-process LRU cache (60 s TTL, normalized canonical key, caching `200` only) that is **explicitly evicted on every admin Blog Article or Category mutation** (mitigating Nitro `2.13.4` stale-200 retention on unpublish/delete). Dynamic blog `301` slug redirects run in server middleware before rendering and MUST emit `Cache-Control: public, max-age=300` (preventing RFC 9110 indefinite browser redirect caching on reclaimed slugs).
- **Core Web Vitals:** Article cover images render eagerly (`fetchpriority="high"`, explicit width/height, reserved aspect box); inline article images use `loading="lazy"` with explicit dimensions.
- **Google Search Console & Bing Webmaster Tools verification:** Optional runtime public env vars `NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION` (`<meta name="google-site-verification" content="...">`, for GSC URL-prefix property; Domain properties use DNS TXT) and `NUXT_PUBLIC_BING_SITE_VERIFICATION` (`<meta name="msvalidate.01" content="...">`) are trimmed and omitted when blank, following `NUXT_PUBLIC_ENAMAD_CODE`.

#### Scenario: OAI-SearchBot and Googlebot crawlability

- **WHEN** a client requests `/robots.txt`
- **THEN** both `Googlebot` and `OAI-SearchBot` are allowed on `/` and `/blog`, the `Sitemap:` directive is present, and `/admin` does not appear anywhere in the response

#### Scenario: Single-locale Article hreflang and sitemap

- **GIVEN** an Article is published in `fa` only (`en` is `draft`)
- **WHEN** `/blog/{slug}` and `/sitemap.xml` are generated
- **THEN** `/blog/{slug}` emits a self-canonical and no `hreflang` link to `/en/blog/{slug}`
- **AND** `/sitemap.xml` includes `/blog/{slug}` without an `/en/blog/{slug}` alternate

#### Scenario: Verification meta tags configured vs blank

- **WHEN** `NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION` and `NUXT_PUBLIC_BING_SITE_VERIFICATION` are set, and then when both are blank
- **THEN** `<meta name="google-site-verification">` and `<meta name="msvalidate.01">` render in `<head>` only when configured and are omitted when blank


## Privacy, browser storage, and notice UX

V1 MUST NOT display a cookie/consent banner or consent-preferences UI. The browser-local cart is stored for seven days after its latest save, and Popular ranking uses anonymous first-party events under `.specs/catalog-browsing/spec.md`; no third-party analytics service is used. The bilingual privacy-policy content MUST accurately disclose these storage/measurement practices and their purposes. Do not add a cookie-consent platform or third-party analytics without an explicitly approved future scope. This product UX decision does not replace applicable legal/privacy review.
