# contact-page

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the public **Contact** page (`/contact`, `/en/contact`): its layout, the stack of configured contact details, the message form and its states, the form-token handling, the order-number pre-fill, the head and SEO, and the two public endpoints it uses. The message model, validation, rate limits and retention are owned by `.specs/shop-content/spec.md` ("Contact messages"); the admin side is `.specs/admin-shop-content/spec.md`. The footer link and the order dialog link are specified in `.specs/storefront-shell/spec.md` and `.specs/profile/spec.md`.

Source decisions: the closed wayfinder map GitHub #273, tickets "Contact page layout", "Contact page data, site-info and footer links" and "Contact message: domain model, lifecycle, retention and alerts"; decision record `.specs/decision-log.md` ("Shop content: About, Contact and contact messages"). The design was chosen by a prototype (variant D, "form to the side"; branch `prototype/contact-page`, throwaway, never merged) against a third-party contact page the owner attached as a style reference.

## Purpose

Let a visitor find every way to reach the shop on one page, and send a message that always works, with no CAPTCHA and no third-party service.

## Requirements

### Requirement: Layout

The page is an SEO page (shared-cached, identical bytes for every visitor). From the large breakpoint it has two columns (6 + 6, a 4 rem gap), top aligned; below it the details stack first and the form card follows. The page mirrors in RTL (the form sits at the left on the Persian page).

**Inline-start column:** a fixed eyebrow ("Get in touch"), a large H1, the lead directly under it ("Send a message to the shop. Card details are never entered here."), then the configured details stacked in this order:

1. **Email**: a muted label and a large medium-weight value, a `mailto:` link, always left-to-right.
2. **Phone**: the same style with a `tel:` link and the active language's hours as a small muted line beneath it; with no phone, the hours get their own label and value.
3. **Address**: a label, the active language's text and an "Open in maps" link only when the address exists and a maps link is configured.
4. **Messaging links** as inverse pills with an arrow disc that flips in RTL, labelled with the admin's platform label (no brand icons).
5. A "Follow" label with the **social links** as underlined text links.

Every external link opens in a new tab with `rel="noopener noreferrer"`. **Inline-end column:** the form in a surface card (1 px `line` border, the panel radius, generous padding) with no visible card heading (an accessible-only heading names the region) and a muted footnote below the button.

#### Scenario: Everything configured

- **GIVEN** an email, a phone, hours, an address with a maps link, two messaging links and three social links
- **WHEN** a visitor opens `/en/contact` on desktop
- **THEN** the details stack in the order above at the inline-start and the form card is at the inline-end

#### Scenario: Phone width

- **WHEN** the viewport is below the large breakpoint
- **THEN** the details come first, then the form card, in one column with nothing scrolling horizontally

### Requirement: Unconfigured values are omitted

Unconfigured values are never rendered: a detail that is not configured is omitted; an empty group never renders; with nothing configured the details column holds only the eyebrow, title and lead and the form is unchanged. Nothing is ever invented. Hours and address show only the active language (never the other language's text) and preserve their line breaks; the phone is shown exactly as typed, always left-to-right, and its `tel:` link keeps only digits and a leading plus; messaging and social links show the admin's platform label in the saved order.

#### Scenario: Nothing configured

- **WHEN** no detail is configured
- **THEN** the page shows the eyebrow, title, lead and the working form, with no placeholder

#### Scenario: Hours only in English

- **GIVEN** hours set only in English
- **WHEN** the Persian page renders
- **THEN** no hours appear

#### Scenario: Maps link without an address

- **GIVEN** a maps link and no address in the active language
- **THEN** no address and no maps link are shown

### Requirement: Site-info data

The details come from the existing public site-info feed with the same query key as the shell. They are awaited during server rendering and during client navigation (no skeleton and no layout shift). If the read fails, the details column is omitted exactly as when nothing is configured and the form still works.

#### Scenario: Site-info read fails

- **WHEN** the site-info request fails
- **THEN** the page omits the details, shows the form, and is not blocked

### Requirement: Message form

Fields: given name and family name (two columns from the small breakpoint), phone (numeric, left-to-right, with the helper "A mobile number or a landline with its area code."), and the message (6 rows) with a live counter in locale digits that turns to the destructive colour past 1,000. The Send button is the inverse pill with an arrow disc. The shared validation schema (`.specs/shop-content/spec.md`) runs on submit; each field shows its error under it with the invalid state set, the per-field error clears when the field is edited, focus moves to the first invalid field after a failed submit, and focus moves to the success title after success. When signed in, the names and the verified phone are pre-filled and editable, with a small note. A hidden honeypot field is invisible to people and assistive technology. The form needs no JavaScript to be visible, and nothing third-party is loaded.

#### Scenario: Validation errors

- **WHEN** a visitor submits empty fields
- **THEN** each invalid field shows its error, the first gets focus, and nothing is sent

#### Scenario: Counter past the limit

- **WHEN** the message reaches 1,001 characters
- **THEN** the counter turns destructive and the field shows the length error on submit

#### Scenario: Signed-in pre-fill

- **GIVEN** a signed-in shopper with names and a verified phone
- **WHEN** they open the page
- **THEN** the names and phone are filled and editable, and the cached HTML did not contain them (they are applied on the client)

### Requirement: Form states

- **Idle.**
- **Sending:** the button keeps its width and shows a spinner, is busy, and the fields are disabled; a second click cannot send twice.
- **Success:** the form is replaced by a status block with a success disc (a short pop, motion-safe), the title "Message sent", one line, and an outline "Send another message" button that resets the form. No counts and no reference numbers are ever shown.
- **Rate limited** and **sent too fast:** an alert block with a warning border; the rate-limited notice is a calm "try again later" that never reveals counts, and a too-fast refusal simply lets the visitor send again.
- **Failed** (network or server): the same block with a destructive border, "could not be sent, check your connection", keeping the typed text.

All copy is a drafted, unapproved sample.

#### Scenario: Successful send

- **WHEN** a visitor submits valid values
- **THEN** the form shows the success block, focus moves to its title, and "Send another message" returns a clean form

#### Scenario: Double click

- **WHEN** a visitor double-clicks Send
- **THEN** exactly one message is stored and the success block shows once

#### Scenario: Rate limited

- **WHEN** the server answers `429`
- **THEN** the page shows the calm notice, keeps the typed text and reveals no counts

#### Scenario: Sent too fast

- **WHEN** the server refuses a submit made less than 3 seconds after the token was issued
- **THEN** the page shows its notice and the visitor can send again

#### Scenario: Network failure

- **WHEN** the send fails to reach the server
- **THEN** the destructive notice shows and the typed text is kept

### Requirement: Form token handling

A feature composable uses a query mutation (a direct fetch appears only inside it). The page fetches the signed single-use form token (`GET /api/v1/public/contact/token`, `private, no-store`; the path is an inferred default settled at build) on the client after mount and again after each successful send; a token older than 2 hours or a failed fetch makes the submit fetch a fresh one first; and a failed token fetch followed by a failed send shows the "could not be sent" notice. `POST /api/v1/public/contact` takes the fields and the token under the rules in `.specs/shop-content/spec.md`. Neither endpoint is cached, and no token or per-visitor value is ever in the cached HTML.

#### Scenario: Token after mount

- **WHEN** the page hydrates
- **THEN** one token request is made and the cached HTML contains no token

#### Scenario: Expired token

- **GIVEN** the page has been open for more than 2 hours
- **WHEN** the visitor submits
- **THEN** a fresh token is fetched first and the message is sent

### Requirement: Order number pre-fill

A link from an order carries `?order=<digits>` (digits only, otherwise ignored). The message field is pre-filled with a short editable line such as "About order 1000007: " and the cursor is placed after it. The pre-fill is client-side only, never changes what the server stores, and never appears in the cached HTML.

#### Scenario: Order link

- **WHEN** a shopper opens `/contact?order=1000007` from an order
- **THEN** the message field starts with the order line and remains editable

#### Scenario: Invalid order value

- **WHEN** the URL is `/contact?order=abc`
- **THEN** the field starts empty

### Requirement: Head and SEO

The `<title>` is "Contact | {site title}" (`nuxtSiteConfig.name`, see decision log "Site title"); the meta description is the lead sentence; `og:title` and `og:description`; a canonical URL and the reciprocal `hreflang` pair; the page is indexable (a URL with `?order=` is canonicalised to the plain page); no schema.org markup in v1.

### Requirement: Hydration, accessibility and theme

The page hydrates cleanly with no console hydration warnings (the prototype logged one that may have come from its query-driven demo state), has visible focus, labelled fields, errors announced through a live region and no layout shift, and follows the light and dark storefront tokens in both directions.

## Out of scope

Replies, confirmations or status for the sender; a "my messages" page; attachments; a CAPTCHA or any third-party widget; a map embed; more than one address; brand icons for links; schema.org markup.

## Verification and acceptance

One Playwright spec: every data combination (including nothing configured and a failed site-info read); the form states idle, field errors, sending, success, rate limited, too fast and failed; signed-in pre-fill; the order pre-fill; the footer link and the order dialog's contact flow; no layout shift; no console hydration errors; RTL mirroring; axe in both locales and schemes. Service tests cover the endpoints (`.specs/shop-content/spec.md`).

## Assumptions and open items

All copy (eyebrow, lead, helper, notices, footnote, success text) is drafted and unapproved, the Persian included. Figma has no Contact-only frame, no mobile frame and no form states; the page completes them from the storefront tokens (`.specs/design-system/component-inventory.md`).
