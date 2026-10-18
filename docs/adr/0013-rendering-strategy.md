# ADR-0013: Rendering strategy with route rules

- **Status:** Superseded by ADR-0023
- **Date:** 2026-10-15

## Context

Different pages have different freshness, SEO, and personalization needs. Nuxt supports per-route rendering through `routeRules`.

## Decision

- Public landing, catalog, product detail, About, and policy pages use server rendering and localized metadata. Account, wallet, cart, order, and admin responses must never be publicly/shared cached.
- Nuxt I18n uses `prefix_except_default`: Persian (`fa`) is the default locale at unprefixed routes, and English (`en`) uses `/en/...` route prefixes.
- Localized pages emit canonical URLs and reciprocal `hreflang` alternate URLs. Site/base URL and public media origin are deployment-configured, not hardcoded.
- Core Web Vitals goals at the 75th percentile: LCP ≤ 2.5 seconds, INP ≤ 200 ms, CLS ≤ 0.1. Pre-release mobile Lighthouse baselines: Performance ≥ 85, Accessibility ≥ 95, SEO ≥ 95 on agreed critical routes; these lab scores supplement, not replace, field metrics.

Universal rendering (SSR + hydration) is the default. Override per route in `nuxt.config.ts` `routeRules`:

| Page type                                                        | Rule                                                 |
| ---------------------------------------------------------------- | ---------------------------------------------------- |
| Marketing / static (about, landing)                              | `prerender: true`                                    |
| Public, read-heavy, tolerates staleness (catalog, product pages) | `swr: <seconds>` or `isr` where the host supports it |
| Authenticated dashboards / account pages                         | `ssr: false` (SPA) or SSR with `cache: false`        |
| API routes returning user-specific data                          | no shared cache; set `Cache-Control: private`        |

- Core Web Vitals budgets (LCP < 2.5 s, INP < 200 ms, CLS < 0.1) are tracked in CI via Lighthouse on key pages.
- Lazy-load below-the-fold components (`Lazy` prefix) and use `<NuxtImg>` with sizes.
- Metadata via `useSeoMeta` and `@nuxtjs/seo` or equivalent: titles, canonical, OpenGraph, sitemap, robots.

## Consequences

- Positive: fast public pages, simple dynamic pages, host-agnostic defaults.
- Negative: caching rules need a documented owner; wrong rules can serve stale or leaked data.
