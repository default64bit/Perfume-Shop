# about-page

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the public **About** page (`/about`, `/en/about`): its layout, motion, empty and unavailable states, head and SEO, and the data it reads (`GET /api/v1/public/about`). The content model, limits, rich-text contract and the admin editor are owned by `.specs/shop-content/spec.md` and `.specs/admin-shop-content/spec.md`. The page follows the storefront shell (`.specs/storefront-shell/spec.md`) and the storefront tokens.

Source decisions: the closed wayfinder map GitHub #273, tickets "About page visual direction" and "About content model and public contract"; decision record `.specs/decision-log.md` ("Shop content: About, Contact and contact messages"). The design was chosen by a prototype (Editorial layout with the arch hero and its wipe; branch `prototype/about-page`, throwaway, never merged).

## Purpose

Let a visitor learn who the shop is, in their language, on a page that feels like a perfume house rather than a form, and then reach the shop in one step.

## Requirements

### Requirement: Layout

The page is an SEO page (shared-cached, identical for every visitor; `.specs/seo-and-performance/spec.md`) with two header columns from the large breakpoint, top aligned.

- **Inline-start:** a fixed eyebrow ("The house"), a very large H1 with tight leading (the page title), and the excerpt set as a lead.
- **Inline-end:** the hero image as a 3:4 portrait arch (fully rounded top, a 2 rem bottom radius and a 1 px `line` border). Below the large breakpoint the text stacks first, then the image, centred, at most about 24 rem wide. With no image the header is two columns, the title at inline-start and the excerpt lead at inline-end, and nothing reserves space for an image.
- **Highlights** (0 to 3) are a numbered ruled list, not cards: a 1 px top rule per item, a muted two-digit index in locale digits, a title and a muted line; the columns equal the item count on large screens (1, 2 or 3) and are one column below. With none, a single hairline separates the header and the body.
- **Body:** a 12-column reading layout from the large breakpoint: a sticky muted label (the eyebrow) in 4 columns and the rich body in 8 (at most about `2xl` wide, large text, comfortable leading). If the body begins with a paragraph, that first paragraph is styled larger as a lead. Headings are H2 and H3, lists use disc and decimal markers and links are underlined with an offset. The H3 style is not drawn anywhere and is an implementation gap to complete from the nearest heading style. The body HTML is the sanitized stored value, rendered as-is and never post-processed.
- **Closing row:** a top border, a fixed translated lead question and a "Contact the shop" link to the Contact page.

The eyebrow, the sticky label and the closing lead are fixed translated strings, not admin fields. The page mirrors in RTL and follows the light and dark tokens. Page content width and gutters follow the shell.

#### Scenario: Full content on desktop

- **GIVEN** About has an excerpt, a hero image, three highlights and a body
- **WHEN** a visitor opens `/about` at desktop width
- **THEN** the title and lead are at the inline-start, the arch image at the inline-end, three numbered highlights in three columns, the body beside the sticky label, and the closing Contact link

#### Scenario: No image and no highlights

- **GIVEN** About has no hero image and no highlights
- **WHEN** the page renders
- **THEN** the header is title and lead in two columns, no image box is reserved, a single hairline separates header and body, and nothing shows a placeholder

#### Scenario: One or two highlights

- **WHEN** About has two highlights
- **THEN** they render in two columns on desktop and one column on phones

#### Scenario: Phone width

- **WHEN** the viewport is below the large breakpoint
- **THEN** the text comes first, then the centred image, and nothing scrolls horizontally

#### Scenario: Persian page

- **WHEN** a visitor opens `/about`
- **THEN** the page is RTL, shows the Persian content only, with Persian digits in the highlight indexes, and the image is on the left

### Requirement: Motion

All motion is `motion-safe`. The server HTML is always fully visible: the hidden start state is armed on the client only, after hydration, and never under reduced motion. The header text block fades in and rises 20 px over 700 ms; the arch image is revealed from bottom to top by animating its clip from fully clipped to fully shown (keeping the arch radii) over 1100 ms with ease-out, starting when the header enters the viewport; highlight rows rise and fade over 700 ms staggered by 90 ms; the body block fades in once it enters the viewport. With reduced motion there is no hidden start state and no transition at all.

#### Scenario: Reduced motion

- **GIVEN** the visitor prefers reduced motion
- **WHEN** the page loads
- **THEN** every element is visible immediately and no animation or transition runs

#### Scenario: Without JavaScript

- **WHEN** JavaScript is unavailable
- **THEN** the page content and image are fully visible

### Requirement: Hero image

The hero renders eagerly with high fetch priority, explicit width and height and a reserved 3:4 box, so it causes no layout shift. It is a centred cover crop done in CSS from the single stored object (no variants). Its alt text is the active language's alt.

#### Scenario: No layout shift

- **WHEN** the page loads on a throttled connection
- **THEN** the arch box keeps its size before the image arrives

### Requirement: Not available yet

If About has never been saved, the page shows the shared empty-state component, centred: "About is not available yet", one line and a "Back to home" link, with HTTP **404** and `noindex`. It never shows invented text. The About link in the header and footer stays visible.

#### Scenario: About never saved

- **WHEN** a visitor opens `/about` before the first save
- **THEN** the response is HTTP 404 with `noindex`, the page shows the "not available yet" view with a link home, and the header About item is still shown

### Requirement: Head and SEO

The `<title>` is "About | {site title}" using the site-title string (`nuxtSiteConfig.name`, see decision log "Site title"); the meta description is the excerpt in the active language cut at a word boundary to 160 characters; `og:title`, `og:description` and, when a hero exists, `og:image` (an absolute public URL); a canonical URL and the reciprocal `hreflang` pair for `/about` and `/en/about`. No schema.org markup in v1.

#### Scenario: Long excerpt

- **WHEN** the excerpt is 400 characters
- **THEN** the description is cut at a word boundary within 160 characters

### Requirement: Data and failure

The page reads `GET /api/v1/public/about` during server rendering and on client navigation (a feature composable over Vue Query with `$fetch` only inside the query function), so its content arrives with the first HTML. A failed read shows an error block with Retry (never the 404 reserved for "never saved", and never invented text) and never blocks the shell (inferred completion, recorded as unconfirmed in the decision log).

#### Scenario: About read fails

- **WHEN** the read fails during client navigation
- **THEN** the page shows an error block with Retry and the shell stays usable

## Out of scope

Admin editing (`.specs/admin-shop-content/spec.md`); schema.org markup; a table of contents; bold, italic, images or embeds in the body.

## Verification and acceptance

One Playwright spec: published layout with and without an image and with 0 to 3 highlights; the unavailable 404 view with `noindex`; the wipe present and absent under reduced motion; Persian RTL and English LTR; phone width; dark; head tags; no layout shift; axe in both locales and schemes.

## Assumptions and open items

The eyebrow, closing question, unavailable text and all Persian copy are drafted and unapproved. The Figma frames `About / Light` `159:8764` and `About / Dark` `159:8839` drew About and Contact on one page; see `.specs/design-system/component-inventory.md` for the recorded conflict. The undiagnosed hydration warning seen in the prototype must not appear in the real page.
