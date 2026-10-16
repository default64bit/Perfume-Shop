# seo-and-performance

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Server rendering, images, pagination, indexes, structured data, and Core Web Vitals for public perfume pages, including the about page. Relocated from constitution 1.0.0 Principle VIII. The landing page uses the rendering mode in constitution Principle VIII.

## Requirements

### Requirement: Server-rendered catalog pages

Product, category, and about pages MUST be server-rendered (Nuxt SSR) for both SEO and first-paint speed. The landing page follows constitution Principle VIII.

#### Scenario: Product page is requested

- **WHEN** a client requests a product, category, or about page
- **THEN** Nuxt server-renders that page

### Requirement: Responsive images

Images MUST go through `@nuxt/image` with responsive sizing. `@nuxt/image` is declared in `package.json`. Dependency installation, lockfile generation, and compatibility still require verification in the complete repository before implementation or release.

#### Scenario: A product image is rendered

- **WHEN** a product image is shown
- **THEN** it is delivered through `@nuxt/image` with responsive sizing

### Requirement: Paginated and indexed lists

Public storefront catalog lists MUST use cursor-based pagination to support infinite scrolling in batches of up to 24 products, with stable deterministic ordering. Admin data tables MUST use explicit Previous/Next pagination controls. Columns and normalized search representations used for filtering/search MUST be indexed at the database level when supported by the chosen query strategy.

#### Scenario: A filtered catalog list is queried

- **WHEN** a shopper filters or searches a list
- **THEN** the list is paginated and the filtered or searched columns are indexed

### Requirement: Product metadata and crawler files

Product pages MUST emit Product/Offer structured data (schema.org) and per-page metadata via `useSeoMeta`; a sitemap and `robots.txt` MUST be generated. The existing `@nuxtjs/seo` module is declared in `package.json` and should be configured rather than duplicating sitemap/robots generation.

#### Scenario: A product page is crawled

- **WHEN** a product page is rendered for a crawler
- **THEN** it includes schema.org Product/Offer data and `useSeoMeta` metadata, and the site exposes a sitemap and `robots.txt`

### Requirement: Core Web Vitals are acceptance criteria

Core Web Vitals (LCP, CLS, INP) MUST be acceptance criteria on relevant specs, not optional polish.

#### Scenario: A public page spec is accepted

- **WHEN** a spec covers a public product, category, or landing page
- **THEN** LCP, CLS, and INP are part of that spec's acceptance criteria


## Privacy/cookie notice policy status

The precise customer-facing notice/consent UX for first-party browser cart storage and anonymous Popular-ranking events is still awaiting owner confirmation in `.specs/decision-log.md`. Do not add third-party analytics or invent a consent-management platform. The data collection and purpose must be described in the bilingual privacy-policy content, and the owner must confirm the desired notice UX before the related ticket is considered implementation-ready. This does not replace any separate legal/privacy review.
