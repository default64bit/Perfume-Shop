# Shop content and public information

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Manage the limited set of customer-facing content that must be editable without introducing a general-purpose CMS or page builder. The homepage's layout and section order are fixed in code. Content must be available in Persian (`fa`) and English (`en`) and must follow the design system and accessibility rules.

## Requirements

### Requirement: Fixed page layouts; no general page builder

The homepage layout and section order MUST be implemented as the fixed design specified by `.specs/landing/spec.md`. Admins MUST NOT be able to create arbitrary page layouts, move homepage sections, or add arbitrary widget types. Only the explicitly specified content fields and FAQ ordering are configurable. Dedicated About and policy page layouts are fixed in code; their approved content is editable through the constrained content editor.

#### Scenario: Admin opens content management

- **WHEN** an authorized admin opens shop-content management
- **THEN** the admin sees the supported content forms and FAQ list, not a general page builder

### Requirement: Bilingual About content

An admin with `manage-shop-content` MUST be able to manage Persian and English About content. The content MUST include a shorter homepage excerpt and a longer body for the dedicated About page. The storefront MUST select the correct locale version. An About page MUST be available at a stable public route, and the homepage excerpt MUST link to it. Both locale versions MUST be complete before the content is published. Draft edits MUST NOT partially replace the currently published content until validation succeeds.

About and policy bodies use a constrained rich-text editor supporting headings, paragraphs, ordered/unordered lists, and safe links. Raw HTML, script elements, event-handler attributes, arbitrary embeds, and unsafe URL protocols MUST be rejected or sanitized. The renderer MUST apply server-side or trusted sanitization; client-side editor validation alone is insufficient.

#### Scenario: Admin publishes About content

- **WHEN** an authorized admin submits complete Persian and English excerpts and bodies
- **THEN** both language versions are validated and published as one logical update

#### Scenario: A locale is incomplete

- **WHEN** an admin attempts to publish About content while either locale is incomplete
- **THEN** publication is rejected and the previous published content remains available

### Requirement: FAQ entries and ordering

The landing page MUST show FAQ entries in the saved admin-defined order and MUST cover these required topics: what the shop is, how to place an order, how to track an order, and how to choose a perfume. FAQ questions and answers MUST have Persian and English versions. FAQ copy uses a simple text/textarea editor rather than the rich-text editor; line breaks MAY be preserved, and unsafe markup MUST be rendered as text rather than executed.

An admin with `manage-shop-content` MUST be able to view all FAQ entries in one table/list with **no pagination**, create an entry through a form, edit an entry, delete an entry subject to the required-topic rule below, and reorder entries by drag and drop. A newly created entry MUST be appended to the end of the current order. Reordering MUST persist only after the server accepts the new complete order and MUST remain stable after refresh.

The admin interface MUST prevent removing or disabling the last active FAQ coverage for any of the four required topics. Since FAQ wording is free-form, the admin UI MUST display the four required-topic checklist as editorial guidance; the system does not need to infer semantic topic coverage from natural language. The four seeded/default FAQ entries MUST be editable and reorderable.

#### Scenario: Admin adds an FAQ

- **WHEN** an authorized admin submits valid Persian and English questions and answers
- **THEN** the FAQ is saved at the end of the ordered list; whether a new/edited FAQ becomes public immediately or requires an explicit publish action remains an owner decision and MUST be resolved before FAQ implementation tickets are generated

#### Scenario: Admin reorders FAQs

- **WHEN** an authorized admin drags entries into a new order and saves the order
- **THEN** the new order is persisted and used by the public landing page in both locales

#### Scenario: Admin removes required coverage

- **WHEN** an admin attempts to deactivate the last FAQ entry marked as covering one of the four required topics
- **THEN** the operation is rejected with a clear validation message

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

All content changes MUST be server-authorized using `manage-shop-content`; hiding an admin UI control is not sufficient. Create/edit/delete/publish/reorder operations MUST be validated server-side. Content mutations MUST produce an audit event with actor, entity, action, timestamp, outcome, and safe changed-field summary. Raw HTML and script payloads MUST NOT reach public rendering unsanitized.

#### Scenario: Unauthorized content mutation

- **WHEN** a user without `manage-shop-content` submits a content mutation
- **THEN** the server rejects the request and no content/order state changes
