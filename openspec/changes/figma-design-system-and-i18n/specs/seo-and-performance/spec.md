# Spec Delta

## ADDED Requirements

### Requirement: Public pages are responsive

Product, category, about, and landing pages MUST remain usable at mobile width. Layout MUST be mobile-first even when Figma provides only desktop frames.

#### Scenario: About page on a narrow viewport

- **WHEN** a visitor opens the About page on a mobile-width viewport
- **THEN** the page content remains readable without requiring horizontal scrolling of the main text

## MODIFIED Requirements

### Requirement: Server-rendered catalog pages

Product, category, and about pages MUST be server-rendered (Nuxt SSR) for both SEO and first-paint speed. The landing page follows constitution Principle VIII. The About page remains a dedicated page linked from the Footer as specified in the landing spec.

#### Scenario: Product page is requested

- **WHEN** a client requests a product, category, or about page
- **THEN** Nuxt server-renders that page

#### Scenario: About page is requested from the Footer

- **WHEN** a visitor opens the About page from the Footer link
- **THEN** Nuxt server-renders that About page
