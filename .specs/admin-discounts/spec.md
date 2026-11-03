# admin-discounts

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Discounts** destination (`/admin/discounts`, `/en/admin/discounts`; nav key and route `discounts`; English label "Discounts", Persian «تخفیف‌ها», as already in `i18n/locales/fa.json`): the list of discount codes, the create/edit dialog, enable/disable, delete of never-used codes, the usage counts, and the `/api/v1/admin/discounts*` API. The discount rules themselves (percentage, window, minimum, redemption limit, normalization, calculation, reservations and redemption) are owned by `.specs/discounts/spec.md`. Applying, quoting, reserving and redeeming a code belong to the Checkout/Orders effort; this spec is management only.

Source decisions: the wayfinder map "admin Discounts, Users and Roles pages" (GitHub #191) and its tickets: Code and design readiness for admin Discounts, Users and Roles (#192, findings on branch `research/admin-discounts-users-roles-readiness`), Discounts: list, code form and usage (#193). Decision record: `.specs/decision-log.md` ("Admin Discounts, Users and Roles").

## Purpose

Let an admin with `manage-discounts` create and look after percentage codes safely: the status of each code is obvious, a code that has been used can never silently change meaning, and every change is audited.

## Terms

- **Code status** (derived, never stored): Disabled, Used up, Scheduled, Ended, Active.
- **Used**: a code that has at least one `discount_reservations` row (reserved, consumed or released).
- **Usage**: Paid (consumed reservations), Pending (reserved), Remaining (redemption limit minus `used_count`, or no limit).

## Requirements

### Requirement: Code status

The server MUST derive each code's status in this order, using the current time on the server and the window as stored (UTC instants interpreted in `Asia/Tehran` for display):

1. **Disabled**: `enabled` is false.
2. **Used up**: a redemption limit is set and `used_count` has reached it.
3. **Scheduled**: now is before `starts_at`.
4. **Ended**: now is at or after `ends_at`.
5. **Active**: otherwise.

#### Scenario: Disabled wins over the window

- **GIVEN** a code whose window has not started and which is disabled
- **THEN** its status is Disabled

#### Scenario: Used up

- **GIVEN** an active-window code with a limit of 50 and `used_count` 50 (including pending reservations)
- **THEN** its status is Used up

### Requirement: Discounts list page

`/admin/discounts` MUST render, for an admin holding `manage-discounts` (others get the admin 404), an `AdminPageHeader` titled "Discounts" with a **New code** button, a toolbar and a server-driven data table with explicit Previous/Next pagination (20 rows, no page-size selector, no sortable headers).

- **Columns:** Code (monospace, `dir="ltr"`); Percentage; Window (start to end in `Asia/Tehran`, Jalali dates and Persian digits in `fa`); Minimum (Toman, or "—"); Usage ("12 / 50", or "12" with no limit, with "3 pending" beneath when reservations exist); Status badge; Actions.
- **Order:** `created_at` descending, then `id` descending.
- **Toolbar:** a search box (debounced 300 ms) with a case-insensitive contains-match on the code, a **Status** filter (All, Active, Scheduled, Ended, Disabled, Used up), and Clear filters.
- **URL state:** `q`, `status`, `page`, updated with `replace`; a filter change resets the page; invalid values are dropped.
- **States:** skeleton rows on first load; dimmed rows while refetching; "No discount codes yet" with the New code button when there are none; "No codes match" with Clear filters; inline error with Retry. On phones the table scrolls horizontally with Code first.
- **Row actions** (a labelled "Actions" dropdown): Edit; Disable or Enable; Delete (only for a code that is not used).
- **Card view** *(2026-11-03)*: the toolbar ends with the Table | Cards switch of `admin-shell` "Table and card views"; codes are row cards (percentage, code, status, window, usage, minimum, Actions). One choice covers the Codes and Promotions tabs.

#### Scenario: Filter by status

- **WHEN** the admin chooses Status → Scheduled
- **THEN** only codes whose window has not started and which are enabled and not used up are listed, and the URL reads `?status=scheduled`

### Requirement: Create and edit dialog

New code and Edit open one dialog (the simple-record pattern) with:

- **Code:** required, trimmed, 3–32 characters from Latin letters, digits, `-` and `_`; stored as typed after trimming; unique case-insensitively (`409 duplicate_code`, shown on the field).
- **Percentage:** required integer 1–99.
- **Start** and **End:** each a date picker (Persian/Jalali calendar in `fa`, Gregorian in `en`) plus a 24-hour time, interpreted in `Asia/Tehran` and stored as UTC. Start defaults to now on create; End has no default; End MUST be after Start.
- **Minimum subtotal:** optional positive integer Toman, with the hint "Merchandise before discount; delivery and gift wrap don't count".
- **Redemption limit:** optional positive integer, with the hint "Counts pending and paid orders".
- **Enabled:** a switch, on by default.

The dialog header of an existing code shows its usage (Paid, Pending, Remaining). Saving shows a toast and refreshes the list; field errors stay in the dialog.

#### Scenario: Duplicate code in another case

- **GIVEN** a code `SPRING`
- **WHEN** an admin creates `spring`
- **THEN** the response is `409 duplicate_code` and the Code field shows "This code already exists"

#### Scenario: Window in Tehran time

- **WHEN** an admin in `fa` sets Start to 1 Farvardin 1405 00:00 and saves
- **THEN** `starts_at` is stored as the UTC instant of midnight in `Asia/Tehran`, and the list shows the same Jalali date and time

### Requirement: Editing a used code

Once a code is **used**, its **code text** and **percentage** are locked: the dialog shows them disabled with "Locked because this code has been used", and a request that changes them answers `409 field_locked`. The window, minimum, redemption limit and Enabled stay editable. The redemption limit MUST NOT be set below the current `used_count` (`422 limit_below_usage` with `usedCount`; the database CHECK is the backstop). A never-used code is fully editable. Orders already created keep their snapshot (`discounts` spec).

#### Scenario: Lower the limit below usage

- **GIVEN** a code with `used_count` 12
- **WHEN** an admin sets its limit to 10
- **THEN** the response is `422 limit_below_usage` with `usedCount: 12` and nothing changes

### Requirement: Enable, disable and delete

- **Disable** opens a confirm: "Shoppers can no longer apply it. Orders already placed with it keep their discount." **Enable** needs no confirm. Disabling a disabled code or enabling an enabled one is `409 invalid_transition`.
- **Delete** is offered only for a code that is not used, behind a confirm, and removes the row. A used code answers `409 in_use`; the UI offers Disable instead.

### Requirement: Usage counts only

The list and the dialog show counts only: Paid, Pending and Remaining (or "No limit"). There is no list of the customers or orders that used a code.

### Requirement: Concurrency and audit

Edits and state actions send `expectedUpdatedAt`; a mismatch answers `409 stale_version` with the current code. Each mutation locks the code row (`SELECT ... FOR UPDATE`), so a limit change cannot race a reservation. Each mutation writes one audit event in the same transaction: `discount.create`, `discount.update` (old and new values of every changed field), `discount.enable`, `discount.disable`, `discount.delete`.

### Requirement: Analytics strip

**Discounts list** (`manage-discounts`): Discount given, Share of orders with a code and Promotion savings (last 30 days). **Discount code page** (strip key `discount`): Paid redemptions, Sales with this code and Discount given (since the code was created).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

All handlers live under `/api/v1/admin/discounts`, call `requirePermission(event, "manage-discounts")`, send `cache-control: private, no-store`, validate with Zod (`400 validation_failed`), and mutations pass the global Origin/CSRF guard.

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/admin/discounts?q=&status=&page=` | List |
| `POST /api/v1/admin/discounts` | Create |
| `PUT /api/v1/admin/discounts/{id}` | Save (with `expectedUpdatedAt`) |
| `POST /api/v1/admin/discounts/{id}/enable` | Enable (with `expectedUpdatedAt`) |
| `POST /api/v1/admin/discounts/{id}/disable` | Disable (with `expectedUpdatedAt`) |
| `DELETE /api/v1/admin/discounts/{id}` | Delete a never-used code (with `expectedUpdatedAt`) |

List response `{ items, total, page, pageSize }`; item `{ id, code, percentage, startsAt, endsAt, enabled, minSubtotalToman, maxRedemptions, usage: { paid, pending, remaining | null }, status, used, updatedAt }`. Body for create/save: `{ code, percentage, startsAt, endsAt, minSubtotalToman | null, maxRedemptions | null, enabled }` (ISO UTC instants). Errors: `409 duplicate_code`, `409 stale_version`, `422 limit_below_usage`, `409 field_locked`, `409 in_use`, `409 invalid_transition`, `404 not_found`, `400 validation_failed` (bounds, code format, window order).

## Data and code notes

- No column change. A migration adds an index on `discount_reservations (discount_code_id, status)` for the usage counts (the existing unique index is partial and per user).
- Repository `admin-discounts.repository.ts`, service `admin-discounts.service.ts`, shared Zod schemas and the status derivation in `shared/`.
- A date-and-time input for admin forms, built on the existing Reka calendar with the Persian calendar in `fa` and a 24-hour time field, interpreting values in `Asia/Tehran` (the existing date picker is date-only and reads "today" in the browser time zone).
- New `DomainError` codes: `duplicate_code`, `limit_below_usage`, `field_locked`.
- i18n under `admin.discounts.*`; Persian copy drafted and unapproved.

## Out of scope

- Applying, quoting, reserving and redeeming codes (Checkout/Orders effort).
- A per-code list of customers or orders; exports; bulk actions; fixed-amount or automatic discounts (not in v1).

## Verification and acceptance

- **Integration (PostgreSQL):** each endpoint's success, validation and permission; status derivation at window boundaries in `Asia/Tehran`; case-insensitive uniqueness; locked fields once a reservation exists (including a released one); limit below usage; delete never-used vs used; `stale_version`; audit contents; concurrent limit change against a reservation insert.
- **Unit:** the status function; the date-time conversion around Tehran midnight.
- **E2E (Playwright, axe, `fa`/`en`, light/dark, 1440/390):** list URL round trip, create and edit, Jalali input, locked fields, disable confirm, delete.

## Constitution check

- **I. Minimal first:** one dialog, counts-only usage, no new columns.
- **VII. Security:** server-authoritative permission and rules, Zod at the boundary, row lock, `expectedUpdatedAt`, audited in the same transaction.
- **Time and money:** UTC storage, `Asia/Tehran` business time, integer Toman.

## Assumptions and open items

- Persian copy for `admin.discounts.*` is drafted and unapproved.
- The 3–32 character code format is owner-confirmed; existing rows (none in any environment) are not migrated.
