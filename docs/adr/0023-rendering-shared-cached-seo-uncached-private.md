# ADR-0023: Rendering strategy: shared-cached SEO pages, uncached private pages

- **Status:** Accepted
- **Date:** 2026-10-18
- **Deciders:** Product owner (wayfinder auth-aware header ticket)
- **Supersedes:** ADR-0013

## Context

ADR-0013 made the landing and About pages `prerender: true`. The storefront shell now puts an auth-aware header, a footer fed by runtime site data and a sign-in dialog on every page. A prerendered or shared-cached page cannot know the session, cannot carry a CSRF token or per-request nonce, and `ssr: false` cannot return the real 404 required for `/admin`. Deployment is one Nitro `node-server` behind Caddy with no CDN, so "shared cache" means Nitro's `swr` cache.

## Decision

- **SEO pages** (landing, About, policy pages, shop/catalog, perfume) are server-rendered with `swr`. `prerender: true` is dropped for landing and About because they embed runtime site-info. `swr` rather than `isr` because the host is `node-server`; this satisfies Constitution VIII ("ISR or another mode"). The cached HTML is identical for every visitor and never contains a session.
- **Private pages** (cart, checkout, profile/wallet/orders, `/sign-in`, `/admin/**`, `/en/admin/**`) are SSR with `cache: false`, the session in the payload, `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`. `ssr: false` is removed from the rendering policy. Async shell data on these pages uses `<Suspense>` with skeletons.
- **Header auth slot on cached pages** is rendered through `<AuthState>` `#placeholder`: one neutral skeleton in a fixed box sized to the larger of the localized Login button and the avatar, one client session read after hydration, failure settling silently to the guest state. The shell contributes CLS 0; the page-level budget stays ≤ 0.1. There is no "signed-in hint" cookie in v1.
- **Cache-header invariants**, enforced by `routeRules` and a test: (1) anything embedding or returning session/user data is `private, no-store`; (2) shared-cacheable responses never carry `Set-Cookie` or user data, and `cookie` is never added to Nitro `varies`; (3) `/api/v1` defaults to `private, no-store` unless on an explicit public-cache allowlist (site-info, the catalog menu, the landing feed `GET /api/v1/public/landing` and the Popular tab feed `GET /api/v1/catalog/popular`: `s-maxage=60, stale-while-revalidate=300`); (4) no per-request secret (nonce, token) may appear in a shared-cacheable body.
- **Route rules** (every entry also under `/en/`): landing, About, policy `swr: 60`; shop and perfume `swr` with TTL and cache-key bounding (allow-listed, normalised query parameters) owned by catalog-browsing/SEO specs; private pages as above; `/api/_auth/**` and `/api/v1/auth/**` `private, no-store`. One typed helper generates the unprefixed and `/en/` rule per entry, and a test iterates the configured locales and fails when a rule lacks its mirror.
- **Still valid from ADR-0013:** Nuxt I18n `prefix_except_default` (`fa` unprefixed, `en` under `/en/`); canonical URLs and reciprocal `hreflang`; deployment-configured site and media origins; Core Web Vitals targets (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 at p75) with Lighthouse baselines (Performance ≥ 85, Accessibility ≥ 95, SEO ≥ 95); lazy-loaded below-the-fold components and `<NuxtImg>`; `useSeoMeta`, sitemap and robots.

## Alternatives considered

- Uncached SSR everywhere: rebuilds every public page per request and contradicts Constitution VIII.
- Keep prerendering with a client-fetched shell: runtime site-info could not appear in the HTML and edits would need a rebuild.
- A "signed-in hint" cookie to render the right slot: forces `cookie` into the cache key or per-visitor HTML; deferred as a possible later refinement.

## Consequences

- Positive: crawlable, cacheable public pages; no session leak path; real 404 for the admin panel.
- Negative: a visible placeholder-to-state settle in the header on cached pages is unavoidable; rules must be mirrored per locale and tested.
- Follow-ups: CSP for these pages is ADR-0025, request-origin CSRF is ADR-0026, surface/theme scoping is ADR-0024.
