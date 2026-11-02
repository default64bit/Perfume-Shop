# admin-reviews

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Reviews** destination (`/admin/reviews`, `/en/admin/reviews`; nav key and route `reviews`; English label "Reviews", Persian «نظرات», as already in `i18n/locales/fa.json`): the moderation queue with its status tabs, search and filter, the review Sheet, the verify/reject/hide actions, the pending count on the Reviews nav item, and the `/api/v1/admin/reviews*` and `/api/v1/admin/nav-counts` API that backs them. The review rules themselves (ranking, text, one active review per user and perfume, statuses, public list and average, Buyer badge) are owned by `.specs/reviews/spec.md`; the storefront reading and writing of reviews by `.specs/shop-page/spec.md`. The nav badge mechanism is part of `.specs/admin-shell/spec.md`; this spec registers the Reviews count.

Source decisions: the wayfinder map "admin Reviews moderation and Wallets pages" (GitHub #169) and its tickets: Code and design readiness for admin Reviews and Wallets (#170, findings on branch `research/admin-reviews-wallets-readiness`), Reviews moderation queue: list contract and page (#171), Review moderation actions and lifecycle (#172), Pending-review count outside the Reviews page (#177). Decision record: `.specs/decision-log.md` ("Admin Reviews and Wallets").

## Purpose

Give admins with `moderate-reviews` one place to read what shoppers submitted and decide, first in first out, which reviews the shop shows, with every decision enforced by the server, recorded in the audit log, and never revealed to the author.

## Terms

- **Moderation queue**: the Pending tab of this page; pending reviews, oldest first (see `CONTEXT.md`).
- **Moderate**: verify, reject or hide one review. Each is one audited transition.
- **Reason**: the admin's internal note for a reject or hide. It is never shown to the shopper.

## Requirements

### Requirement: Reviews page and status tabs

`/admin/reviews` MUST render, for an admin holding `moderate-reviews` (page permission; others get the 404 of the admin gate), an `AdminPageHeader` titled "Reviews", a tab list **Pending | Verified | Rejected | Hidden**, a toolbar and a server-driven data table with explicit Previous/Next pagination (20 rows per page, no page-size selector, no sortable column headers). There is no "All" tab. The page opens on **Pending**. The Pending tab label shows the pending count from the list response, for example "Pending (12)", in the active locale's digits.

Order within each tab:

| Tab | Order |
|---|---|
| Pending | `created_at` ascending, then `id` ascending (first in, first out) |
| Verified | `verified_at` descending, then `id` descending |
| Rejected, Hidden | `moderated_at` descending, then `id` descending |

#### Scenario: The oldest pending review comes first

- **GIVEN** three pending reviews submitted on Monday, Tuesday and Wednesday
- **WHEN** a moderator opens Reviews
- **THEN** the Pending tab is selected, shows "Pending (3)", and lists Monday's review first

#### Scenario: Admin without the permission

- **GIVEN** an admin who does not hold `moderate-reviews`
- **WHEN** they open `/admin/reviews` by URL
- **THEN** they get the admin 404 and the Reviews nav item is absent

### Requirement: Columns and author identity

Each row shows:

- **Perfume:** the active-locale name, linking to `/admin/products/[id]`, with an "Archived" or "Draft" badge when the perfume is not published.
- **Author:** the full name (given then family; "No name" when both are empty), the phone in local `0912 000 0000` form (`dir="ltr"`, Persian digits in `fa`), and a "Disabled" badge when the account is disabled. Admins see this identity; the public list keeps showing only the author's initial (`shop-page` spec).
- **Ranking:** five small stars, with the number as screen-reader text ("3 of 5 stars").
- **Text:** an excerpt clamped to two lines.
- **Buyer:** a badge when earned, computed with the same server query the storefront uses.
- **Submitted:** the date in the active locale and calendar.
- **Moderated** (Verified, Rejected and Hidden tabs): the date and the moderator's name.
- **Reason** (Rejected and Hidden tabs): the reason, clamped to one line.
- **Actions:** a dropdown with a labelled trigger ("Actions"), shown only when at least one action applies to the row (see "Moderation actions").

On screens below `md` the table scrolls horizontally inside its container with Perfume as the first column.

#### Scenario: Disabled author

- **GIVEN** a pending review whose author's account is disabled
- **WHEN** the moderator opens the Pending tab
- **THEN** the row shows the author's name and phone with a "Disabled" badge, and Verify and Reject are still offered

### Requirement: Search, filter and URL state

The toolbar has one search box (debounced 300 ms), a **Ranking** filter (Any, 1 to 5) and a **Clear filters** control that appears while a search or filter is active.

- When the search text parses as an Iranian mobile number (`normalizeIranianMobile`), it is an exact match on the author's phone.
- Otherwise it is normalized with `normalizeSearchText` and matched as an escaped contains-match against the perfume's `search_text` (Persian and English names). There is no author-name search.
- URL query parameters: `status` (`pending` default, `verified`, `rejected`, `hidden`), `q`, `ranking` (1–5), `page`, and `review` (the open Sheet, see below), updated with `replace`. Changing the tab, search or filter resets `page` to 1. The client drops unknown or invalid values. A `page` past the end makes the client move to the last page.

#### Scenario: Find a shopper's reviews by phone

- **WHEN** the moderator types «۰۹۱۲۱۲۳۴۵۶۷» in the search box on the Verified tab
- **THEN** the URL gets `q=...`, the page resets to 1, and only that author's verified reviews are listed

#### Scenario: Search by perfume name

- **GIVEN** a pending review of «عود سلطانی» / "Sultan Oud"
- **WHEN** the moderator types "sultan"
- **THEN** that review is listed

### Requirement: Review Sheet and deep link

Clicking a row, or its "Open" action, opens a **Sheet** from the inline-end side (left in `fa`, right in `en`; full width below `sm`). It shows the full text with its line breaks kept, the ranking, the perfume (with its status badge), the author identity, the Buyer badge, the submitted, verified and moderated times, the moderator's name and the reason. The actions that apply sit in the Sheet footer. The open review is kept in the `review=<id>` URL parameter, so a reload, Back/Forward and a future admin notification can open it directly; a deep-linked review that is not on the current page is loaded with `GET /api/v1/admin/reviews/{id}`, and an unknown id shows "This review no longer exists" in the Sheet. Esc and the close button close the Sheet, remove the parameter, and return focus to the row that opened it.

#### Scenario: Deep link to a review on another page

- **GIVEN** a verified review that is on page 4 of the Verified tab
- **WHEN** an admin opens `/admin/reviews?status=verified&review=<id>`
- **THEN** page 1 is listed and the Sheet shows that review in full

### Requirement: Moderation actions

Exactly three transitions exist:

| From | Action | To | Reason |
|---|---|---|---|
| `pending` | Verify | `verified` | none |
| `pending` | Reject | `rejected` | required |
| `verified` | Hide | `hidden` | required |

`rejected` and `hidden` are **final**: there is no restore, unhide or re-verify. A mistaken reject or hide stays in the audit log and the author may submit a new review (`reviews` spec). The actions offered per tab are therefore: Pending → Verify, Reject; Verified → Hide; Rejected and Hidden → none (the rows and the Sheet are read-only). There are no bulk actions.

- **Verify** is one click, without a confirm dialog (a verified review can still be hidden).
- **Reject** and **Hide** open a small dialog with a required **reason** textarea (trimmed plain text, 3 to 500 characters, any language, a live counter) and a destructive-styled confirm button; the dialog is the confirmation. The reason is internal and is never shown to the shopper.
- **Self-moderation is forbidden:** an admin cannot verify, reject or hide a review they wrote. The actions are not offered on such a row, and the server answers `403 own_review`.
- Actions are allowed whatever the perfume's status (draft, published, archived) and whether or not the author's account is disabled.
- While a request is in flight the action control shows a spinner and is disabled. On success a toast says "Review verified" (or rejected, or hidden) with the line "Public pages update within a few minutes", the review leaves the current tab, the Sheet closes if the action came from it, and the list, the pending count and the nav badge are refetched.
- On `409 invalid_transition` the page shows "This review was already moderated" and refetches; on any other error an error toast shows and the dialog keeps the typed reason.

#### Scenario: Verify a pending review

- **WHEN** a moderator verifies a pending review
- **THEN** it is stored as `verified` with `verified_at`, `moderated_at` and `moderated_by` set, an audit event `review.verify` exists, it leaves the Pending tab, and after the public cache expires it appears on the perfume with the average updated

#### Scenario: Reject needs a reason

- **WHEN** a moderator confirms Reject with a blank reason, or with two characters
- **THEN** the dialog shows "Write a reason of at least 3 characters" and nothing is sent; the server would answer `400 validation_failed` for the same input

#### Scenario: Hide a verified review

- **WHEN** a moderator hides a verified review with the reason "Contains a phone number"
- **THEN** it is stored as `hidden` with the reason, keeps its `verified_at`, disappears from the public list and the average once the cache expires, and an audit event `review.hide` with that reason exists; the author is not told

#### Scenario: Two moderators act at once

- **GIVEN** two moderators have the same pending review open
- **WHEN** the first verifies it and the second then rejects it
- **THEN** the second request answers `409 invalid_transition`, the review stays verified, and the second moderator sees "This review was already moderated"

#### Scenario: Own review

- **GIVEN** an admin who also wrote a pending review as a shopper
- **WHEN** they open it in the queue
- **THEN** no action is offered, and a direct `POST .../verify` answers `403 own_review` and changes nothing

#### Scenario: Final states

- **WHEN** any action is requested on a rejected or hidden review, or Hide on a pending review
- **THEN** the response is `409 invalid_transition` and nothing changes

### Requirement: What a moderation records

In one database transaction the service locks the review row (`SELECT ... FOR UPDATE`), checks the transition, updates the row and writes one audit event:

- **Verify:** `status = verified`, `verified_at = now`, `moderated_at = now`, `moderated_by = actor`.
- **Reject:** `status = rejected`, `moderation_reason`, `moderated_at = now`, `moderated_by = actor`.
- **Hide:** `status = hidden`, `moderation_reason`, `moderated_at = now`, `moderated_by = actor`; `verified_at` is kept.

The review row holds only the latest moderation. **The append-only audit log is the moderation history** (`reviews` spec): actions `review.verify`, `review.reject`, `review.hide`; `entityType: "review"`; `entityId` the review id; the reason in the audit event's `reason` column; `changeSummary: { perfumeId, authorId, ranking, from, to }`. The review text is never copied into the audit. The Sheet shows only the latest action; an audit history view belongs to the audit-log page. Because only a pending review can be verified, verifying never conflicts with the one-active-review index.

#### Scenario: Audit failure rolls back

- **WHEN** the audit write fails during a hide
- **THEN** the review stays verified and the response is an error

### Requirement: Public freshness

No cache purge is added in v1. After a moderation the public review list and the perfume's rating summary follow their existing cache rules (`s-maxage=60, stale-while-revalidate=300`, `shop-page` spec), so a change can take a few minutes to show for a perfume nobody opened recently. The rating summary is computed on read, so no stored total needs updating.

### Requirement: Pending count on the Reviews nav item

The Reviews nav item registers `countKey: "pendingReviews"` with the admin-shell nav badge mechanism. The badge shows the number of `pending` reviews, in the active locale's digits, capped at "99+", hidden at zero, hidden while the sidebar is collapsed to icons (the shadcn default), with screen-reader text "Reviews, N waiting for verification". It is fetched from `GET /api/v1/admin/nav-counts` (admin-shell), which returns `pendingReviews` only to an admin holding `moderate-reviews`. A moderation action invalidates it together with the Reviews list. A failed request hides the badge and never blocks the menu.

#### Scenario: Badge after verifying

- **GIVEN** the Reviews badge shows 3
- **WHEN** the moderator verifies one pending review
- **THEN** the badge shows 2 and the tab shows "Pending (2)" without a reload

### Requirement: Loading, empty and error states

- **First load:** skeleton rows; while paging, filtering or changing tabs the previous rows stay visible, dimmed.
- **Empty tab, no search or filter:** "No reviews waiting for verification" (Pending), "No verified reviews", "No rejected reviews", "No hidden reviews". No illustration and no setup checklist (reviews have no prerequisites).
- **No results:** "No reviews match" with a Clear filters button.
- **Error:** an inline alert with Retry in the page region; a 401 uses the shell's session-ended dialog.

### Requirement: Analytics strip

**Reviews** (`moderate-reviews`): Pending with the oldest one's age (now; applies the pending queue on click), Average ranking with its count (all time) and Low rankings 1–2 (last 30 days).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

All handlers live under `/api/v1/admin/reviews`, call `requirePermission(event, "moderate-reviews")` first, send `cache-control: private, no-store`, are covered by the global Origin/CSRF guard for mutations, and validate queries and bodies with Zod (`400 validation_failed` with `fieldErrors`). Data access is in repositories, rules in services; handlers only validate, authorize and translate.

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/admin/reviews?status=&q=&ranking=&page=` | One page of the tab |
| `GET /api/v1/admin/reviews/{id}` | One review (deep link) |
| `POST /api/v1/admin/reviews/{id}/verify` | pending → verified |
| `POST /api/v1/admin/reviews/{id}/reject` | pending → rejected, body `{ reason }` |
| `POST /api/v1/admin/reviews/{id}/hide` | verified → hidden, body `{ reason }` |

**List:** `status` defaults to `pending`; fixed page size 20; offset pagination. Response `{ items, total, page, pageSize, pendingCount }`. A page past the end answers 200 with empty `items` and the real `total`.

**Item** (list, one review and every mutation response): `id`, `status`, `ranking`, `body` (full text, at most 1,000 characters), `buyer`, `createdAt`, `verifiedAt | null`, `moderatedAt | null`, `moderationReason | null`, `perfume { id, name { fa, en }, status }`, `author { id, givenName, familyName, phoneE164, disabled }`, `moderator { id, name } | null`, `ownReview` (true when the actor wrote it, so the client hides the actions).

**Errors:** `404 not_found` (unknown review, also for the deep-link read), `403 own_review`, `409 invalid_transition`, `400 validation_failed` (bad query, missing or out-of-range reason). No rate limit.

## Data and code notes

- Handlers `server/api/v1/admin/reviews/`, service `server/services/admin-reviews.service.ts`, repository `server/repositories/admin-reviews.repository.ts`; the Buyer-badge expression is shared with `catalog-reviews.repository.ts`, not copied. Shared Zod schemas in `shared/schemas/admin-reviews.ts`.
- Migration (ADR-0007, `just db-generate admin-reviews-wallets`): partial index `reviews_verified_admin_idx` on `(verified_at DESC, id DESC) WHERE status = 'verified'`; partial index `reviews_moderated_admin_idx` on `(status, moderated_at DESC, id DESC) WHERE status IN ('rejected','hidden')`. The Pending order uses the existing `reviews_moderation_queue_idx`.
- New `DomainError` code `own_review` (403).
- Vue Query: `useAdminReviews`, `useAdminReview`, mutations `useVerifyReview`, `useRejectReview`, `useHideReview`; the tab, search, filter, page and open review live in the URL, not Pinia.
- i18n under `admin.reviews.*`; Persian wording drafted and unapproved.
- `tests/fixtures/review-factory.ts` must set `moderated_by` and `moderated_at` on rejected, hidden and verified reviews it creates.

## Out of scope

- Restoring, unhiding or re-verifying a review; editing a review's text; bulk moderation; preset reasons.
- Telling the author about a rejection or hide; a shopper-facing reason.
- An author-name search; sortable column headers; a page-size selector.
- A cache purge for public review pages.
- Moderation alerts in the admin inbox and Telegram, and Dashboard queue highlights (deferred, see the decision log).
- A per-review moderation timeline (the audit-log page will show `review.*` events).

## Verification and acceptance

- **Server (integration, PostgreSQL):** each endpoint for success, validation and permission; every allowed and disallowed transition; `own_review`; concurrent verify/reject on one review (exactly one wins, the other `409`); audit event per action with the reason and no review text; rollback on audit failure; search by phone and by perfume name (Yeh/Kaf variants); the four tab orders and their tie-breaks; `pendingCount`; Buyer badge; archived and draft perfumes; disabled authors; a page past the end.
- **Unit:** query and body schemas (reason bounds, status and ranking values); phone-or-text search classification.
- **Component/E2E (Playwright, axe, `fa` RTL and `en` LTR, light and dark, 1440 and 390 px):** tabs and URL round trip; Sheet open, deep link, Esc and focus return; Verify; Reject and Hide dialogs with reason validation; the "already moderated" message; own review without actions; empty, no-results and error states; the nav badge count, cap and hiding; read-only Rejected and Hidden tabs.
- **Guard test:** every handler file calls `requirePermission(`; a non-moderator gets 403 from the API and 404 from the page.

## Constitution check

- **I. Minimal first:** three transitions, final terminal states, no history table (the audit log already is one), no cache purge, no bulk actions.
- **VI. Accessible, surface-aware UI:** stock shadcn primitives (Tabs, Table, Sheet, Dialog, Badge, DropdownMenu, Textarea, SidebarMenuBadge); labelled controls; RTL-safe logical sides.
- **VII. Security:** server-authoritative permission and transitions, row lock, Zod at the boundary, CSRF guard, audited in the same transaction, self-moderation blocked, reasons internal.
- **IX/X/XI:** repositories/services/handlers layering; Vue Query via feature composables; the Buyer badge from trusted order and payment records only.

## Assumptions (owner may change)

- The reason length (3 to 500) and the 2-line text excerpt are owner-confirmed; the 300 ms search debounce and the Sheet width follow the Products list and shadcn defaults.
- No database `CHECK` is added for `moderated_by`/`moderated_at` on moderated rows, because manual testing has set statuses directly in development databases; the factory fix covers tests.
- Persian copy for `admin.reviews.*` is drafted and unapproved.

## Open items and hand-offs

- Owner copy approval for the new `admin.reviews.*` strings.
- The audit-log page should render `review.*` events with the reason when it is built.
- Dashboard queue highlights stay a v1 requirement for a future Dashboard effort (decision log).
