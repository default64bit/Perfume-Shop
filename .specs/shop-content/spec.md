# Shop content and public information

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Manage the limited set of customer-facing content that must be editable without introducing a general-purpose CMS or page builder. The homepage's layout and section order are fixed in code. Content must be available in Persian (`fa`) and English (`en`) and must follow the design system and accessibility rules.

This spec owns the **data, rules and public contracts** of shop content: About, FAQ, policy pages, the public contact details, and the Contact message that shoppers send. The pages and the admin screen built on them are specified in `.specs/about-page/spec.md`, `.specs/contact-page/spec.md` and `.specs/admin-shop-content/spec.md`.

## Requirements

### Requirement: Fixed page layouts; no general page builder

The homepage layout and section order (hero with search and carousel, Offers, Popular, Why us, Notes, FAQ) MUST be implemented as the fixed design specified by `.specs/landing/spec.md`. Admins MUST NOT be able to create arbitrary page layouts, move homepage sections, or add arbitrary widget types. Only the explicitly specified content fields and FAQ ordering are configurable. Dedicated About, Contact and policy page layouts are fixed in code; the approved content of About and the policies is editable through the constrained content editor, and the Contact page shows the configured contact details plus a message form.

#### Scenario: Admin opens content management

- **WHEN** an authorized admin opens shop-content management
- **THEN** the admin sees the supported content forms (About, Contact, the FAQ list and the Messages list; the policy forms arrive with their own effort), not a general page builder

### Requirement: Bilingual About content

An admin with `manage-shop-content` MUST be able to manage Persian and English About content. The content MUST include a shorter excerpt and a longer body for the dedicated About page; the excerpt is no longer displayed on the landing (see `.specs/landing/spec.md`). The storefront MUST select the correct locale version. An About page MUST be available at the stable public routes `/about` and `/en/about`, and the shell navigation and footer MUST link to it. Both locale versions MUST be complete before the content is published. Draft edits MUST NOT partially replace the currently published content until validation succeeds.

**Model.** About is a singleton record with its all-or-nothing rule on the excerpt and the body in both languages. It additionally has an optional **hero image** (a reference to a stored media object, `RESTRICT` on delete) with a Persian and an English alt text (an image requires both alts, the same rule brand images use), and **0 to 3 highlights**, each with a position (1 to 3, unique) and a title and a line in both languages (all four texts required per highlight). The highlights are replaced as a set inside the same transaction as the save. Both languages publish together; there are no drafts.

**Limits** (one shared Zod schema validated server-side; every value is trimmed and control characters are rejected):

| Field | Rule |
|---|---|
| Excerpt (each language) | required, 20 to 400 characters, plain text, line breaks kept |
| Body (each language) | required, rich text, stored sanitized HTML at most 20,000 characters |
| Highlight title | 1 to 40 characters |
| Highlight line | 1 to 120 characters |
| Hero alt text (each language) | 1 to 150 characters, required once an image is set |
| Hero image | optional; a staged media object of the `about` purpose |

**Rich-text contract.** About and policy bodies use a constrained rich-text editor. The allowed nodes are heading level 2, heading level 3, paragraph, bulleted list, numbered list and list item, and the one allowed mark is the link. There is no heading level 1 (the page layout owns it), no bold or italic, no line-break node, no image and no embed. A link MAY use the `https`, `http`, `mailto` or `tel` protocol; a relative internal link is not allowed (it would break the `/en/` prefix). On save the server MUST sanitize the HTML with a server-side allow-list sanitizer (ADR-0028) and store the sanitized result. If sanitizing removed anything beyond whitespace normalisation, the save MUST be rejected with `422 unsupported_content` and nothing is silently altered. The stored column is the only thing the storefront renders; client-side editor validation alone is insufficient. Raw HTML, script elements, event-handler attributes, arbitrary embeds and unsafe URL protocols are therefore always rejected.

**Hero media.** The `about` media purpose uses the upload and attach rules of `.specs/admin-media/spec.md` (the file is staged, uploaded by the same admin and of the matching purpose, otherwise `422 media_invalid`). It caps the processed longest side at 1200 px, because the hero shows at most about 384 CSS px wide. The arch crop is a centred cover crop done in CSS; no variants or crops are stored. A replaced or removed image is cleaned up by the existing media cleanup job.

**Public read.** `GET /api/v1/public/about` returns both languages in one response and is on the public cache allowlist (`public, s-maxage=60, stale-while-revalidate=300`, no cookie, no audit record): the excerpt, the body HTML, the highlights and the hero `{ url, width, height, alt }` (absent fields are omitted). Before About has ever been saved it returns `{ "published": false }`. An admin edit is visible within about a minute.

**Concurrency.** Saving About sends the last-updated value the editor loaded; if another admin saved first the server answers `409 stale_content` and changes nothing.

#### Scenario: Admin publishes About content

- **WHEN** an authorized admin submits complete Persian and English excerpts and bodies
- **THEN** both language versions are validated and published as one logical update

#### Scenario: A locale is incomplete

- **WHEN** an admin attempts to publish About content while either locale is incomplete
- **THEN** publication is rejected and the previous published content remains available

#### Scenario: A highlight is missing a text

- **WHEN** an admin saves About with a highlight that has a Persian title but no English line
- **THEN** the save is rejected with a field error naming the missing text and the previous content remains

#### Scenario: Image without alt text

- **WHEN** an admin saves About with a hero image but no English alt text
- **THEN** the save is rejected with a field error on the alt text

#### Scenario: Unsupported content in the body

- **WHEN** a body contains a script element, a `javascript:` link, a relative link, bold text or an image
- **THEN** the save is rejected with `422 unsupported_content` and the stored body is unchanged

#### Scenario: Limit boundaries

- **WHEN** an excerpt has 19, 20, 400 and 401 characters
- **THEN** only the lengths 20 and 400 are accepted

#### Scenario: Another admin saved first

- **GIVEN** two admins loaded About at the same time and the first saved
- **WHEN** the second saves with the older last-updated value
- **THEN** the server answers `409 stale_content` and the first admin's content is unchanged

#### Scenario: About was never saved

- **WHEN** a client reads `GET /api/v1/public/about` before the first save
- **THEN** the response is `{ "published": false }` and the public page shows its "not available yet" view (`.specs/about-page/spec.md`)

### Requirement: FAQ entries and ordering

The landing page MUST show saved FAQ entries in the saved admin-defined order. If no FAQ entries exist, the FAQ section MUST be omitted entirely. FAQ topic coverage is editorial and MUST NOT be enforced by the application. FAQ questions and answers MUST have Persian and English versions. FAQ copy uses a simple text/textarea editor rather than the rich-text editor; line breaks MAY be preserved, and unsafe markup MUST be rendered as text rather than executed.

An admin with `manage-shop-content` MUST be able to view all FAQ entries in one table/list with **no pagination**, create an entry through a form, edit an entry, delete an entry, and reorder entries by drag and drop, with a Move menu beside every drag grip as the keyboard and single-pointer path (ADR-0032; owner-confirmed 2026-11-03). Every move saves the complete order at once. Each question is one line of 1 to 200 characters and each answer 1 to 2,000 characters, per language (owner-confirmed 2026-11-03). The admin screen is specified in `.specs/admin-shop-content/spec.md` "FAQ tab". A newly created entry MUST be appended to the end of the current order. Reordering MUST persist only after the server accepts the new complete order and MUST remain stable after refresh.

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

The contact/settings UI MUST support optional support phone, support email, business hours, physical address, a maps link for the address, messaging links (for example Telegram or WhatsApp), and social profiles. Public values MUST be validated by type; external URLs MUST use safe HTTP(S) destinations. Values not configured MUST NOT be rendered with placeholders or invented values. A missing individual value hides only that field. If every field in a contact/social group is absent, the empty group MUST be omitted entirely. Persian and English labels and address content MUST be supported where applicable.

Limits (validated server-side; every field is optional and each language is independent):

| Field | Rule |
|---|---|
| Email | syntactically valid, at most 120 characters |
| Phone | shown exactly as typed; 5 to 25 characters of digits in any script, spaces, plus, hyphen and parentheses, with at least 3 digits |
| Hours (each language) | at most 300 characters, line breaks kept |
| Address (each language) | at most 500 characters, line breaks kept |
| Maps link | one locale-neutral `http` or `https` URL, at most 2,000 characters |
| Messaging links | at most 6; each a platform label (1 to 40 characters) and an `http(s)` URL (at most 500) |
| Social links | at most 8; same row rules |

A platform label MUST be unique within its group, compared case-insensitively; the database unique index is the backstop and the service reports a friendly field error first. Saving Contact replaces its fields and both link lists in one transaction and sends the last-updated value the editor loaded; a stale value answers `409 stale_content`. A fully empty contact record is valid.

The maps link is public only while an address exists for the active language: it is never shown beside a missing address. The label "Open in maps" is a fixed translated string, not an admin field.

The `manage-shop-content` permission governs the public contact/social configuration. Changes MUST be audited. Telegram Bot admin-alert subscription is a separate operational feature and MUST NOT be confused with the public shop's Telegram contact link.

#### Scenario: Optional contact field is empty

- **WHEN** a public contact field has no configured value
- **THEN** that field is omitted from the rendered page rather than displaying placeholder or invented text

#### Scenario: Maps link without an address in one language

- **GIVEN** a maps link and an English address but no Persian address
- **WHEN** the Persian Contact page renders
- **THEN** no address and no maps link appear, and the English page shows both

#### Scenario: Duplicate platform label

- **WHEN** an admin saves two messaging links labelled "Telegram" and "telegram"
- **THEN** the save is rejected with a field error on the duplicate and nothing changes

#### Scenario: Link limit

- **WHEN** an admin saves 7 messaging links
- **THEN** the save is rejected with a field error; 6 are accepted

#### Scenario: Unsafe URL

- **WHEN** a link or maps URL starts with anything other than `http://` or `https://`
- **THEN** the save is rejected

### Requirement: Contact page

The shop MUST have a public Contact page at `/contact` and `/en/contact` (specified in `.specs/contact-page/spec.md`). It shows the configured contact details and a message form. The form is always available, even when no contact detail is configured, so a shopper can always reach the shop. The footer's Contact item links to it and the order dialog's "Contact the shop" offers a link to it (`.specs/storefront-shell/spec.md`, `.specs/profile/spec.md`).

#### Scenario: Nothing is configured

- **WHEN** no contact detail exists and a visitor opens the Contact page
- **THEN** the page shows its title, lead and the message form, and no placeholder for any missing detail

### Requirement: Contact messages

A guest or signed-in shopper MUST be able to send the shop a **Contact message** (glossary term in `CONTEXT.md`) from the Contact page. The shop answers outside the app; v1 has no in-app reply, no confirmation to the sender, no status shown to the sender and no "my messages" page.

**Entity.** A new table holds: id; an optional user reference (set when the sender was signed in); given name; family name; phone (canonical `+98` form); body; the language the sender used; an IP hash (a keyed HMAC, never the raw IP); the single-use submit token id (unique); the created time; a status (`new` or `handled`); the handled time and the handling admin; and a "personal details purged" time. Rate limits are counted from this table; there is no separate events table.

**Validation** (one shared Zod schema, used by the form and the server): given name and family name 1 to 50 characters, trimmed with inner whitespace collapsed, control characters rejected; phone through the shared Iranian mobile-or-landline normalizer (syntax only, never verified); message 10 to 1,000 characters, trimmed, plain text with line breaks, control characters rejected. The message is shown as text everywhere and never as HTML.

**Lifecycle.** `new` to `handled` only. There is no reopen, edit or delete in v1 and no hard delete anywhere; the retention purge below is the only removal of personal data. Marking a message handled records the handling admin and the time; repeating it changes nothing and writes no second audit event.

**Submission protocol.** Both endpoints are public, `private, no-store` and guarded by the request-origin check (ADR-0026). `GET` returns a signed single-use **form token** (the token id plus its issued time). `POST` takes the fields plus the token. The token is also the idempotency key: a retry or a double click returns the same success and stores one row. The token MUST be at least 3 seconds old and at most 2 hours old; a submit that is too fast gets a neutral "try again" refusal, and an expired token is replaced by a fresh one. A filled hidden honeypot field returns a normal-looking success and stores nothing. The rate limit is 3 messages per hour and 10 per day, per IP hash, per phone and per signed-in user, counted from stored messages; going over answers `429` and never reveals counts. There is no CAPTCHA and no third-party service.

**Retention.** A purge in the notification worker's tick (like outbox payload retention) is idempotent. For a message handled more than 180 days ago, or received more than 365 days ago and still `new`, it clears the given name, family name, phone, body, IP hash and user reference and sets the purged time, keeping the id, language, status and timestamps. A run that purges at least one row writes one system-actor audit event with counts only.

**Notification.** Each new message raises exactly one admin attention item (`contact.message_waiting`, `.specs/notifications/spec.md`) in the same transaction as the message, and handling it resolves the item for every admin. The item carries no tokens and the external Telegram alert uses the generic copy only; the sender's name, phone and text never leave the system.

**Privacy.** The bilingual privacy policy (a follow-up effort) MUST say that contact messages store the sender's name, phone, text and a hashed IP, are used only to answer the sender, are visible only to admins holding `manage-shop-content`, are never sent to third parties (Telegram sees only a generic alert), and have personal details removed 180 days after being handled, or 365 days after receipt if never handled.

#### Scenario: A guest sends a message

- **WHEN** a guest submits valid names, phone and a 10-to-1,000 character message with a valid token
- **THEN** one `new` message is stored with no user reference, the response is a success, and one inbox item exists for admins holding the permission

#### Scenario: Message length boundaries

- **WHEN** a message has 9, 10, 1,000 and 1,001 characters
- **THEN** only the lengths 10 and 1,000 are accepted

#### Scenario: Retry with the same token

- **WHEN** the same valid submission is sent twice with the same token
- **THEN** both responses are the same success and exactly one row and one inbox item exist

#### Scenario: Submitted too fast

- **WHEN** a token younger than 3 seconds is used
- **THEN** the server refuses neutrally, stores nothing, and the same token works after it is 3 seconds old

#### Scenario: Token too old

- **WHEN** a token older than 2 hours is used
- **THEN** the submission is refused as expired and a fresh token can be fetched

#### Scenario: Honeypot filled

- **WHEN** the hidden field has a value
- **THEN** the response looks like a success and nothing is stored or notified

#### Scenario: Rate limit

- **GIVEN** one phone has sent 3 messages within the hour
- **WHEN** it sends a fourth
- **THEN** the server answers `429` without any count in the body; the same applies per IP hash, per signed-in user and for the 10-per-day limit

#### Scenario: Marking handled twice

- **WHEN** an admin marks a message handled and another admin repeats the action
- **THEN** the second call returns the current state and writes no audit event

#### Scenario: Retention purge

- **GIVEN** a message handled 181 days ago and a `new` message received 366 days ago
- **WHEN** the purge runs
- **THEN** both lose the personal fields and keep id, language, status and timestamps, one counts-only audit event is written, and a second run changes nothing

### Requirement: Content authorization, audit, and locale integrity

All content changes MUST be server-authorized using `manage-shop-content`; hiding an admin UI control is not sufficient. Create/edit/delete/reorder operations MUST be validated server-side. Content mutations MUST produce an audit event with actor, entity, action, timestamp, outcome, and safe changed-field summary. The Shop content keys are `shop_about.update`, `shop_contact.update`, `contact_message.mark_handled`, `contact_message.purge`, `faq.create`, `faq.update`, `faq.delete` and `faq.reorder` (their summaries are specified in `.specs/admin-shop-content/spec.md`); submitting a message and listing or opening messages are not audited. No audit summary or log line ever holds About text, FAQ text, contact message text, names or phones. Raw HTML and script payloads MUST NOT reach public rendering unsanitized. FAQ entries become public immediately on successful save; About and policy content continue to follow their own bilingual completeness/approval rules.

#### Scenario: Unauthorized content mutation

- **WHEN** a user without `manage-shop-content` submits a content mutation
- **THEN** the server rejects the request and no content/order state changes

#### Scenario: Admin deletes all FAQs

- **WHEN** an authorized admin deletes the last saved FAQ entry
- **THEN** the FAQ table is empty and the public landing page renders no FAQ section, heading, placeholder, or empty-state block
- **AND** subsequent deployments, seed runs, and migration replays do not create or recreate FAQ entries

### Requirement: Public site-info read

The public shell MUST read contact, link and FAQ-existence data through one public, read-only endpoint, `GET /api/v1/public/site-info`, specified in `.specs/storefront-shell/spec.md` (payload, locale handling, cache and client contract). The endpoint returns only configured values (absent fields are omitted, never `null` or an empty string), both locales in one response, `http(s)` links only (including the optional maps link, which is omitted while no address exists in either language; the pages show it only beside the active language's address), and a boolean `hasFaqs` derived from whether any FAQ entry exists. It exposes no user data, requires no permission and creates no audit record. Admin edits MUST become visible publicly within about one minute (`s-maxage=60, stale-while-revalidate=300`). Messaging and social links are rendered as their admin-entered `platform` text label, in a new tab with `rel="noopener noreferrer"`; v1 uses no brand icons. The public site presents contact data on the Contact page, in the order dialog's contact dialog and in the footer's Social profiles popover; the footer Contact item is a plain link that is always visible, and the header and footer FAQ links are hidden while no FAQ exists.

#### Scenario: Public read after an admin edit

- **WHEN** an authorized admin saves a new support phone
- **THEN** the site-info response includes it within about one minute and no authenticated state is needed to read it

#### Scenario: Nothing configured

- **WHEN** no contact field, link or FAQ exists
- **THEN** the response is `{ "hasFaqs": false }` and no shell part renders a placeholder

