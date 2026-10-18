# Shop content and public information

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Manage the limited set of customer-facing content that must be editable without introducing a general-purpose CMS or page builder. The homepage's layout and section order are fixed in code. Content must be available in Persian (`fa`) and English (`en`) and must follow the design system and accessibility rules.

## Requirements

### Requirement: Fixed page layouts; no general page builder

The homepage layout and section order (hero carousel, search, Popular, Why us, Notes, FAQ) MUST be implemented as the fixed design specified by `.specs/landing/spec.md`. Admins MUST NOT be able to create arbitrary page layouts, move homepage sections, or add arbitrary widget types. Only the explicitly specified content fields and FAQ ordering are configurable. Dedicated About and policy page layouts are fixed in code; their approved content is editable through the constrained content editor.

#### Scenario: Admin opens content management

- **WHEN** an authorized admin opens shop-content management
- **THEN** the admin sees the supported content forms and FAQ list, not a general page builder

### Requirement: Bilingual About content

An admin with `manage-shop-content` MUST be able to manage Persian and English About content. The content MUST include a shorter excerpt and a longer body for the dedicated About page; the excerpt is no longer displayed on the landing (see `.specs/landing/spec.md`). The storefront MUST select the correct locale version. An About page MUST be available at a stable public route, and the shell navigation and footer MUST link to it. Both locale versions MUST be complete before the content is published. Draft edits MUST NOT partially replace the currently published content until validation succeeds.

About and policy bodies use a constrained rich-text editor supporting headings, paragraphs, ordered/unordered lists, and safe links. Raw HTML, script elements, event-handler attributes, arbitrary embeds, and unsafe URL protocols MUST be rejected or sanitized. The renderer MUST apply server-side or trusted sanitization; client-side editor validation alone is insufficient.

#### Scenario: Admin publishes About content

- **WHEN** an authorized admin submits complete Persian and English excerpts and bodies
- **THEN** both language versions are validated and published as one logical update

#### Scenario: A locale is incomplete

- **WHEN** an admin attempts to publish About content while either locale is incomplete
- **THEN** publication is rejected and the previous published content remains available

### Requirement: FAQ entries and ordering

The landing page MUST show saved FAQ entries in the saved admin-defined order. If no FAQ entries exist, the FAQ section MUST be omitted entirely. FAQ topic coverage is editorial and MUST NOT be enforced by the application. FAQ questions and answers MUST have Persian and English versions. FAQ copy uses a simple text/textarea editor rather than the rich-text editor; line breaks MAY be preserved, and unsafe markup MUST be rendered as text rather than executed.

An admin with `manage-shop-content` MUST be able to view all FAQ entries in one table/list with **no pagination**, create an entry through a form, edit an entry, delete an entry, and reorder entries by drag and drop. A newly created entry MUST be appended to the end of the current order. Reordering MUST persist only after the server accepts the new complete order and MUST remain stable after refresh.

All saved FAQ entries are immediately public after server-side validation. V1 MUST NOT introduce FAQ draft, hidden, or publish states or a separate publish action. FAQ questions and answers MUST have Persian and English versions before they can be saved. The initial FAQ list MUST be empty. Database seed scripts MUST NEVER create FAQ rows, including on first installation. Admins may delete every FAQ entry. If the list is empty, the public landing page MUST omit the FAQ section and its heading/spacing rather than showing an empty section or placeholder. There is no mandatory topic coverage; FAQ content is entirely admin-managed.

#### Scenario: Initial installation has no FAQ content

- **WHEN** a new environment is initialized and its database seeds run
- **THEN** no FAQ rows are created and the public landing page omits the FAQ section until an admin adds an entry

#### Scenario: Admin adds an FAQ

- **WHEN** an authorized admin submits valid Persian and English questions and answers
- **THEN** the FAQ is saved at the end of the ordered list and becomes public immediately after the save succeeds

#### Scenario: Admin reorders FAQs

- **WHEN** an authorized admin drags entries into a new order and saves the order
- **THEN** the new order is persisted and used by the public landing page in both locales

#### Scenario: FAQ save validation fails

- **WHEN** an admin submits an FAQ with a missing Persian or English question/answer
- **THEN** the save is rejected and no public FAQ entry is created or changed

### Requirement: Policy pages

The following public policy pages MUST exist in v1, each with Persian and English content:

- Terms of use
- Privacy policy
- Delivery and order tracking
- Cancellation and refunds

The pages MUST use fixed routes and fixed layouts. Admins with `manage-shop-content` MAY edit their localized content using the constrained rich-text editor. Both locale versions MUST be present and approved before a policy page can be published. The product MUST NOT invent legal or business-policy wording. Initial copy must be supplied or approved by the product owner before public launch. Changes MUST be auditable.

#### Scenario: A policy page is not configured in both locales

- **WHEN** a visitor opens a required policy route before both approved locale versions are published
- **THEN** the application MUST NOT display invented policy text and shows a deliberate unavailable/unpublished state; all required policy copy is a release-readiness gate and the product owner must approve both locales before production launch

### Requirement: Optional public contact information

The contact/settings UI MUST support optional support phone, support email, business hours, physical address, messaging links (for example Telegram or WhatsApp), and social profiles. Public values MUST be validated by type; external URLs MUST use safe HTTP(S) destinations. Values not configured MUST NOT be rendered with placeholders or invented values. A missing individual value hides only that field. If every field in a contact/social group is absent, the empty group MUST be omitted entirely. Persian and English labels and address content MUST be supported where applicable.

The `manage-shop-content` permission governs the public contact/social configuration. Changes MUST be audited. Telegram Bot admin-alert subscription is a separate operational feature and MUST NOT be confused with the public shop's Telegram contact link.

#### Scenario: Optional contact field is empty

- **WHEN** a public contact field has no configured value
- **THEN** that field is omitted from the rendered page rather than displaying placeholder or invented text

### Requirement: Content authorization, audit, and locale integrity

All content changes MUST be server-authorized using `manage-shop-content`; hiding an admin UI control is not sufficient. Create/edit/delete/reorder operations MUST be validated server-side. Content mutations MUST produce an audit event with actor, entity, action, timestamp, outcome, and safe changed-field summary. Raw HTML and script payloads MUST NOT reach public rendering unsanitized. FAQ entries become public immediately on successful save; About and policy content continue to follow their own bilingual completeness/approval rules.

#### Scenario: Unauthorized content mutation

- **WHEN** a user without `manage-shop-content` submits a content mutation
- **THEN** the server rejects the request and no content/order state changes

#### Scenario: Admin deletes all FAQs

- **WHEN** an authorized admin deletes the last saved FAQ entry
- **THEN** the FAQ table is empty and the public landing page renders no FAQ section, heading, placeholder, or empty-state block
- **AND** subsequent deployments, seed runs, and migration replays do not create or recreate FAQ entries

### Requirement: Public site-info read

The public shell MUST read contact, link and FAQ-existence data through one public, read-only endpoint, `GET /api/v1/public/site-info`, specified in `.specs/storefront-shell/spec.md` (payload, locale handling, cache and client contract). The endpoint returns only configured values (absent fields are omitted, never `null` or an empty string), both locales in one response, `http(s)` links only, and a boolean `hasFaqs` derived from whether any FAQ entry exists. It exposes no user data, requires no permission and creates no audit record. Admin edits MUST become visible publicly within about one minute (`s-maxage=60, stale-while-revalidate=300`). Messaging and social links are rendered as their admin-entered `platform` text label, in a new tab with `rel="noopener noreferrer"`; v1 uses no brand icons. The public site presents contact data through the footer Contact dialog and Social profiles popover, and the header and footer FAQ links, which are hidden while the relevant data is absent.

#### Scenario: Public read after an admin edit

- **WHEN** an authorized admin saves a new support phone
- **THEN** the site-info response includes it within about one minute and no authenticated state is needed to read it

#### Scenario: Nothing configured

- **WHEN** no contact field, link or FAQ exists
- **THEN** the response is `{ "hasFaqs": false }` and no shell part renders a placeholder

