# seo-and-performance

## Purpose

Server rendering, images, pagination, indexes, structured data, and Core Web Vitals for public perfume pages. Relocated from constitution 1.0.0 Principle VIII.

## Requirements

### Requirement: Server-rendered catalog pages

Product and category pages MUST be server-rendered (Nuxt SSR) for both SEO and first-paint speed.

#### Scenario: Product page is requested

- **WHEN** a client requests a product or category page
- **THEN** Nuxt server-renders that page

### Requirement: Responsive images

Images MUST go through `@nuxt/image` with responsive sizing.

#### Scenario: A product image is rendered

- **WHEN** a product image is shown
- **THEN** it is delivered through `@nuxt/image` with responsive sizing

### Requirement: Paginated and indexed lists

Lists MUST be paginated, and columns used for filtering/search MUST be indexed at the database level.

#### Scenario: A filtered catalog list is queried

- **WHEN** a shopper filters or searches a list
- **THEN** the list is paginated and the filtered or searched columns are indexed

### Requirement: Product metadata and crawler files

Product pages MUST emit Product/Offer structured data (schema.org) and per-page meta via `useSeoMeta`; a sitemap and `robots.txt` MUST be generated.

#### Scenario: A product page is crawled

- **WHEN** a product page is rendered for a crawler
- **THEN** it includes schema.org Product/Offer data and `useSeoMeta` metadata, and the site exposes a sitemap and `robots.txt`

### Requirement: Core Web Vitals are acceptance criteria

Core Web Vitals (LCP, CLS, INP) MUST be acceptance criteria on relevant specs, not optional polish.

#### Scenario: A public page spec is accepted

- **WHEN** a spec covers a public product, category, or landing page
- **THEN** LCP, CLS, and INP are part of that spec's acceptance criteria
