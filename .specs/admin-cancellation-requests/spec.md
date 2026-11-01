# admin-cancellation-requests

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Cancellation requests** destination (`/admin/cancellation-requests`, `/en/admin/cancellation-requests`; nav key `cancellation-requests`, page permission `review-cancellation-requests`, which already requires `view-orders`): the queue, the approve and reject decisions taken on the order detail's Cancellation request panel, and their API. The request rules (reasons, note, limit, no withdraw, the shipment block) are owned by `.specs/orders/spec.md`; the shopper's form by `.specs/profile/spec.md`; the refund that follows by `.specs/refunds/spec.md`.

Source decisions: wayfinder map GitHub #213, ticket Cancellation requests: queue and decision (#225). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

## Purpose

Let a reviewer decide every shopper request in order of arrival, with the whole order in view, so a cancelled order never ships and a rejected one resumes promptly.

## Requirements

### Requirement: Queue page

An `AdminPageHeader` "Cancellation requests", tabs, a search box and a data table with Previous/Next, 20 rows.

- **Tabs:** **Pending** (default, label with count, oldest first), **Approved** and **Rejected** (newest decision first).
- **Search:** an Iranian mobile is an exact match on the purchaser phone; digits are an exact order number. No other filters.
- **URL:** `tab`, `q`, `page`, written with `replace`.
- **Columns:** **Requested** (date, time, and the waiting age such as "3 h" on Pending); **Order** (number, the link); **Customer** (snapshot name, full phone); **Order state** badge (Paid or Processing); **Total**; **Reason** (the reason label, note clamped to one line); on Approved and Rejected also decided by, decided at and the rejection reason clamped.
- **States:** skeleton rows; dimmed refetch; "No cancellation requests waiting", "No approved requests", "No rejected requests"; "No requests match" with Clear; inline error with Retry; phones scroll horizontally with Order first.

Reason labels (both locales, the same as the shopper's): `changed_mind` "Changed my mind", `ordered_by_mistake` "Ordered by mistake", `delivery_too_slow` "Delivery is taking too long", `wrong_details` "Wrong address or details", `other` "Other".

### Requirement: Decisions happen on the order detail

There is no Sheet. A row opens `/admin/orders/{orderId}` scrolled to its **Cancellation request** panel, and that page's Back link returns to this queue with its filters. The panel lists every request for the order (reason, note, time, status, decided by, rejection reason); **Approve** and **Reject** sit on the pending request for `review-cancellation-requests`. On an order the admin purchased they are hidden and refused (`403 own_order`: "Another admin must decide a request on your own order."); super admins are not exempt.

### Requirement: Approve

A confirm "Cancel order ۱۰۰۰۰۷? This can't be undone. The refund of {payable total} Toman is handled next." Then one transaction: lock the order row, then the request row; request → `approved` with the deciding admin and time; order `paid`/`processing` → `cancelled` through the central transition (actor the admin, history reason "Cancellation request approved"); the approved-request SMS row; resolve the "cancellation requested" attention item and create "refund awaiting completion"; an audit event. The discount redemption stays consumed. Approval creates **no** refund row and offers no method.

### Requirement: Reject

A dialog with a required **reason, 5–300 characters**, written for the customer and shown to them verbatim ("Your cancellation request was declined: …"), with a helper line saying so; trimmed, inner whitespace collapsed, line breaks kept. Request → `rejected`; the flag clears and Start processing and Mark shipped work again; the rejected-request SMS row (which never contains the reason), the attention resolution and an audit event are written in the same transaction. The shopper may file again, up to 3 requests per order.

### Requirement: Concurrency

Actions send the request `id`. Under the order row lock the server requires the request still `pending` and the order still `paid`/`processing`; otherwise it answers `409 request_already_decided` (with the current status and the deciding admin's name) or `409 invalid_transition`. The panel shows "Another admin decided this request." and refetches.

#### Scenario: Two reviewers decide one request

- **WHEN** one admin approves and a second admin presses Reject a moment later
- **THEN** the order is `cancelled` once and the second admin sees "Another admin decided this request."

#### Scenario: Shipment while a request is pending

- **GIVEN** a processing order has a pending request
- **WHEN** a fulfillment admin calls the Mark shipped transition directly
- **THEN** the server answers `409 cancellation_pending` and the order stays `processing`

### Requirement: Audit, notifications and badge

Audit `cancellation_request.approve` and `cancellation_request.reject` (with the rejection reason). SMS `order.cancellation_approved` and `order.cancellation_rejected`. Admin attention `cancellation.requested` on filing, resolved by the decision. Nav badge `countKey: pendingCancellationRequests` under `review-cancellation-requests`, equal to the Pending count.

### Requirement: Analytics strip

**Cancellation requests** (`review-cancellation-requests`): Pending with the oldest one's age (now; applies the pending view on click), Requests, Top reason and Cancelled-after-payment rate (last 30 days).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/cancellation-requests?tab=&q=&page=` | `review-cancellation-requests` | List page envelope plus `pendingCount` |
| `POST /api/v1/admin/cancellation-requests/{id}/approve` | `review-cancellation-requests` | Approve and cancel the order |
| `POST /api/v1/admin/cancellation-requests/{id}/reject` | `review-cancellation-requests` | `{ reason }` |

All `private, no-store`, Zod-validated, Origin/CSRF-protected. New `DomainError` codes: `own_order`, `request_already_decided`, `cancellation_pending`.

## Out of scope

A Sheet on this page; admin-initiated cancellation; withdrawing a request; choosing the refund method on approval.

## Verification and acceptance

`.specs/orders-effort/plan.md`, matrix rows X1–X9.

## Assumptions and open items

All copy is draft and unapproved; the waiting-age format is inferred.
