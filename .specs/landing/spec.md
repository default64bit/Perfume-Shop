# Landing

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

The public landing page has a fixed design and section order: product slider, search, categories, Popular, Best seller, FAQ, About, contact, and social links. It is not a general-purpose page builder. Search/category behavior is specified in `.specs/catalog-browsing/spec.md`; editable content and FAQ ordering are specified in `.specs/shop-content/spec.md`.

## Requirements

### Requirement: Landing is public and fixed-layout

A guest MUST be able to open the landing page. Its layout and section order MUST be implemented in code and MUST NOT be reorderable or extendable through an admin page builder. Configurable content is limited to the explicit controls in this spec and `.specs/shop-content/spec.md`.

#### Scenario: Guest opens landing

- **WHEN** a guest opens the landing page
- **THEN** the fixed landing layout is displayed using the active locale and theme

### Requirement: Product slider is first

The first region MUST be a product slider. The current product specification allows an admin with `manage-homepage-content` to choose published perfumes and their order; draft and archived perfumes are not selectable. If no selection is saved, the slider shows newest published perfumes. Unavailable published perfumes may appear but MUST be marked unavailable and MUST NOT offer purchase actions. This existing slider-selection control is retained for now; see `.specs/decision-log.md` for the remaining owner clarification about whether this control is part of the intended minimal hard-coded homepage.

#### Scenario: Saved slider selection exists

- **WHEN** the landing page loads and an admin slider selection has been saved
- **THEN** published selected perfumes appear in saved order

#### Scenario: No slider selection exists

- **WHEN** no selection is saved and published perfumes exist
- **THEN** newest published perfumes appear

### Requirement: Landing search and categories

The landing MUST include search and links to women, men, cold, warm, brands, and Popular catalog views. These controls MUST follow `.specs/catalog-browsing/spec.md`.

### Requirement: Popular and Best seller sections

The landing MUST include Popular and Best seller sections using the ranking calculations in `.specs/catalog-browsing/spec.md`. Popular MUST NOT be substituted with favorite count; Best seller MUST use qualifying paid bottle quantity rather than order count.

### Requirement: FAQ section

The landing MUST display the active bilingual FAQ entries in saved order. It MUST cover the four required topics specified in `.specs/shop-content/spec.md`. FAQ entry content and ordering are admin-managed under that spec; the section's visual structure remains fixed.

### Requirement: About section and dedicated About page

The landing MUST show a bilingual About excerpt managed under `.specs/shop-content/spec.md` and link to the dedicated About page containing the longer body. The homepage layout itself is not editable through an admin builder.

### Requirement: Contact and social links

Contact and social links MUST come from optional configuration defined in `.specs/shop-content/spec.md`. Each missing value MUST be omitted, and the empty contact/social region MUST be omitted if it has no configured values. The application MUST NOT invent a phone number, email, address, business hour, messaging link, or social profile.
