# ADR-0013: Rendering strategy with route rules

- **Status:** Proposed
- **Date:** 2026-10-15

## Context

Different pages have different freshness, SEO, and personalization needs. Nuxt supports per-route rendering through `routeRules`.

## Decision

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
