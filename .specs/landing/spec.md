# Landing

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

The public landing page has a fixed design and section order: product slider, search, categories, Popular, Best seller, Suggested, FAQ, About, contact, and social links. Suggested is a new required fixed section immediately after Best seller. The page is not a general-purpose page builder. Search/category behavior is specified in `.specs/catalog-browsing/spec.md`; editable content and FAQ ordering are specified in `.specs/shop-content/spec.md`. If the current Figma file does not contain Suggested, agents MUST reuse the closest existing product-section pattern, document the gap in the component inventory, and must not invent a new visual language.

## Requirements

### Requirement: Landing is public and fixed-layout

A guest MUST be able to open the landing page. Its layout and section order MUST be implemented in code and MUST NOT be reorderable or extendable through an admin page builder. Configurable content is limited to the explicit controls in this spec and `.specs/shop-content/spec.md`.

#### Scenario: Guest opens landing

- **WHEN** a guest opens the landing page
- **THEN** the fixed landing layout is displayed using the active locale and theme

### Requirement: Product slider is first

The first region MUST be a product slider. The slider is populated automatically with the newest published perfumes; V1 MUST NOT provide an admin interface to choose or reorder slider products. Draft and archived perfumes MUST NOT appear. Published unavailable perfumes MAY appear, but MUST be visibly marked unavailable and MUST NOT offer purchase actions. Ordering MUST be deterministic when publication timestamps are equal.

#### Scenario: Published products exist

- **WHEN** the landing page loads and published perfumes exist
- **THEN** the newest published perfumes appear in deterministic order without requiring admin slider configuration

#### Scenario: No published products exist

- **WHEN** the landing page loads and no published perfumes exist
- **THEN** the slider remains in its fixed position, displays a concise localized empty-state message, and MUST NOT show draft or archived products

### Requirement: Landing search and categories

The landing MUST include search and links to women, men, cold, warm, brands, and Popular catalog views. These controls MUST follow `.specs/catalog-browsing/spec.md`.

### Requirement: Popular, Best seller, and Suggested sections

The landing MUST include Popular, Best seller, and Suggested sections using the canonical ranking calculations in `.specs/catalog-browsing/spec.md`. Popular MUST NOT be substituted with favorite count; Best seller MUST use qualifying paid bottle quantity rather than order count; Suggested MUST use active favorite counts. Suggested appears immediately after Best seller. These sections are fixed in code and are not admin-reorderable. Product cards MUST use the localized “From [lowest enabled-size price] Toman/تومان” rule defined in `.specs/catalog-browsing/spec.md`. If the slider or any ranking section has no eligible products, its section MUST remain in its fixed position and show a concise localized empty-state message; it MUST NOT substitute a different ranking, placeholder products, drafts, or archived products. The section heading and layout remain consistent with the fixed design unless the specific section's own requirement says to omit it.

### Requirement: FAQ section

The landing MUST display all saved bilingual FAQ entries in saved order; every saved entry is public. FAQ topic coverage is editorial and is not enforced by the application. FAQ entry content and ordering are admin-managed under `.specs/shop-content/spec.md`; the section's visual structure remains fixed and the whole section is omitted when no FAQ entries exist.

### Requirement: About section and dedicated About page

The landing MUST show a bilingual About excerpt managed under `.specs/shop-content/spec.md` and link to the dedicated About page containing the longer body. The homepage layout itself is not editable through an admin builder.

### Requirement: Contact and social links

Contact and social links MUST come from optional configuration defined in `.specs/shop-content/spec.md`, read through the public site-info feed (`GET /api/v1/public/site-info`). Each missing value MUST be omitted, and the empty contact/social region MUST be omitted if it has no configured values. The application MUST NOT invent a phone number, email, address, business hour, messaging link, or social profile. On the landing page these values are presented by the storefront footer (Contact dialog and Social profiles popover) specified in `.specs/storefront-shell/spec.md`; the landing body has no separate contact region in v1.

#### Scenario: No contact data configured

- **WHEN** the landing page loads and site-info has no contact fields or links
- **THEN** the footer shows no Contact or Social profiles control and the landing body shows no contact region

### FAQ empty state

If the admin has deleted every FAQ entry, omit the entire FAQ section from the public landing page, including its heading and reserved vertical spacing. Do not show an empty placeholder. The fixed ordering of sections that remain is unchanged.

### Requirement: Shell, rendering mode and FAQ anchor

The landing page renders inside the storefront shell (header, footer, mobile bars) specified in `.specs/storefront-shell/spec.md`; the landing spec does not restate it. The landing is a shared-cached `swr` SSR page (60 s), not build-time prerendered, because it embeds runtime site-info. Its HTML MUST be identical for every visitor and MUST NOT contain session data; the header auth slot is filled by a client session read. This replaces the earlier `prerender: true` assumption of ADR-0013 (superseded by ADR-0023).

The FAQ section MUST carry the anchor `id="faq"` so the shell's FAQ links (`/#faq`, `/en/#faq`) land on it from any page, with a scroll margin equal to the sticky header height. When the FAQ section is omitted (no FAQ entries) the FAQ links are hidden by the shell, so no link targets a missing anchor.

#### Scenario: Visitor follows the FAQ link from another page

- **GIVEN** at least one FAQ entry exists
- **WHEN** a visitor activates the header FAQ item on `/about`
- **THEN** the app navigates to `/#faq` (or `/en/#faq`) and the FAQ heading is visible below the sticky header

#### Scenario: Cached landing HTML

- **WHEN** a guest and a signed-in user request the landing page
- **THEN** both receive the same cached HTML, and the signed-in state appears only after the client session read
