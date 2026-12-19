# Blog technical SEO: `@nuxtjs/seo`, crawlers, structured data, verification and `swr` redirects

Research for [Verify `@nuxtjs/seo`, crawler rules, Schema.org `Article`/`BlogPosting` and GSC/Bing verification contracts](https://github.com/default64bit/Perfume-Shop/issues/474) (part of map [#473](https://github.com/default64bit/Perfume-Shop/issues/473)), 2026-12-19. Every claim below is verified against official primary documentation or the exact package versions pinned in `pnpm-lock.yaml` (`@nuxtjs/seo@5.3.16`, `@nuxtjs/robots@6.2.4`, `@nuxtjs/sitemap@8.6.2`, `nuxt-schema-org@6.4.3`, `nuxt-seo-utils@8.6.1`, `nuxt-site-config@4.2.3`, `@nuxtjs/i18n@10.6.0`, `nitropack@2.13.4`, `h3@1.15.11`, `unhead@3.4.3`) and the current repository on `develop`.

**Summary of key constraints for downstream specs.**
1. **No AI-bot blocking is active today**, and `/admin` is currently absent from `/robots.txt` — downstream config MUST keep `robots.blockAiBots` off (its built-in list blocks `OAI-SearchBot`) and `robots.disallowNonIndexableRoutes` off (it would emit `Disallow: /admin/*`, violating the admin 404 gate).
2. **`@nuxtjs/sitemap@8.6.2` has three gotchas for bilingual articles**: (a) it caches sitemaps for **10 minutes** (`cacheMaxAgeSeconds: 600`, `swr: true`); (b) automatic `hreflang` pairing matches only identical `pathWithoutPrefix`, so **distinct per-locale slugs require explicit `alternatives`**, while **unrelated single-locale articles sharing a slug would be falsely cross-paired** unless prevented; (c) relative single-locale entries still get auto-generated self `alternatives` unless passed as absolute URLs with explicit `_sitemap` or cleaned in `sitemap:resolved`.
3. **`nuxt-seo-utils@8.6.1` whitelists `category` (and `page`, `sort`, `q`, `filter`, `search`, `tag`) in `canonicalQueryWhitelist` by default**, so `/blog?category=...` will NOT collapse its canonical to `/blog` unless overridden.
4. **Structured data:** Under ADR-0025 (`server/utils/csp.ts`), `<script type="application/ld+json">` is a non-executable data block and needs no CSP hash under either manual JSON-LD or `nuxt-schema-org`. `nuxt-schema-org@6.4.3` is already active with `defaults: true` (`WebSite` + `WebPage` on every SSR page) and its `articleResolver` silently truncates `headline` at 110 characters; a pure manual builder (`shared/utils/blog-jsonld.ts`) matching `shared/utils/perfume-jsonld.ts` gives full control and clean unit testing.
5. **Redirects & `swr`:** `server/middleware/*` runs **before** Nitro's `router.handler` `swr` cache, so slug-change `301` redirects take effect immediately without stale `200` HTML, and Nitro never caches `404`s. However, **`nitropack@2.13.4` does NOT evict an already-cached `200` entry when background SWR revalidation returns `404`** (unpublishing hazard), and `h3`'s `sendRedirect(..., 301)` omits `Cache-Control` (RFC 9110 heuristic-caching hazard on reverted slugs).

---

## 1. Crawlers and `robots.txt`

### What our installed `@nuxtjs/seo@5.3.16` / `@nuxtjs/robots@6.2.4` emits right now

* **Module wiring:** `@nuxtjs/seo@5.3.16` installs `@nuxtjs/robots@6.2.4`, `@nuxtjs/sitemap@8.6.2`, `nuxt-schema-org@6.4.3`, `nuxt-seo-utils@8.6.1`, and `nuxt-site-config@4.2.3` (`@nuxtjs/seo/dist/module.mjs`, `pnpm-lock.yaml`). `nuxt.config.ts` currently defines no `robots:` block; only `seo: { automaticTwitterTags: false }` and `sitemap: { sources: ["/api/__sitemap__/urls"] }` are set (`nuxt.config.ts:240-247`).
* **Merging `public/_robots.txt`:** `@nuxtjs/robots@6.2.4` defaults to `mergeWithRobotsTxtPath: true`, `robotsTxt: true`, `credits: true`, `cacheControl: "max-age=14400, must-revalidate"` (`@nuxtjs/robots/dist/module.mjs:188-206`). At build/setup time it reads `public/_robots.txt` (currently `User-Agent: *\nDisallow:`, `public/_robots.txt:1-2`), parses its groups, and deletes `_robots.txt` from `output.publicDir` (`@nuxtjs/robots/dist/module.mjs:265-373`) so only the Nitro `/robots.txt` route serves the file.
* **Sitemap injection:** `@nuxtjs/sitemap@8.6.2` hooks `robots:config` and pushes `/sitemap_index.xml` whenever multi-sitemap mode is active (auto-enabled by `@nuxtjs/i18n`, `@nuxtjs/sitemap/dist/module.mjs:908-913`). At request time `robots-txt.js` resolves it to an absolute URL using `site.url` (`@nuxtjs/robots/dist/runtime/server/routes/robots-txt.js:23-25`).
* **Indexability gating:** `getSiteIndexable` returns `true` when `site.indexable === true` or `site.env === "production"` (`nuxt-site-config/dist/runtime/server/composables/getSiteIndexable.js:2-6`). Outside production (unless `?mockProductionEnv=true` is passed in dev/debug), `/robots.txt` returns `User-agent: *\nDisallow: /` with no `Sitemap:` line (`robots-txt.js:11-21`).
* **Exact production `/robots.txt` emitted today** (from `generateRobotsTxt` in `@nuxtjs/robots/dist/util.mjs:706-728` and `robots-txt.js:39-57`):
  ```txt
  # START nuxt-robots (indexable)
  User-agent: *
  Disallow: 

  Sitemap: https://<SITE_DOMAIN>/sitemap_index.xml
  # END nuxt-robots
  ```
  Served with `Content-Type: text/plain; charset=utf-8` and `Cache-Control: max-age=14400, must-revalidate` in production (`no-store` in dev/test; `robots-txt.js:58-59`).

### Default AI-bot behavior and critical config guardrails

* **Verified default:** `blockNonSeoBots` defaults to `false` and `blockAiBots` is unset (falsy) in `@nuxtjs/robots@6.2.4` (`@nuxtjs/robots/dist/module.mjs:195,248-259`). **No AI bots are blocked today.**
* **CRITICAL guardrail — never enable `robots.blockAiBots: true`:** The built-in `AiBots` constant in `@nuxtjs/robots@6.2.4` (`@nuxtjs/robots/dist/util.mjs:19-67`) includes **both** `"GPTBot"` and `"OAI-SearchBot"` (plus `"ChatGPT-User"`, `"ClaudeBot"`, `"Claude-SearchBot"`, `"PerplexityBot"`, etc.). Enabling `blockAiBots: true` would block `OAI-SearchBot` and violate the product requirement from [#473](https://github.com/default64bit/Perfume-Shop/issues/473) that the blog be crawlable by `OAI-SearchBot`.
* **CRITICAL guardrail — never enable `robots.disallowNonIndexableRoutes: true`:** It defaults to `false` (`@nuxtjs/robots/dist/module.mjs:201`). If enabled, lines `414-424` iterate `nuxt.options.routeRules` and copy every non-indexable route into `User-agent: * / Disallow:` — which would emit `Disallow: /admin/*` and `Disallow: /en/admin/*` (plus `buildAssetsDir`), **leaking the existence of `/admin`** in violation of the admin 404 gate (`server/utils/admin-gate.ts:7-21`, `.specs/admin-shell/spec.md`).

### OpenAI official crawler contract (`OAI-SearchBot` vs `GPTBot` vs `ChatGPT-User`)

Per [OpenAI's official crawler documentation][openai-bots]:

| User-agent token | Purpose | `robots.txt` governance & operational facts |
| --- | --- | --- |
| `OAI-SearchBot` | Indexes and surfaces websites in ChatGPT's search results / citations. | Managed **independently** from `GPTBot`. Opting out removes the site from ChatGPT search answers (navigational links may still appear). `robots.txt` changes take **~24 hours** to propagate. IP list: [`openai.com/searchbot.json`][openai-searchbot-ip]. `robots.txt` requests may add a `robots.txt;` marker to the UA string. |
| `GPTBot` | Crawls public web content that may be used to train OpenAI's generative AI foundation models. | Managed **independently** from `OAI-SearchBot`. Disallowing `GPTBot` does **not** exclude a site from ChatGPT Search. If both bots are allowed, OpenAI notes one crawl's results may be used for both purposes. IP list: [`openai.com/gptbot.json`][openai-gptbot-ip]. |
| `ChatGPT-User` | On-demand fetches triggered directly by a user in ChatGPT, Custom GPTs, or GPT Actions. | Not an automated crawler and **not** used to determine Search eligibility; because actions are user-initiated, `robots.txt` rules may not apply. IP list: `https://openai.com/chatgpt-user.json`. |
| `OAI-AdsBot` | Validates landing pages submitted as ads on ChatGPT (not used for foundation-model training). | Only visits ad landing pages. |

* **Implication for Peyda:** With our current `User-agent: * / Disallow:` rule, `Googlebot`, `OAI-SearchBot`, and `GPTBot` are all allowed across public storefront and blog pages. If the product owner later wants to opt out of AI model training while keeping ChatGPT Search visibility, configure an explicit `GPTBot`-only disallow group (and keep `OAI-SearchBot` allowed) rather than using `blockAiBots`. (OpenAI's IP ranges are not currently firewalled by `Caddyfile`; if WAF/rate-limiting is ever added in front of Caddy, avoid blocking `searchbot.json` ranges.)

### Google `robots.txt`, `noindex`, and `X-Robots-Tag` interaction

* Per [Google Search Central — Block Search indexing with `noindex`][google-noindex] and [Introduction to `robots.txt`][google-robots-intro]:
  * Google **does not support** `Noindex:` rules inside `robots.txt` ([robots.txt specification][google-robots-spec]).
  * **For `noindex` (HTML `<meta name="robots">` or HTTP `X-Robots-Tag`) to take effect, the URL MUST remain crawlable in `robots.txt`.** Blocking a URL with `Disallow:` prevents Googlebot from reading its `noindex` directive and allows URL-only indexing from inbound links.
* **Preserving our existing `/shop` rule and extending to `/blog`:**
  * Keeping `User-agent: * / Disallow:` (no path disallows) preserves `/shop` query `noindex,follow` (verified by `tests/e2e/shop-seo.spec.ts:66-68`) and hides `/admin` (which answers HTTP 404 + `X-Robots-Tag: noindex` via `server/utils/admin-gate.ts`).
  * **Important `@nuxtjs/robots` header-override mechanic:** `@nuxtjs/robots/dist/runtime/server/middleware/injectContext.js:12-17` writes `X-Robots-Tag: index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1` on every non-excluded page in production. That is why the repo already uses `beforeResponse` Nitro plugins (`server/plugins/private-page-robots.ts` and `server/plugins/shop-page-robots.ts`) to make `noindex` / `noindex, follow` the last word on `X-Robots-Tag`.
  * **Requirement for `/blog`:** Any blog URL that should be `noindex, follow` (for example, unknown query parameters or category-filtered `/blog?category=...` if filtered blog URLs are `noindex`) MUST set **both** `<meta name="robots" content="noindex, follow">` AND override `X-Robots-Tag` in a `beforeResponse` hook — otherwise `X-Robots-Tag: index, follow, ...` from `@nuxtjs/robots` will conflict with the HTML meta tag. Similarly, 404 article pages must ensure `X-Robots-Tag: noindex` (or rely on HTTP 404 status, which search engines do not index).

---

## 2. Sitemaps and bilingual `hreflang`

### How our installed `@nuxtjs/sitemap@8.6.2` handles i18n and dynamic sources

In `nuxt.config.ts:245-268`, `@nuxtjs/i18n@10.6.0` configures `defaultLocale: "fa"`, `strategy: "prefix_except_default"`, and locales `fa` (`language: "fa-IR"`) and `en` (`language: "en"`).

* **Auto-mapped multi-sitemap layout:** `nuxtseo-shared/dist/i18n.mjs:89-103` normalizes each locale to `_hreflang = locale.language || locale.code` and `_sitemap = locale.language || locale.code`, producing `"fa-IR"` and `"en"`. `@nuxtjs/sitemap@8.6.2/dist/module.mjs:860-909` therefore enables `isI18nMapped = true` and `usingMultiSitemaps = true`:
  * `/sitemap.xml` redirects to `/sitemap_index.xml` (`module.mjs:971`).
  * `/sitemap_index.xml` lists `/__sitemap__/fa-IR.xml` and `/__sitemap__/en.xml`.
  * Global `sources: ["/api/__sitemap__/urls"]` is inherited by both child sitemaps (`includeAppSources: true`, `module.mjs:900-902`, `builder/sitemap.js:12`).
* **Sitemap caching (10-minute default):** `@nuxtjs/sitemap@8.6.2` defaults to `cacheMaxAgeSeconds: 600` (`module.mjs:696`) and wraps URL resolution in `defineCachedFunction` with `swr: true`, `base: "sitemap"`, `group: "sitemap"`, `name: "sitemap:resolved-urls"` (`runtime/server/cache.js:6-27`, `builder/sitemap.js:70-86`). Caching is bypassed only in dev/prerender, and failed source fetches are never cached (`validate` rejects `failedSources.length > 0`).
  * **Implication:** In production, publishing, unpublishing, or renaming an Article takes up to **10 minutes + one SWR refresh** to appear in `/__sitemap__/*.xml` unless either (a) `sitemap.cacheMaxAgeSeconds` is lowered (e.g., `60` to match `SEO_SWR_SECONDS`), or (b) admin publish/unpublish/slug-change mutations explicitly invalidate the Nitro `sitemap` cache keys (or both).

### Exact `resolveSitemapEntries` behavior for bilingual vs single-locale Articles

From `@nuxtjs/sitemap@8.6.2/dist/runtime/server/sitemap/builder/entries.js:62-158`, `urlset/normalise.js:112-125`, and `builder/xml.js:24-32`:

1. **Both Persian and English published (same slug OR distinct per-locale slugs):**
   * Line `95` checks `if (!e._i18nTransform && !e.alternatives?.length)`.
   * When `/api/__sitemap__/urls` returns **explicit `alternatives`** on both entries:
     ```ts
     // Persian entry -> routed to /__sitemap__/fa-IR.xml
     {
       loc: faPath,
       lastmod: faUpdatedAt.toISOString(),
       _sitemap: "fa-IR",
       alternatives: [
         { hreflang: "fa-IR", href: faPath },
         { hreflang: "en", href: enPath },
         { hreflang: "x-default", href: faPath },
       ],
     }
     // English entry -> routed to /__sitemap__/en.xml
     {
       loc: enPath,
       lastmod: enUpdatedAt.toISOString(),
       _sitemap: "en",
       alternatives: [
         { hreflang: "fa-IR", href: faPath },
         { hreflang: "en", href: enPath },
         { hreflang: "x-default", href: faPath },
       ],
     }
     ```
     `@nuxtjs/sitemap` preserves `alternatives` verbatim, resolves relative `href`s against `site.url` (`normalise.js:113-124`), deduplicates by `hreflang`, and emits `<xhtml:link rel="alternate" hreflang="..." href="..." />` under `<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml">` (`builder/xml.js:11,24-32`).
   * **Why explicit `alternatives` are mandatory if per-locale slugs can differ:** Auto-grouping (`entries.js:88-90`) keys `withoutPrefixPaths` solely on exact `pathWithoutPrefix`. If Persian is `/blog/راهنمای-عود` (or `/blog/oud-guide-fa`) and English is `/en/blog/oud-guide`, omitting `alternatives` leaves the two entries unpaired with **no reciprocal links**.
2. **Single-locale Article (Persian-only OR English-only) — two verified traps in `entries.js`:**
   * **Trap A — Auto-generated self `alternatives` on relative URLs:** If `alternatives` is omitted or `[]`, `!e.alternatives?.length` is `true` (`entries.js:95`), so `@nuxtjs/sitemap` STILL injects `<xhtml:link>` tags (`fa-IR` + `x-default` for a Persian-only URL; `en` for an English-only URL). Even `_i18nUnlocalized: true` still runs the self-alternative loop (`entries.js:97`).
   * **Trap B — False cross-pairing on slug collision:** If slugs are unique *per locale* rather than globally, an unrelated Persian-only Article at `/blog/oud` and English-only Article at `/en/blog/oud` share `pathWithoutPrefix === "/blog/oud"`. Without explicit handling, `withoutPrefixPaths["/blog/oud"]` (`entries.js:89-90`) would **falsely link two completely different articles as translations of each other**.
   * **Clean workaround verified in `entries.js:72` & `builder/sitemap.js:56-68`:** Passing an **absolute URL** in `loc` (resolved with `site.url`) together with an explicit `_sitemap: "fa-IR"` or `_sitemap: "en"` hits `if (_e._abs && !_e._i18nTransform) continue;` (`entries.js:72`), completely bypassing `withoutPrefixPaths` and emitting **zero** `<xhtml:link>` tags for single-locale entries while still placing each URL in the exact locale child sitemap (`builder/sitemap.js:61-65`). Alternatively, a `sitemap:resolved` Nitro hook can strip `alternatives` on entries flagged as single-locale.
3. **Static `/blog` and `/en/blog` listing pages:** Auto-discovered from `nuxt:pages` into `fa-IR.xml` and `en.xml` with reciprocal `fa-IR`, `en`, and `x-default` (`/blog`) alternatives. (If an empty locale's `/blog` ever returns `404` or `noindex`, filter it out in a `sitemap:resolved` hook — note that `/about` currently has the same spec requirement in `.specs/seo-and-performance/spec.md`.)

### Primary search-engine rules for `hreflang` and canonicals

* **Google Search Central** ([Localized versions of your pages][google-localized], [Consolidate duplicate URLs][google-canonical]):
  * **Equivalence of methods:** HTML `<link rel="alternate" hreflang="...">`, HTTP `Link` headers, and Sitemap `<xhtml:link>` are equivalent. Emitting both HTML `<link>` and Sitemap `<xhtml:link>` is permitted and common in Nuxt setups, provided both declare the **exact same cluster of URLs** without conflicts.
  * **Reciprocity and self-reference:** Every page in a localized cluster MUST list **itself and every alternate** with **fully qualified URLs** (`https://...`). Missing return links cause Google to ignore the cluster.
  * **Canonical independence:** Every localized version MUST declare a **self-referencing `rel="canonical"`** (Persian canonicalizes to Persian; English canonicalizes to English — never cross-locale). Never include `404`, `301`, or `noindex` URLs in `hreflang`.
  * **Language/region codes (`fa-IR` vs `fa`, `en`):** ISO 639-1 language + optional ISO 3166-1 Alpha-2 region. `fa-IR` targets Persian speakers in Iran; `en` targets English speakers globally. Our codebase already standardizes on `fa-IR`, `en`, and `x-default` (pointing to Persian) across `nuxt.config.ts:253-265`, `shared/utils/route-rules.ts:235-253`, `shared/utils/perfume-jsonld.ts:52-60`, `shared/utils/about-page.ts:19-25`, and `shared/utils/contact-page.ts:34-40`. Keeping `fa-IR` / `en` / `x-default` for Blog preserves site-wide parity with `@nuxtjs/i18n` and `@nuxtjs/sitemap`. *(Note: if the shop ever expands beyond Iran to Dari/Tajik or diaspora Persian audiences, switching `fa-IR` to `fa` would be a site-wide i18n change, not blog-only.)*
  * **`x-default`:** Recommended fallback for unmatched browser languages/regions. On bilingual Articles (both locales published), point `x-default` to the Persian canonical URL (consistent with all existing storefront pages).
  * **Single-locale Articles:** Google documents `hreflang` strictly for pages with multiple localized versions. A single-locale Article MUST have a self-referencing canonical, MUST NOT reference an unpublished/404 alternate locale, and should emit **no** `hreflang` or `x-default` tags (HTML or Sitemap) until both locales are published.
* **Bing Webmaster Tools** ([Webmaster Guidelines][bing-guidelines], [Sitemaps Help][bing-sitemaps]):
  * Bing supports standard XML sitemaps (up to 50,000 URLs per file, with sitemap indexes) and places high weight on accurate ISO 8601 `<lastmod>` timestamps for recrawl prioritization and AI search freshness.
  * For language/locale targeting, Bing uses HTML `<html lang="...">` (already emitted by `app/composables/useRootAttributes.ts:20` as `fa-IR` / `en`), clean locale URL prefixes, canonical tags, and `hreflang`. Keeping `<html lang>`, `hreflang`, and sitemap `<lastmod>` consistent satisfies both Google and Bing.
* **CRITICAL codebase caveat — `nuxt-seo-utils@8.6.1` `canonicalQueryWhitelist`:**
  * `nuxt-seo-utils@8.6.1/dist/module.mjs:1108-1116` sets the default `canonicalQueryWhitelist` to `["page", "sort", "filter", "search", "q", "category", "tag"]`, and `applyDefaults.js:23-35` + `canonicalUrl.js:20-26` keep any whitelisted query param inside `<link rel="canonical">` and `<meta property="og:url">`.
  * **Consequence for `/blog` category filtering:** If the blog listing filters via `/blog?category=<slug>`, `nuxt-seo-utils` will emit `canonical="https://.../blog?category=<slug>"` by default. If filtered blog URLs are intended to be `noindex,follow` canonicalized to `/blog` (matching `/shop`), the blog listing page MUST explicitly override `rel="canonical"` (or narrow `seo.canonicalQueryWhitelist` in `nuxt.config.ts`). Conversely, if categories use dedicated indexable paths (`/blog/category/<slug>`), self-canonicals work cleanly with zero query-string ambiguity.

---

## 3. Structured data (`Article` / `BlogPosting` and `BreadcrumbList`)

### Google Search Central and Schema.org definitions

* **Type choice — `BlogPosting` vs `Article`:** In Schema.org's hierarchy, `Thing > CreativeWork > Article > SocialMediaPosting > BlogPosting` ([`schema.org/BlogPosting`][schema-blogposting], [`schema.org/Article`][schema-article]). [Google Search Central — Article structured data][google-article] (last updated 2026-09-08 UTC) explicitly supports `Article`, `NewsArticle`, and `BlogPosting` equivalently. **`BlogPosting` is the most specific accurate type** for Peyda's editorial blog articles.
* **Required vs recommended properties (Google Search Central):**
  * **Required properties:** **None** — Google states *"There are no required properties; instead, add the properties that apply to your content"* ([Google Article docs][google-article]).
  * **Google-recommended properties:**

| Property | Expected type | Primary-source rules & Peyda Blog mapping |
| --- | --- | --- |
| `headline` | `Text` | Article title. Google advises keeping titles concise so they do not truncate on small devices (no hard 110-char limit in Google's current spec). |
| `image` | `URL` or `ImageObject` (single or array) | Must represent the article (not a generic site logo), be crawlable/indexable, use a supported format (JPEG/PNG/WebP), and have **at least 50,000 pixels (`width × height`)**. Google recommends providing multiple high-resolution crops in **`16x9`, `4x3`, and `1x1`** aspect ratios. Because Peyda's `/_media` route resizes stored public images on demand up to 2400 px (`fit=cover`, `.specs/seo-and-performance/spec.md`), a single high-res cover image can emit three `/_media` variant URLs (`16:9`, `4:3`, `1:1`, e.g., `1200×675`, `1200×900`, `1200×1200`) or the canonical cover URL when `width × height >= 50,000`. |
| `datePublished` | `DateTime` | First publication timestamp in **ISO 8601 with timezone** (e.g., `2026-12-19T08:00:00Z`). Google warns that omitting the timezone falls back to Googlebot's timezone. Persisted UTC timestamps formatted via `Date.prototype.toISOString()` satisfy this directly. |
| `dateModified` | `DateTime` | Most recent substantive modification timestamp in **ISO 8601 with timezone**. Omit or equal `datePublished` until updated. |
| `author` | `Organization` (or `Person`) | Google's [Author markup best practices][google-article] explicitly support `Organization` for brand/editorial attribution: `{ "@type": "Organization", "name": "...", "url": "https://<origin>/" }`. Put **only** the brand name in `name` (no "Written by" prefix) and include `url`. Matches [#473](https://github.com/default64bit/Perfume-Shop/issues/473)'s confirmed single-brand attribution to **Peyda / پیدا** (use localized brand name + localized homepage URL). |

* **Additional Schema.org properties useful on `BlogPosting`** ([`schema.org/BlogPosting`][schema-blogposting], [`schema.org/Article`][schema-article]):
  * `publisher`: `{ "@type": "Organization", "name": "<localized brand name>", "url": "<localized site root>" }` (optionally with `logo: { "@type": "ImageObject", "url": "<absolute logo URL>" }` if a stable raster logo asset exists). Shown alongside `author` in Google's author best-practices example; harmless and aids brand entity linking.
  * `description`: Localized article excerpt / meta description (`Text`).
  * `inLanguage`: BCP 47 tag matching `<html lang>` (`"fa-IR"` for Persian, `"en"` for English).
  * `articleSection`: Localized Blog category name (`Text`), emitted when the article belongs to a category.
  * `mainEntityOfPage`: `{ "@type": "WebPage", "@id": "<canonical article URL>" }` (or the canonical URL string). Explicitly designates the `BlogPosting` as the primary subject of the URL — especially helpful when an article contains inline Perfume cards.
  * **Inline Perfume cards:** Do **not** emit `Product` JSON-LD for inline Perfume cards inside articles; `Product` structured data belongs exclusively on `/perfume/[slug]` (`.specs/seo-and-performance/spec.md`).
* **`BreadcrumbList` structured data** ([Google BreadcrumbList docs][google-breadcrumb]):
  * **Required properties** (must have **at least 2 `ListItem` entries** and match the visible breadcrumb trail):
    * `@type: "BreadcrumbList"`
    * `itemListElement`: ordered array of `{ "@type": "ListItem", "position": 1..N, "name": "<visible label>", "item": "<absolute URL>" }`.
    * `item` is required on every ancestor item and optional on the final/current item (Google defaults the last item to the page's URL if omitted).
    * Example trail for an article: Home (`/`) → Blog (`/blog`) → [Category, only if visibly rendered in the breadcrumb] → Article Title.

### Manual JSON-LD vs `nuxt-schema-org@6.4.3` under ADR-0025 CSP

* **CSP compatibility (both are safe):**
  * Per [HTML Living Standard §4.12.1][html-script] and ADR-0025 (`docs/adr/0025-csp-for-shared-cached-pages.md:14`), `<script type="application/ld+json">` is a non-executable data block — browsers never execute it and CSP `script-src` does not govern it.
  * `server/utils/csp.ts:34,63-64` explicitly skips `NON_EXECUTABLE_SCRIPT_TYPES = /^(application\/(ld\+)?json|text\/(plain|template))$/i` in `extractInlineHashes` (verified by `tests/unit/server/csp.test.ts:44-47`).
  * Therefore, **neither manual JSON-LD nor `nuxt-schema-org` requires a CSP hash, alters the CSP header, or breaks `swr` deterministic replay.**
* **What `nuxt-schema-org@6.4.3` already emits right now:**
  * `@nuxtjs/seo@5.3.16` enables `nuxt-schema-org@6.4.3` by default (`enabled: true`, `defaults: true`, `reactive: nuxt.options.dev || !nuxt.options.ssr`, `nuxt-schema-org/dist/module.mjs:89-99`).
  * In production SSR (`reactive: false`), `nuxt-schema-org` runs **server-only**, tree-shakes its composables from client bundles (`module.mjs:193-194`), and injects a `<script type="application/ld+json" data-nuxt-schema-org="true">` `@graph` containing `WebSite` + `WebPage` at `bodyClose` on **every** SSR page (`plugins/i18n/defaults.js:18-99`, `vendor/schema-org-v3/shared/schema-org.B7dF02JN.mjs:2608`).
  * *(Housekeeping note: `.specs/seo-and-performance/spec.md` states About and Contact emit no schema.org markup, yet `nuxt-schema-org`'s default `WebSite`+`WebPage` graph is currently emitted on all pages unless `schemaOrg: { defaults: false }` is configured.)*
* **Comparison for Blog `BlogPosting` + `BreadcrumbList`:**

| Dimension | Manual pure builder (`shared/utils/blog-jsonld.ts` + `useHead`) | `nuxt-schema-org` (`useSchemaOrg([defineArticle(...), defineBreadcrumb(...)])`) |
| --- | --- | --- |
| ADR-0025 CSP & `swr` | Identical — skipped as `application/ld+json` data block; deterministic across cached replays. | Identical — skipped as `application/ld+json` data block; SSR-only in prod (`reactive: false`). |
| Repo precedent | Matches `shared/utils/perfume-jsonld.ts` + `app/pages/perfume/[slug].vue:55-58` and pure unit tests (`tests/unit/shared/perfume-jsonld.test.ts`). | Not currently called anywhere in `app/`. |
| Field control & quirks | Full control over every field. No silent mutations. | `articleResolver` **silently truncates `headline` at 110 characters** (`schema-org.B7dF02JN.mjs:488`); auto-wires `author`/`publisher` from global static `schemaOrg.identity` (unconfigured today, not bilingual without manual overrides). |
| Graph linking | Emits standalone `BlogPosting` and `BreadcrumbList` `<script type="application/ld+json">` blocks (or a single `@graph`). Google Search Central explicitly supports multiple JSON-LD blocks on one page. | Automatically merges into the existing `@graph` (`WebSite`, `WebPage`) via `@id` references. |
| XSS escaping | `unhead@3.4.3`'s `tagToString` (`unhead.DGl9jcjg.mjs:83`) escapes `</script` → `<\/script` in SSR. Adding `.replace(/</g, "\\u003c")` in the serializer adds defense-in-depth against `<!--` / `</script>` in user/editor strings. | Same `unhead` `tagToString` escaping (`schema-org.B7dF02JN.mjs:2666-2674` uses `tag.innerHTML = JSON.stringify(...)`). |

* **Recommendation:** Use a pure, dependency-free builder in `shared/utils/blog-jsonld.ts` (emitting `BlogPosting` and `BreadcrumbList`) rendered via `useHead` on `app/pages/blog/[slug].vue`, matching `shared/utils/perfume-jsonld.ts`, with `<` escaped as `\u003c` during JSON serialization.

---

## 4. Google Search Console and Bing Webmaster Tools site verification

### Exact `<meta>` verification contracts

* **Google Search Console (`google-site-verification`):**
  * Primary source: [Verify your site ownership — Google Search Console Help][google-verify].
  * Exact tag:
    ```html
    <meta name="google-site-verification" content="<token>">
    ```
  * **Requirements verified in primary docs:**
    * Must appear inside `<head>` of the unauthenticated homepage (the URL that defines the property; Google follows redirects on the homepage to check the landing HTML).
    * Must appear **within the first 2 MB** of the HTML document (external resources excluded).
    * Must remain permanently; Search Console periodically re-verifies presence and revokes ownership if removed.
    * **Property-type limitation:** HTML `<meta>` verification works for **URL-prefix properties only** (e.g., `https://<SITE_DOMAIN>/`), **not Domain properties** (`<SITE_DOMAIN>`). Because `Caddyfile:17-19` permanently redirects `www.<SITE_DOMAIN>` → `https://<SITE_DOMAIN>` (`308`), a URL-prefix property on `https://<SITE_DOMAIN>/` covers the entire canonical storefront cleanly. If the operator ever wants a Domain property (covering `media.` or other subdomains too), Google requires a **DNS TXT record** at the DNS host (no app code required). HTML file upload is also supported for URL-prefix properties, though it does not follow cross-domain redirects.
* **Bing Webmaster Tools (`msvalidate.01`):**
  * Primary source: [Add and verify site — Bing Webmaster Tools Help][bing-verify].
  * Exact tag:
    ```html
    <meta name="msvalidate.01" content="<token>">
    ```
  * **Requirements & alternatives:**
    * Must appear inside `<head>` of the unauthenticated default/homepage HTML and stay present for periodic re-checks. (Bing issues a 32-character hexadecimal token in practice, though Bing publishes no formal regex grammar.)
    * **Alternatives:** `BingSiteAuth.xml` file at site root, DNS CNAME record, or **Google Search Console Import** (importing a verified GSC property into Bing Webmaster Tools auto-verifies ownership and imports sitemaps automatically, without needing `msvalidate.01` — supporting `msvalidate.01` via env var still allows standalone Bing verification).

### Env-var wiring, validation, `swr` caching, and CSP interaction

* **Pattern matching `NUXT_PUBLIC_ENAMAD_CODE`:**
  * `nuxt.config.ts:227-228` already declares `runtimeConfig.public.enamadCode: ""` (`NUXT_PUBLIC_ENAMAD_CODE` in `.env.example:101-103`) and `app/app.vue:12-13` renders `<meta name="enamad" content="...">` via `useHead` only when non-empty.
  * Add `runtimeConfig.public.googleSiteVerification: ""` (`NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION`) and `runtimeConfig.public.bingSiteVerification: ""` (`NUXT_PUBLIC_BING_SITE_VERIFICATION`), rendered in `app/app.vue` via `useHead` only when trimmed non-empty.
  * **Validation:** Both variables are **optional** in every environment (blank omits the tag and never blocks startup, CI, or readiness, matching ADR-0014 and `server/utils/runtime-config-schema.ts`). When non-empty, guard against operator copy-paste mistakes (e.g., pasting the whole `<meta ...>` snippet instead of the `content` token): trim and reject whitespace, control characters, quotes, or `<`/`>` (or validate conservatively against printable non-whitespace token characters without angle brackets/quotes). Keep placeholder checks consistent with `PLACEHOLDER_PATTERN` in `runtime-config-schema.ts:13` (`change-me|replace-with|example.com`).
* **Interaction with ADR-0023 `swr` caching:**
  * Both tokens are deployment-wide public config (identical for every visitor, zero session/PII data), rendered server-side in `<head>` of the initial SSR HTML (never client-only — crawlers inspect the SSR HTML directly).
  * Because `app/app.vue` runs on every page, both `/` and `/en` carry the tags. Updating an env var in Compose recreates the `app` container, starting with an empty Nitro cache (and any cached HTML expires after `SEO_SWR_SECONDS = 60`).
* **Interaction with ADR-0025 CSP:**
  * `<meta>` elements do not load external resources or execute scripts/styles; `server/utils/csp.ts` ignores them completely and no CSP directive change is needed.
* **Sitemap submission and IndexNow notes:**
  * After verification, submit `https://<SITE_DOMAIN>/sitemap_index.xml` once in both GSC and Bing Webmaster Tools (in addition to `robots.txt` discovery); both engines follow the index to `/__sitemap__/fa-IR.xml` and `/__sitemap__/en.xml`.
  * **[IndexNow][indexnow-docs]** is an open push-notification protocol (adopted by Bing and Yandex, not Google) allowing `GET`/`POST` pings on content create/update/delete, verified via a root `/{key}.txt` UTF-8 file containing the 8–128 char `[a-zA-Z0-9-]` key. It is **not required for v1** (sitemaps with accurate ISO 8601 `<lastmod>` cover Bing discovery without adding outbound HTTP calls or an extra key-file route), and can be deferred as an optional v2 enhancement if faster Bing recrawling is desired.

---

## 5. Redirects and `swr` caching

### Exact Nitro `2.13.4` request pipeline order (verified from installed source)

Inspecting `nitropack@2.13.4/dist/runtime/internal/app.mjs:115-140`, `dist/rollup/index.mjs:1004-1102`, `dist/core/index.mjs:536-545`, and `dist/runtime/internal/cache.mjs:131-320`:

1. **`createRouteRulesHandler` runs first** (`app.mjs:115`, `route-rules.mjs:17-67`): applies static `routeRules.headers`, static `routeRules.redirect`, and `routeRules.proxy`. It does **not** run `swr` caching.
2. **All `server/middleware/*` handlers run next on `h3App.use`** (`app.mjs:118-123`): `extendMiddlewareWithRuleOverlaps` explicitly skips `handler.middleware` (`rollup/index.mjs:1089`). Therefore, **`server/middleware/*` is NEVER wrapped in `cachedEventHandler`**.
3. **`router.handler` runs last** (`app.mjs:139`): `extendMiddlewareWithRuleOverlaps` clones Nitro's catch-all Nuxt SSR renderer (`route: "/**"`) onto every cached `routeRules` pattern (`swr: 60` compiles to `routeRules.cache = { swr: true, maxAge: 60 }`, `core/index.mjs:536-541`) and wraps those router entries in `cachedEventHandler(handler, { group: "nitro/routes", ...routeRules.cache })` (`app.mjs:129-135`).
4. **Reverse proxy (`Caddyfile:21-26`):** Caddy only runs `encode zstd gzip` and `reverse_proxy app:3000` with no HTTP caching layer.

### Verified consequences for Blog slug redirects (`server/middleware/46.blog-redirect.ts`)

* **Immediate `301` on slug rename (no stale cached `200` HTML):** Following `server/middleware/45.perfume-redirect.ts`, a blog redirect middleware runs on `h3App` **before** `router.handler`'s `swr` cache. Even if Nitro's `swr` cache holds a warm `200` HTML page for `/blog/old-slug`, the very next request to `/blog/old-slug` hits the middleware first, resolves the historical slug from PostgreSQL, and immediately returns `301` to `/blog/new-slug` (or `/en/blog/new-en-slug`), bypassing the stale cache entry completely.
* **No stale cached `404` before publication:** `defineCachedEventHandler`'s `validate` function (`cache.mjs:140-154`) rejects every entry where `entry.value.code >= 400`. Requesting `/blog/new-slug` while draft/unpublished never stores a `404` in Nitro's cache; once published, the next request immediately renders `200`.
* **Google permanent redirect contract** ([Redirects and Google Search][google-redirects]): Server-side HTTP `301` (or `308`) is the strongest signal that the redirect target should become canonical. Always redirect to the **current** published slug in a **single hop** (never `A -> B -> C` chains), preserve query strings (matching `server/utils/perfume-redirect.ts:23`), and **only redirect when the target locale version is currently published** (an unpublished or single-locale-missing target must return `404`, not a `301` to a `404`).

### Three verified edge cases / hazards to address in downstream specs

1. **HAZARD 1 — Stale cached `200` survives unpublishing in `nitropack@2.13.4` (`cache.mjs:43-95,142-144`):**
   * Suppose `/blog/my-article` is published and cached (`200`) in Nitro's `swr` storage, and an admin later **unpublishes** it (reverts to draft) without redirecting.
   * After `maxAge` (60 s), the next request triggers async background revalidation (`_resolve()`), which renders `404`. Because `validate(entry)` returns `false` for `code >= 400` (`cache.mjs:143`), line `67` (`if (validate(entry) !== false)`) **skips `useStorage().setItem(...)` and never deletes the old `200` entry**!
   * Every subsequent request reads the same expired `200` entry from storage, returns the stale `200` immediately (because `opts.swr` is `true` with no `staleMaxAge` cap, line `89`), and triggers another ignored background `404` — **indefinitely until container restart or explicit cache eviction**.
   * The exact same stale `200` resurfaces if a published article's slug is renamed (`A -> B`, middleware hides cached `A` with `301`) and the article is later unpublished (middleware stops redirecting `A`, exposing the un-evicted `200` entry for `A`).
   * **Mitigation options for downstream spec/design:**
     * *Option A (explicit invalidation):* On article unpublish, slug change, or edit, remove matching cache entries from Nitro's `cache` storage (under `nitro/routes`, or key-prefixed via a small helper) — note Nitro's default key embeds a hash of the full URL (`cache.mjs:131-137`), so targeted single-key deletion requires knowing exact queryless keys or scanning `useStorage("cache").getKeys("nitro:routes")`.
     * *Option B (bounded `ownCache` middleware, matching `/shop` in `server/utils/shop-page-cache.ts`):* Gives deterministic cache keys, evicts/replaces on non-200, supports instant `invalidate(locale, slug)` on admin writes, and also solves Hazard 3 below.
2. **HAZARD 2 — RFC 9110 heuristic caching of `301` redirects on reverted slugs:**
   * `h3@1.15.11`'s `sendRedirect(event, target, 301)` (`h3/dist/index.mjs:776-785`) sets `statusCode = 301` and `Location`, sending a small HTML meta-refresh body (`text/html`), with **no `Cache-Control` header**. `server/plugins/http-policy.ts` also sets no `Cache-Control` on SEO pages.
   * Under [RFC 9110 §15.4.2][rfc9110-301], a `301` response is **heuristically cacheable by default** unless explicit `Cache-Control` restricts it. If an admin renames slug `A -> B` and later reverts `B -> A`, a visitor's browser that heuristically cached `301 A -> B` can enter an infinite redirect loop (`A -> B -> A`).
   * **Mitigation:** Set an explicit short `Cache-Control` header on dynamic slug `301` responses (e.g., `public, max-age=300` or `no-cache`), AND when an article reclaims one of its own historical slugs (`B -> A`), delete/supersede the old `A` redirect record atomically in the slug-history transaction so the server never emits `A -> B` and `B -> A` simultaneously.
3. **HAZARD 3 — Nitro `swr` query-string cache cardinality on `/blog`:**
   * Nitro's `defineCachedEventHandler` hashes `event.node.req.originalUrl || event.node.req.url || event.path` — the **full URL including query string** (`cache.mjs:131-137`).
   * If `/blog` uses Nitro `swr: 60` and accepts query parameters (e.g., `/blog?category=<slug>` or marketing params like `?utm_source=...`), unbounded distinct query strings create unbounded cache entries (the same issue ADR-0023 and `.specs/seo-and-performance/spec.md` addressed for `/shop` with `ownCache`). Decide in the blog spec whether `/blog` uses bounded `ownCache` (stripping unknown params / keying by normalized category) or path-based categories (`/blog/category/<slug>`).

---

## Open items for downstream specs

* **OpenAI `GPTBot` policy:** Confirm whether Peyda should keep `User-agent: * / Disallow:` (allowing both `OAI-SearchBot` and `GPTBot`) or explicitly disallow `GPTBot` while allowing `OAI-SearchBot`. (Never use `@nuxtjs/robots`'s `blockAiBots: true`.)
* **Blog category URL & canonical/indexing shape:** Decide between `/blog?category=<slug>` (requires explicit canonical override because `nuxt-seo-utils` whitelists `category`, plus `beforeResponse` `X-Robots-Tag` if `noindex,follow`, plus cache-key bounding) vs indexable `/blog/category/<slug>` paths.
* **Sitemap freshness & unpublish cache invalidation:** Decide whether to lower `sitemap.cacheMaxAgeSeconds` (from 600 s) or invalidate sitemap + page cache on admin publish/unpublish/slug-change, and how to prevent `nitropack@2.13.4`'s stale-200-on-unpublish behavior (explicit Nitro storage purge vs `ownCache`).
* **Per-locale vs shared Article slugs:** Confirm in the domain-model grilling ticket whether Persian and English versions have independent slugs or one shared slug; if independent per locale, `/api/__sitemap__/urls` MUST emit explicit `alternatives` for paired bilingual articles and MUST guard against false cross-pairing on single-locale articles.
* **Existing `nuxt-schema-org` defaults:** Decide whether to keep `nuxt-schema-org`'s default `WebSite`/`WebPage` graph alongside manual `BlogPosting` + `BreadcrumbList` JSON-LD or disable `schemaOrg.defaults` site-wide.

[openai-bots]: https://developers.openai.com/api/docs/bots
[openai-searchbot-ip]: https://openai.com/searchbot.json
[openai-gptbot-ip]: https://openai.com/gptbot.json
[google-robots-intro]: https://developers.google.com/search/docs/crawling-indexing/robots/intro
[google-robots-spec]: https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec
[google-noindex]: https://developers.google.com/search/docs/crawling-indexing/block-indexing
[google-localized]: https://developers.google.com/search/docs/specialty/international/localized-versions
[google-canonical]: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
[google-article]: https://developers.google.com/search/docs/appearance/structured-data/article
[google-breadcrumb]: https://developers.google.com/search/docs/appearance/structured-data/breadcrumb
[google-verify]: https://support.google.com/webmasters/answer/9008080
[google-redirects]: https://developers.google.com/search/docs/crawling-indexing/301-redirects
[bing-verify]: https://www.bing.com/webmasters/help/add-and-verify-site-12184f8b
[bing-guidelines]: https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a
[bing-sitemaps]: https://www.bing.com/webmasters/help/sitemaps-3b5cf6ed
[indexnow-docs]: https://www.indexnow.org/documentation
[schema-blogposting]: https://schema.org/BlogPosting
[schema-article]: https://schema.org/Article
[html-script]: https://html.spec.whatwg.org/multipage/scripting.html
[rfc9110-301]: https://httpwg.org/specs/rfc9110.html#status.301
