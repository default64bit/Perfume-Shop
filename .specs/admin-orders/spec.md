# admin-orders

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Orders** destination (`/admin/orders`, `/en/admin/orders`; nav key `orders`, page permission `view-orders`): the list with its Needs action queue, search and filters; the order **detail** page `/admin/orders/{orderId}` with its sections, timeline and fulfillment actions; the pre-shipment **delivery correction**; tracking codes; the price-free **packing slip**; and the `/api/v1/admin/orders*` API. The detail page also hosts panels whose rules live elsewhere: the cancellation request panel (`.specs/admin-cancellation-requests/spec.md`), the Refund panel (`.specs/refunds/spec.md`) and the Reconciliation panel (`.specs/admin-payment-reconciliation/spec.md`). Order rules are owned by `.specs/orders/spec.md`.

Source decisions: wayfinder map GitHub #213: Admin Orders: list and search contract (#222), Admin order detail: timeline and fulfillment actions (#223), Admin order detail prototype (#224, branch `prototype/admin-order-detail`, never merged), with inputs from Refunds (#226). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

## Purpose

Let the shop see at a glance which orders need work, find any order by phone, number or name, and move an order through fulfillment with only the actions its state allows.

## Terms

- **Needs action:** the queue of orders the shop must act on now: `paid` orders awaiting processing plus refund-pending orders (`cancelled` with `paid_at` set). Orders with a pending cancellation request are flagged but worked on the Cancellation requests page.
- **Active destination:** the latest pre-shipment delivery correction, otherwise the checkout snapshot.
- **Flags:** Cancellation requested, Payment under review (an open reconciliation case), Refund pending / Refund details needed, Delivery corrected, Gift wrap.

## Requirements

### Requirement: Orders list

The page renders an `AdminPageHeader` "Orders", tabs, a toolbar and a server-driven data table with Previous/Next, 20 rows, no page-size selector and no sortable headers. While delivery is unconfigured a warning alert at the top reads "Checkout is closed until the delivery fee and free-delivery threshold are set", linking to Shop settings.

- **Tabs:** **Needs action** (default, label with count, for example "Needs action (5)"), oldest first (`created_at`, `id` ascending); **All**, newest first, with a **State** select (Any + the 8 states).
- **Search** (one box, debounced 300 ms), in this order: text that parses as an Iranian mobile (`normalizeIranianMobile`) is an exact match on the **purchaser phone snapshot or the recipient phone**; otherwise all-digit text (Persian digits normalized) is an exact **order number**; otherwise a `normalizeSearchText` contains-match on the purchaser and recipient **names**. Search applies on both tabs. No name index.
- **Filters:** **Placed between** From/To in `Asia/Tehran` days (Jalali in `fa`), reusing the Discounts date control; **Flag**: Any, Cancellation requested, Payment under review, Refund pending (covers Refund pending and Refund details needed), Delivery corrected, Gift wrap; **Clear filters** while any is active.
- **URL:** `tab` (`needs-action` default, `all`), `state`, `q`, `from`, `to`, `flag`, `page`, written with `replace`; a change resets `page`; invalid values are dropped; a page past the end moves to the last page.
- **Columns:** **Order** ("۱۰۰۰۰۷", the link); **Placed** (date and time); **Customer** (purchaser snapshot name, full phone in local LTR form, a "Disabled" badge when the account is disabled); **Items** (total quantity); **Total** (payable); **Payment** ("Wallet", "Bank", "Wallet + Bank", or "—" while unpaid); **State** (the status badge below); **Flags**. Any `view-orders` admin sees full phones. On phones the table scrolls horizontally with Order first.
- **States:** skeleton rows; dimmed refetch; "No orders yet"; "Nothing needs action"; "No orders match" with Clear filters; inline error with Retry.

Reads are not audited and run **no lazy expiry**: an overdue pending order stays pending until the tick or a shopper read expires it.

#### Scenario: Find an order by the recipient's phone

- **WHEN** an admin types «۰۹۱۲۱۲۳۴۵۶۷» on the All tab
- **THEN** orders whose purchaser or recipient phone is `+989121234567` are listed

#### Scenario: Refund pending order in the queue

- **GIVEN** a paid order was cancelled by an approved request
- **WHEN** an admin opens Orders
- **THEN** it appears in Needs action with the Refund pending flag until it is refunded

### Requirement: Status badges

Every admin order state badge (list State column, detail header, Next step card) uses colour plus a lucide icon: Pending payment amber + `clock`; Paid blue + `circle-check`; Processing violet + `package`; Shipped sky + `truck`; Delivered green + `package-check`; Cancelled red + `circle-x`; Expired grey + `hourglass`; Refunded teal + `undo-2`. Payment attempt badges: succeeded green, failed red, redirected/waiting amber, superseded neutral. The colours are admin-scoped status tokens with light and dark values (`.specs/design-system/token-implementation.md`), never storefront `--shop-*` tokens, tuned to WCAG AA.

### Requirement: Order detail layout

`/admin/orders/{orderId}` (and `/en/...`), `view-orders` (others get the admin 404; an unknown id shows "This order doesn't exist").

- **Header:** Back to the list it came from (Orders or Cancellation requests) keeping its URL filters; "Order ۱۰۰۰۰۷"; the state badge; the flags; the **Gift wrap** chip with "🎁" and an info button (shadcn Tooltip on hover and keyboard focus, `aria-describedby`): "Paid gift wrap · {fee}. No message: gift messages aren't collected in v1."; the placed date and time; **secondary actions only**: Correct delivery details (`paid`/`processing`) or Edit tracking code (`shipped`/`delivered`), and Print packing slip. View-only admins see only Print packing slip and a muted note that fulfillment needs `manage-order-fulfillment`. The customer's name links to `/admin/users/{id}` (`view-users`) and to the wallet page (`view-wallets`) when the admin holds those keys.
- **Two columns** (stacking main-first below about 900 px of content width). **Main:** the **Next step** card; the conditional Cancellation request, Refund and Reconciliation panels; **Items** (snapshot lines with images or the fixed placeholder); **Delivery** (recipient names and phone, the active destination, and a correction history: the original snapshot, then each correction with admin, reason and date); **Summary** (merchandise, discount code with %, gift wrap, delivery with the threshold used and free or not, payable total); **Payment** (wallet hold or debit, bank intent amount, deadline, redirects used, each attempt with status, time and provider reference, discount reservation status). **Side:** **Customer** (purchaser names, phone, telephone, Disabled badge); **Tracking** (code and link); **Timeline**.
- **Next step card:** the state icon, one line of what to do (paid "Pack the order and start processing"; processing "Ship the parcel"; shipped "Waiting for delivery"; delivered "Nothing left to do"; pending payment "Waiting for the shopper to pay", or "Deadline passed. It expires on the next check." when overdue; cancelled with a refund pending "Complete the refund"), and the **primary transition** button for `manage-order-fulfillment`. With a pending cancellation request it reads "A cancellation request is waiting. Decide it first.", the button is disabled and an "Open request" link scrolls to the panel.
- **Timeline:** one list, newest first, built from the order's own records (not the audit log): state changes with actor (shopper, admin name or system) and reason; payment attempts (redirected, failed, succeeded, superseded); cancellation requests and decisions; delivery corrections; tracking edits; refund details added and refund recorded; reconciliation cases opened or resolved. Date and time in `Asia/Tehran`.

### Requirement: Fulfillment actions

`manage-order-fulfillment`, always through the central transition:

- **Start processing** (`paid → processing`): one click and a toast; it resolves the "awaiting processing" attention item.
- **Mark shipped** (`processing → shipped`): a dialog with an optional tracking code (trimmed, Persian digits normalized, 1–50 letters, digits or hyphens, inline validation). The shipped SMS is written in the transition transaction, with the code when present.
- **Mark delivered** (`shipped → delivered`): a confirm; the delivered SMS is written in the transaction.
- **Edit tracking code** on `shipped`/`delivered`: audited, "No new text is sent to the shopper."; the shopper sees the current code.

Start processing and Mark shipped are disabled while a cancellation request is pending, and the server refuses them with `409 cancellation_pending`. Delivery corrections and tracking edits stay allowed. An open reconciliation case blocks nothing. There is **no admin-initiated cancel**. `paid → shipped` is forbidden.

#### Scenario: Two admins press Start processing

- **WHEN** a second admin presses Start processing on an order the first admin already moved to `processing`
- **THEN** the answer is `409 invalid_transition` with the current state, and the page shows "This order changed. Here's its current status." and refetches

### Requirement: Pre-shipment delivery correction

**Correct delivery details** (`manage-order-fulfillment`, `paid`/`processing` only) opens a dialog prefilled with the active destination: recipient given and family name, recipient phone, province (the searchable 31-province select on shadcn primitives; stored as its key), city, postal code and address, with a required internal **reason** of 3–500 characters, never shown to the shopper. Saving writes one `order_delivery_corrections` row and an audit event and sends no SMS; the shopper sees "Updated by the shop on {date}". It never changes lines, prices or totals.

### Requirement: Packing slip

**Print packing slip** opens `/admin/orders/{id}/print` (`view-orders`; browser print, no PDF) in the admin theme with a print stylesheet: order number, recipient names and phone, active address (the province always printed in Persian, since the parcel travels inside Iran) and postal code, items with size and quantity, a large gift-wrap mark when chosen, and **no prices**.

### Requirement: Concurrency and audit

Every action sends `expectedState`; the server takes the order row lock and answers `409 invalid_transition` with the current state on a mismatch. Audit: `order.start_processing`, `order.ship` (with the tracking code), `order.deliver`, `order.update_tracking`, `order.correct_delivery` (reason; no full address in the summary).

### Requirement: Analytics strip

**Orders** (`view-orders`): Net sales today (vs yesterday at the same time), Paid orders today, Awaiting processing (now; on click applies All tab, state Paid) and Median hours paid → shipped (last 30 days).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/orders?tab=&state=&q=&from=&to=&flag=&page=` | `view-orders` | List page envelope plus `needsActionCount`; items `{ id, orderNumber, createdAt, purchaserName, purchaserPhone, purchaserDisabled, itemCount, payableTotalToman, paymentSources, state, flags[] }` |
| `GET /api/v1/admin/orders/{id}` | `view-orders` | Everything on the detail page plus server-computed `allowedActions` |
| `POST /api/v1/admin/orders/{id}/transitions` | `manage-order-fulfillment` | `{ to, expectedState, trackingCode? }` |
| `PUT /api/v1/admin/orders/{id}/tracking` | `manage-order-fulfillment` | `{ trackingCode \| null }` |
| `POST /api/v1/admin/orders/{id}/delivery-corrections` | `manage-order-fulfillment` | The corrected fields and reason |
| Refund endpoints | `issue-refunds`, `view-refund-destinations` | `.specs/refunds/spec.md` |

All `private, no-store`, Zod-validated, Origin/CSRF-protected on mutations. Reads write nothing and run no lazy expiry.

## Nav badge

`countKey: ordersNeedingAction` under `view-orders`, equal to the Needs action count (`.specs/admin-shell/spec.md`).

## Data and code notes

- New indexes (one reviewed migration): `orders(created_at, id)`, `orders(purchaser_phone_snapshot)`, `orders(recipient_phone)`, a partial index for `state = 'paid'`; refund-pending lookups use the existing `order_refunds` pending index.
- `order_delivery_corrections` gains recipient given and family name columns.

## Out of scope

Order export (CSV or other); admin-initiated cancellation; editing lines or totals; a shipping-provider integration; gift messages.

## Verification and acceptance

`.specs/orders-effort/plan.md`, matrix rows A1–A16.

## Assumptions and open items

All copy is draft and unapproved; the "Wallet + Bank" wording, the stacking breakpoint and the attempt badge colours are inferred.
