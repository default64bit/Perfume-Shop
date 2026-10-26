# admin-shop-content

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Shop content** destination (`/admin/shop-content`, `/en/admin/shop-content`; nav key `shop-content`, group Merchandising, page permission `manage-shop-content`): its three tabs **About**, **Contact** and **Messages**, their forms, the admin APIs under `/api/v1/admin/shop-content/**`, the nav count badge, the inbox integration of contact messages, and the audit events. The data rules (limits, the rich-text contract, the message model, retention) are owned by `.specs/shop-content/spec.md`; the public pages are `.specs/about-page/spec.md` and `.specs/contact-page/spec.md`. The FAQ tab and the policy-page forms belong to a later effort; this page leaves room for more tabs and shows no placeholder tab for them.

Source decisions: the closed wayfinder map "admin Shop content manager, About page and Contact page" (GitHub #273) and its tickets; the decision record is `.specs/decision-log.md` ("Shop content: About, Contact and contact messages"). The admin has no Figma frames: the page uses default shadcn primitives from `components/ui/` and compositions in `components/admin/` (ADR-0012, ADR-0024). The nearest existing pattern is the Reviews moderation page.

## Purpose

Let admins manage everything the public sees about the shop's identity and contact points, and work through the messages shoppers send, without a page builder.

## Requirements

### Requirement: Page, tabs and unsaved edits

The page has an `AdminPageHeader` titled "Shop content" and the tabs **About**, **Contact** and **Messages** (default About). The active tab is in the URL (`tab=about|contact|messages`, `replace`). Tab panels stay mounted so unsaved edits survive a tab switch; a tab with unsaved edits shows a small dot on its trigger. Leaving the page, switching language or reloading with unsaved edits shows the existing discard confirmation and the browser unload warning. Each tab loads its own data, with a skeleton while loading and an error block with Retry on failure. Tabs keep the Reka keyboard behaviour; on phones everything is one column and the tab list scrolls horizontally. Admin screens are always shown in the admin's own language and direction, while the Persian and English fields inside a form carry their own explicit direction (`dir`) regardless.

A user without `manage-shop-content` gets the admin gate's 404 for the page and `403 forbidden` from every API below; a guest gets `401 unauthenticated`. There is no view-only mode: `manage-shop-content` is the only key.

#### Scenario: Unsaved edits survive a tab switch

- **GIVEN** an admin edited the About excerpt and did not save
- **WHEN** they open the Contact tab and return to About
- **THEN** the typed text is still there and the About trigger shows the unsaved dot

#### Scenario: Leaving with unsaved edits

- **WHEN** an admin with unsaved edits follows a link out of the page or reloads
- **THEN** the discard confirmation (or the browser's unload warning) appears and nothing is lost until they confirm

#### Scenario: Admin without the permission

- **GIVEN** an admin who holds `view-orders` but not `manage-shop-content`
- **WHEN** they open `/admin/shop-content` or call any shop-content API
- **THEN** the page is the gate's 404 and the call answers `403 forbidden`

### Requirement: Saving, last editor and stale saves

Each of About and Contact has one **Save**, disabled until the form differs from what was loaded. About's Save publishes both languages immediately; the tab says so under the button (there are no drafts). Each save sends the last-updated value it loaded. If another admin saved first the server answers `409 stale_content` and changes nothing; the tab then shows "Someone else changed this" with a **Reload** button, keeps the typed text until Reload is pressed, and keeps Save disabled while stale. A line under the tab title shows "Last changed by {name}, {date}" (the phone when the editor has no name). Saving disables the fields and shows "Saving…"; success is a toast; failure is a toast plus inline errors on each field; focus moves to the first invalid field; server field errors map to each field and the client runs the same Zod schema first.

The About version is the About record's updated time; the Contact version is the contact record's updated time, which is touched on every save.

#### Scenario: Stale save keeps typed text

- **GIVEN** admin A and admin B both opened the Contact tab and B saved
- **WHEN** A saves
- **THEN** the server answers `409 stale_content`, A's typed values stay in the form, "Someone else changed this" shows with Reload, and Save is disabled until Reload

#### Scenario: Save disabled until changed

- **WHEN** an admin opens a tab and changes nothing
- **THEN** Save is disabled

#### Scenario: First invalid field gets focus

- **WHEN** an admin saves with two invalid fields
- **THEN** each shows its own error and focus moves to the first invalid field

### Requirement: About tab

The tab shows cards in order, with the Persian field first and the English field beside it, each with explicit direction:

- **Intro**: the excerpt textarea per language with a live character counter (20 to 400).
- **Hero image**: the shared `AdminImageField` with the `about` purpose; both alt texts are required once an image is set; a hint "Portrait photos work best"; and a preview of the exact arch crop the page shows (a centred cover crop in a 3:4 arch). Remove clears the image and both alts.
- **Highlights**: 0 to 3 rows, each with a Persian and an English title and line; **Add** (hidden at 3), **Remove** and up/down reorder buttons (no drag package). Each field shows its limit (title 40, line 120).
- **Body**: one rich-text editor per language with a toolbar of H2, H3, bulleted list, numbered list, link, undo and redo. The link dialog accepts only `https`, `http`, `mailto` or `tel` and shows an inline error otherwise; pasted unsupported formatting is dropped by the editor's schema. The editor runs only on the client and ships its own styles (ADR-0028). Every toolbar button has an accessible name and a pressed state.

A status badge reads "Published" or "Not published yet", with a note that the public page shows "not available" until the first save. Two **View page** links open `/about` and `/en/about` in a new tab.

`GET /api/v1/admin/shop-content/about` returns the saved About (all fields and both languages, or the empty form when never saved) with its version and last editor. `PUT` replaces the whole document (excerpt, body, hero reference and alts, highlights) in one transaction, validates with the shared schema, sanitizes both bodies and answers `422 unsupported_content` if the sanitizer removed anything, `422 media_invalid` for a bad hero, `422 validation` with field errors, or `409 stale_content`. A first save is the first publish.

#### Scenario: First save publishes About

- **GIVEN** About was never saved
- **WHEN** an admin completes both excerpts and both bodies and saves
- **THEN** the badge turns to "Published", the public page shows the content within about a minute, and one `shop_about.update` event records a first publish

#### Scenario: Incomplete locale

- **WHEN** an admin saves with the English body empty
- **THEN** the save is rejected with a field error on that body and the previous content remains

#### Scenario: Unsafe link in the editor

- **WHEN** an admin enters `javascript:alert(1)` in the link dialog
- **THEN** the dialog shows an inline error and no link is applied

#### Scenario: Server rejects unsupported content

- **WHEN** a crafted request sends a body with a script element or a relative link
- **THEN** the server answers `422 unsupported_content` and the stored body is unchanged

#### Scenario: Highlight management

- **WHEN** an admin adds a third highlight, reorders it to the first position and removes the second
- **THEN** Add is hidden at three, the new order and count are what save, and a highlight missing any of its four texts shows field errors

#### Scenario: Hero image needs both alts

- **WHEN** an admin uploads a hero image and fills only the Persian alt text
- **THEN** Save shows an error on the English alt text and nothing is saved

### Requirement: Contact tab

The cards mirror the public stack: **Email and phone** (email syntax-checked, at most 120 characters; phone shown as typed, 5 to 25 characters of digits in any script, spaces, plus, hyphen and parentheses with at least 3 digits); **Hours** (a Persian and an English textarea, at most 300); **Address** (a Persian and an English textarea, at most 500) with the **Maps link** (`http(s)`, at most 2,000 characters, helper "Shown only while an address is set for the visitor's language"); **Messaging links** (at most 6) and **Social links** (at most 8). A link row has a platform label (1 to 40), an `http(s)` URL (at most 500), up/down buttons and Remove; **Add link** appends a row. Duplicate platform labels in a group are rejected case-insensitively with a friendly error on the row (the database unique index stays the backstop). Every field is optional and each language is independent; an empty field is not shown publicly, and a fully empty tab is valid. A badge reads "Configured" or "Not configured: the Contact page shows only the form". Two **View page** links open `/contact` and `/en/contact` in a new tab. The Telegram contact link here is a public link and is unrelated to the Telegram alert subscription.

`GET /api/v1/admin/shop-content/contact` and `PUT` (whole-document replace of the fields and both link lists in one transaction, with the stale check) follow the same error codes as About.

#### Scenario: Save contact details

- **WHEN** an admin sets an email, a phone, an English address with a maps link and one messaging link and saves
- **THEN** site-info serves them within about a minute and one `shop_contact.update` event is written

#### Scenario: Empty tab

- **WHEN** an admin clears every field and saves
- **THEN** the save succeeds, the badge reads "Not configured", and the public page shows only the form

#### Scenario: Duplicate platform label

- **WHEN** two social links are labelled "Instagram" and "instagram"
- **THEN** the row shows a duplicate error and nothing is saved

#### Scenario: No-change save

- **WHEN** an admin saves values equal to the stored ones (the form was edited and reverted)
- **THEN** the save succeeds without writing an audit event

### Requirement: Messages tab

A data table like the Reviews moderation page: 20 rows per page, explicit Previous/Next, no page-size selector, no sortable headers and no bulk actions. Columns: **Sender** (the full name; the phone in local form, always left-to-right; a "Signed-in customer" badge when linked), **Message** (a two-line excerpt), **Received** (date and time in the active calendar), and on Handled also the handler's name and the handling time. A purged row shows "Personal details removed". Order: New oldest first (first in, first out), Handled most recently handled first.

Inner tabs **New | Handled** (no "All"), default New, labelled "New (n)" from the server count. One search box (debounced 300 ms): text that normalizes as an Iranian mobile or landline number is an exact phone match; anything else is an escaped, normalized contains-match on the given name, family name and message text. There is no date filter in v1. URL state with `replace`: `tab`, `status`, `q`, `page` and `message` (the open Sheet); a `page` past the end moves to the last page, and changing status or search resets the page.

States: skeleton rows while loading; New empty "No messages waiting"; Handled empty "No handled messages yet"; a search with no match shows the filtered-empty block with Clear; a failed load shows an error block with Retry.

#### Scenario: New messages oldest first

- **GIVEN** three new messages received at 10:00, 11:00 and 12:00
- **WHEN** an admin opens Messages
- **THEN** the 10:00 message is first and the tab label reads "New (3)"

#### Scenario: Search by phone

- **WHEN** an admin searches `09121234567` (or `۰۹۱۲۱۲۳۴۵۶۷`)
- **THEN** only messages with that exact phone are listed

#### Scenario: Search by text

- **WHEN** an admin searches a word with `%` or `_`
- **THEN** it is matched literally against names and message text

#### Scenario: Page past the end

- **WHEN** the URL has `page=99` and only 2 pages exist
- **THEN** the list shows the last page

### Requirement: Message Sheet and Mark as handled

Opening a row (or a deep link) opens a Sheet from the inline-end side (full width on phones). It shows the full name; the phone as a `tel:` link (left-to-right) with a **Copy** button; the message with its line breaks kept, rendered as text and never as HTML; the received time (`Asia/Tehran`, active calendar); the language the sender used; a "Signed-in customer" line that links to the admin user page only when the viewer may open it; and, for a handled message, who handled it and when. The footer has **Mark as handled** behind a confirmation ("Mark this message as handled? It moves to Handled and leaves every admin's inbox. This can't be undone."); a handled message has no action. A purged message shows only its metadata and "Personal details removed on {date}". A small note reads "Personal details are removed 180 days after a message is handled." The Sheet has its own skeleton and a "This message no longer exists" state with a Close button. A deep link whose message is in the other status loads the Sheet by id and switches the list to that message's status.

`GET /api/v1/admin/shop-content/messages?status=&q=&page=` returns `{ items, page, pageSize: 20, hasNext, counts: { new, handled } }`; `GET …/messages/{id}` returns one message; `POST …/messages/{id}/handle` is idempotent (a repeat returns the current state and writes no audit event). An unknown id is `404`. Listing and opening are not audited and no personal field appears in logs or audit.

#### Scenario: Mark as handled

- **WHEN** an admin confirms Mark as handled on a new message
- **THEN** it moves to Handled with the handler and time, the "New (n)" count and the nav badge drop by one, the inbox item resolves for every admin, and one `contact_message.mark_handled` event is written

#### Scenario: Cancelling the confirmation

- **WHEN** an admin opens the confirmation and cancels
- **THEN** the message stays New and nothing is written

#### Scenario: Two admins handle the same message

- **WHEN** both press Mark as handled
- **THEN** the second call returns the current state and writes no second audit event

#### Scenario: Deep link from the inbox

- **WHEN** an admin follows the inbox item for a message that is already handled
- **THEN** the Sheet opens that message and the list switches to Handled

#### Scenario: Purged message

- **GIVEN** a message whose personal details were removed
- **WHEN** an admin opens it
- **THEN** the Sheet shows its metadata and "Personal details removed on {date}", with no name, phone or text

#### Scenario: Message text is never HTML

- **WHEN** a message body contains `<img src=x onerror=alert(1)>`
- **THEN** the Sheet and the list show it as literal text

### Requirement: Nav count and inbox integration

The Shop content nav item shows a badge counting messages that are `new` and not yet purged: a new nav count key `newContactMessages`, owned by `manage-shop-content`, computed and included in `GET /api/v1/admin/nav-counts` only for admins holding the permission (`.specs/admin-shell/spec.md`). Every new message raises one inbox item of the type `contact.message_waiting` for admins holding the permission, in the same transaction as the message (`.specs/notifications/spec.md`). **Opening a message in the Sheet does not change any admin's inbox read state**; only clicking the inbox item does (the existing rule). Marking the message handled resolves the item for everyone. The inbox item links to the Messages tab with the message id.

#### Scenario: Badge only for holders

- **GIVEN** a new message and two admins, one with `manage-shop-content`
- **WHEN** both load the admin
- **THEN** only the holder sees the badge and the nav-counts answer of the other has no such key

#### Scenario: Opening does not read the inbox item

- **WHEN** an admin opens a message in the Sheet
- **THEN** their inbox item stays unread and the item resolves only when the message is handled

### Requirement: Audit events

Four action keys, written in the same transaction as the change (the registry entries are in `.specs/admin-audit-log/spec.md`): `shop_about.update` (entity About, id `1`; the safe summary lists only the areas that changed: excerpt, body, hero as set, replaced or removed, highlights with the new count, and whether it was the first publish; never any text); `shop_contact.update` (old to new for phone, email and maps link, and only "changed" flags, counts and platform names for hours, address and the link lists; a save that changes nothing writes no audit event); `contact_message.mark_handled` (admin actor; the summary is status `new` to `handled` only); and `contact_message.purge` (system actor; counts only). Submitting a message and listing or opening messages are not audited.

#### Scenario: Summaries never hold text

- **WHEN** an admin changes the About body and the English excerpt
- **THEN** the `shop_about.update` summary lists `body` and `excerpt` as changed areas and contains no part of either text

### Requirement: Accessibility and states

Every icon-only button has an accessible name; errors are announced through a live region; focus is visible; the Sheet traps and restores focus (Reka behaviour); the page is usable by keyboard only. The page is axe-clean in both languages and both colour schemes at desktop and phone widths.

## Out of scope

The FAQ tab and policy forms; in-app replies, attachments and sender confirmations; reopening, editing, deleting, assigning or exporting messages; bulk actions; a date-range filter (all "Later"); more than one address; drag-and-drop highlight ordering; a view-only mode.

## Verification and acceptance

Per `.specs/shop-content/spec.md` (Testing decisions are in the parent spec GitHub #282): real-PostgreSQL service tests for save, stale, sanitize, list, search, handle, nav count and audit; one Playwright spec for this page (tabs, URL state, dirty dot and discard guard, stale notice with kept text, editor and link policy, highlights, hero and arch preview, Contact link lists, Messages list/search/Sheet/confirmation/purged view/deep link, nav badge and inbox item, a guard matrix, axe).

## Assumptions and open items

All copy is draft and unapproved in both languages (`i18n/unapproved.md`). The audit labels, the "Signed-in customer" wording and the Sheet note are drafted. No product question remains open for this spec.
