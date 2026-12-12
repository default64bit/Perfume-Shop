# admin-payment-reconciliation

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Payment reconciliation** destination (`/admin/payment-reconciliation`, `/en/admin/payment-reconciliation`; nav key `payment-reconciliation`, page permission `view-payment-reconciliation`, actions `resolve-payment-reconciliation`): the queue of `payment_reconciliation_cases` for orders and wallet top-ups, the case Sheet, the resolutions, the request for a shopper's return details, and the API. Which cases open and why is owned by `.specs/payments/spec.md`; the return-details form and its encryption by `.specs/refunds/spec.md`.

Source decisions: wayfinder map GitHub #213, ticket Payment reconciliation: queue, case types and resolutions (#227). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

## Purpose

Let the shop settle every payment the system could not settle by itself, from merchant-portal evidence, exactly once, without the queue drowning in abandoned gateway pages.

## Terms

- **Needs review:** `unknown`, `late_success`, `amount_mismatch`, `duplicate_success` cases; money may have been kept.
- **Likely returned automatically:** `no_callback` and `superseded_success` cases for Zarinpal, which returns unverified payments by itself. Uncertain standard Zibal IPG cases require individual review.

## Requirements

### Requirement: Queue page

An `AdminPageHeader` "Payment reconciliation", tabs, toolbar and a data table with Previous/Next, 20 rows.

- **Tabs:** **Open** (oldest first, label with the needs-review count) and **Resolved** (newest resolution first). The Open tab shows **Needs review** first and, below it, a collapsed **Likely returned automatically** group.
- **Filters:** **Case type** (6 labels) and **Subject** (All, Orders, Top-ups).
- **Search** (one box): a mobile → the user's phone; digits up to 9 → order number; longer digits → provider `ref_id`; text that looks like a Zarinpal authority → exact authority.
- **URL:** `tab`, `type`, `subject`, `q`, `page`, `case`, written with `replace`.
- **Columns:** **Opened** (date and age); **Case type** badge; **Subject** ("Order ۱۰۰۰۰۷" linking to the order detail with `view-orders`, or "Top-up" linking to the wallet page with `view-wallets`); **Customer** (name, phone); **Expected amount**; **Authority** (shortened, monospace, LTR, Copy); **Subject state**; on Resolved also the resolution, confirmed amount, resolved by and resolved at.
- **States:** skeleton rows; dimmed refetch; "Nothing to review" (the low-risk group still listed below); "No resolved cases yet"; "No cases match" with Clear; inline Retry; phones scroll horizontally with Case type first.

The page **never calls Zarinpal** (no `unVerified` or `inquiry` call); checking stays manual in the merchant portal.

### Requirement: Case Sheet

A row opens a Sheet from the inline-end side, deep-linked with `case=<id>`: a plain-language explanation of the case type (for example "We asked Zarinpal to confirm this payment and got no answer. Check the merchant portal: the payment may have been taken."); the expected amount, authority, provider `ref_id` and masked card when known; the attempt's times (redirected, callback, verification claimed, outcome); the subject's summary, state and link; other cases on the same intent; and the resolution form or the recorded resolution. The admin Wallets "Open in Payment reconciliation" link and the order detail's Reconciliation panel point to the same URL. An unknown id shows "This case doesn't exist."

### Requirement: Resolutions by subject

- **Top-up**, any type: **Credit wallet** (`wallet_credit`) or **No money received**.
- **Order**, any type: **Return to customer** (`manual_return`) or **No money received**.
- A case is **not resolvable while its subject is live** (order `pending_payment`, top-up `open`): "Wait until this order ends (by {deadline})." Nothing reopens or settles the subject.

**Form fields** (`resolve-payment-reconciliation`): every resolution needs an **evidence reference** (1–200 characters, for example the portal transaction id) and an internal **reason** (5–500 characters, never shown to the shopper). **Credit wallet:** a confirmed amount defaulting to the expected one (1 to 100,000,000; a different amount needs a **mismatch reason**) and a confirm "Credit {amount} Toman to {name}'s wallet". **Return to customer:** the same amount rules, the shopper's destination (Reveal under `view-refund-destinations`, as in `.specs/refunds/spec.md`), a required bank **transfer reference** (1–100 characters) and a **transfer date**. **No money received:** the common fields only.

**Bulk:** selected rows of the low-risk group on the current page (at most 20) can be marked **No money received** at once with one evidence note and one reason applied to each; one audit event per case; all or nothing, and a batch containing a resolved or not-low-risk case is rejected with its id.

#### Scenario: Late top-up with a different amount

- **GIVEN** a top-up of 500,000 Toman expired and the portal shows 480,000 received
- **WHEN** the admin credits 480,000 with a mismatch reason and evidence
- **THEN** one `late_topup_credit` of 480,000 is posted, the case is resolved, and a repeat submit answers `409 case_already_resolved`

### Requirement: Asking for return details

For an **order** case, **Ask for return details** (`resolve-payment-reconciliation`) sets `return_details_requested_at`. The shopper's ended-order dialog then shows "The shop confirmed your bank payment of {amount} Toman for this order and will return it." with **Add return details** (the Refunds form; `refund_destination_id` points to the latest row; changeable until the return is recorded). The request sends the `order.refund_details_needed` SMS. **Return to customer** stays disabled until details exist.

### Requirement: What the shopper sees

- **Top-up credited:** the "Top-up credited after review" history row; the pending row disappears; no SMS.
- **No money received:** a top-up's "Under review" row disappears; an order's "Under review" label becomes "Not paid" (or the order's real label).
- **Order return recorded:** the "Returned by the shop · {amount} · {date}" Transactions row and the `order.refund_completed` SMS; the order state never changes.

### Requirement: Concurrency, own account and audit

Resolve locks the case row (and the wallet row for a credit); `409 case_already_resolved` names who resolved it and when. The wallet credit is one `late_topup_credit` ledger entry with idempotency key `reconciliation:<caseId>`. An admin cannot resolve or ask for details on a case about their own payment (`403 own_case`). Audit `reconciliation.resolve` (case, resolution, expected and confirmed amounts, evidence reference, mismatch reason; never a destination), `reconciliation.request_return_details`, and `refund_destination.reveal` from this page. Each newly opened needs-review case raises the `reconciliation.needs_review` attention item; nav badge `countKey: openReconciliationCases` under `view-payment-reconciliation`, the needs-review count only.

### Requirement: Analytics strip

**Payment reconciliation** (`view-payment-reconciliation`): Needs review with the oldest case's age (now; applies the Open tab on click) and Manual returns, count and Toman (last 30 days).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/reconciliation-cases?tab=&type=&subject=&q=&page=` | `view-payment-reconciliation` | List page envelope plus `needsReviewCount` |
| `GET /api/v1/admin/reconciliation-cases/{id}` | `view-payment-reconciliation` | One case with attempt facts |
| `POST /api/v1/admin/reconciliation-cases/{id}/resolve` | `resolve-payment-reconciliation` | `{ resolution, evidenceReference, reason, confirmedAmountToman?, amountMismatchReason?, externalReference?, transferredOn? }` |
| `POST /api/v1/admin/reconciliation-cases/{id}/request-return-details` | `resolve-payment-reconciliation` | Ask the shopper for return details |
| `POST /api/v1/admin/reconciliation-cases/bulk-no-funds` | `resolve-payment-reconciliation` | `{ caseIds (max 20), evidenceReference, reason }` |

All `private, no-store`, Zod-validated, Origin/CSRF-protected.

## Data and code notes

`payment_reconciliation_cases` gains `return_details_requested_at` and a transfer date for manual returns (one reviewed migration). The existing checks already require evidence and reason on resolution, a wallet ledger entry for `wallet_credit` on top-ups only, and a destination plus external reference for `manual_return`.

## Out of scope

Calling the provider from this page; automatic resolution; a manual return for a top-up; settling or reopening an order.

## Verification and acceptance

`.specs/orders-effort/plan.md`, matrix rows P1–P12.

## Assumptions and open items

All copy is draft and unapproved; the 20-case bulk limit, the explanation sentences and the digits-up-to-9 search split are inferred.
