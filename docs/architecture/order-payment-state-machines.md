# Order, payment, wallet-hold, discount, and refund transitions — v1

## Order states

- `pending_payment`
- `paid`
- `processing`
- `shipped`
- `delivered`
- `expired`
- `cancelled`
- `refunded`

A pending cancellation request is a separate flag/request record, not an order state. Payment attempts, wallet holds, discount reservations, and reconciliation cases are separate records with their own bounded state/status; they must not be conflated with the order state.

## Allowed order transitions

| From              | To           | Actor/trigger                                                | Preconditions / atomic side effects                                                                                                                                                                                                                                                                                                                                                   |
| ----------------- | ------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| order creation    | `paid`       | checkout/payment service (wallet-only)                       | If available-to-spend covers the complete payable total, no gateway attempt is created. Create the order snapshot and commit the wallet debit, discount redemption, `paid` state/history, and logical notification/outbox records in one transaction.                                                                                                                                 |
| `pending_payment` | `paid`       | payment settlement service                                   | A provider adapter returned server-verified success with matching current authority, local order, amount and provider reference before the order became terminal; one order settlement idempotency key; consume one wallet hold and discount reservation; create the remaining-payment/wallet debit movement as applicable; record history + logical notifications/outbox atomically. |
| `pending_payment` | `expired`    | deadline/expiry operation                                    | Current server time is at/after authoritative deadline; no settlement committed. Atomically release active wallet hold and unconsumed discount reservation even if an external result is unknown; open/preserve a reconciliation case for unknown attempts.                                                                                                                           |
| `pending_payment` | `cancelled`  | shopper directly cancels own order                           | No admin approval/request is required for an unpaid pending order. Atomically release active wallet hold and unconsumed discount reservation; invalidate/supersede the current authority where supported; any later confirmed success becomes reconciliation only and cannot auto-fulfill.                                                                                            |
| `paid`            | `processing` | authorized fulfillment admin                                 | Order paid and no pending cancellation request.                                                                                                                                                                                                                                                                                                                                       |
| `paid`            | `cancelled`  | admin approves customer cancellation or authorized exception | Order has not shipped; request/decision is recorded. Any refund remains not completed until wallet credit/manual bank transfer is actually completed and recorded.                                                                                                                                                                                                                    |
| `processing`      | `cancelled`  | admin approves customer cancellation                         | Order has not shipped and request/decision is recorded. Same refund rule as above.                                                                                                                                                                                                                                                                                                    |
| `processing`      | `shipped`    | authorized fulfillment admin                                 | No pending cancellation request. Optional postal tracking code and the approved external Iran Post tracking link are recorded as configured by the orders spec.                                                                                                                                                                                                                       |
| `shipped`         | `delivered`  | authorized fulfillment admin                                 | Admin records delivery; no carrier API integration.                                                                                                                                                                                                                                                                                                                                   |
| `cancelled`       | `refunded`   | authorized refund completion action                          | Full refund only for an order cancelled before shipment. One selected destination receives the entire payable total: wallet credit OR a manual transfer to the user's provided card/IBAN. Do not split by original payment source. The transition is committed only after the full selected-destination refund is completed and recorded.                                             |

Other order-state transitions are forbidden unless an accepted ADR/spec is deliberately amended. Every transition writes append-only state history and a correlated audit event for admin actions.

## Payment attempt lifecycle

1. When an order is created pending payment, snapshot totals and set its base deadline to creation time + 15 minutes. Wallet top-up intents use the same payment timing policy.
2. Creating a shopper-initiated redirect is an explicit mutation that increments the redirect counter atomically; at most three redirects per intent. Every newly created redirect extends that intent's deadline by 10 minutes. Repeated requests with the same idempotency key must not increment the counter twice.
3. A redirect receives a normalized hosted URL/authority from the selected `PaymentProvider` adapter. For Zarinpal, a newly created authority supersedes the previous authority for that same intent; only the latest is current/valid. The superseded local attempt is marked `superseded`.
4. Callback parsing is normalized by the adapter. One server-side verification request is made for each processable current callback/attempt; there is no automatic verification retry and no payment-status polling. A callback for a superseded attempt cannot settle the intent.
5. `succeeded` is accepted only when provider verification succeeds and provider/intent/current authority/reference/amount all match. Repeated callbacks cannot settle an intent twice. A repeated callback for the same provider transaction is an idempotent no-op after reference matching. A distinct second verified successful gateway transaction is an overpayment reconciliation case; an authorized admin manually returns the actual extra amount and records evidence/transfer completion, without a second settlement, wallet debit, discount redemption, fulfillment, or change to the original order state.
6. `failed`, `cancelled`, or an incomplete redirect result does not by itself cancel an order. If the order remains pending, its wallet hold and discount reservation remain active and the shopper may start another permitted redirect for the same order, reusing the same hold/reservation.
7. When the shopper directly cancels a `pending_payment` order, or the order expires, the order becomes terminal and its active wallet hold and unconsumed discount reservation are released atomically regardless of unresolved provider result. An unresolved payment remains in a separate admin reconciliation case.
8. A verified success after deadline/expiry/cancellation is recorded as a verified receipt and flagged for manual reconciliation. It does not automatically fulfill or reopen the order. When authoritative merchant evidence confirms the gateway received money for that terminal order, the admin must record a completed manual external refund of the actual gateway-received amount. In a wallet-plus-gateway order, the released wallet contribution is not re-debited. A provider response that remains inconclusive after the one verification call also creates a reconciliation case.
9. For a merchant-confirmed late wallet top-up, an authorized admin may resolve its reconciliation case by posting exactly one immutable wallet credit linked to the top-up, confirmed amount, and provider reference. The credit, reconciliation resolution, and audit event are atomic. If the provider-confirmed amount differs from the requested top-up amount, the authorized admin must explicitly confirm the actual received amount and mismatch reason; the reconciliation resolution posts exactly that actual amount once, with the evidence, amount, actor, and reason audited.

## Wallet holds

- Hold creation and the available-to-spend check occur in one database transaction with a row lock/atomic conditional update sufficient to prevent concurrent spending.
- Available-to-spend equals posted ledger balance minus active holds; it cannot become negative.
- A hold is created at most once per order wallet contribution. Gateway redirects reuse the same hold. A fully wallet-funded order creates no pending hold; its wallet debit is committed directly with the `paid` transition.
- On verified timely settlement, consume the hold and post the wallet debit exactly once in the settlement transaction.
- On shopper cancellation or expiry of a pending order, release the active hold atomically even if an outcome is unknown. Reconciliation does not keep or reactivate the hold.
- On `unknown`, late success, amount/reference mismatch, unexpected success for a superseded authority, or a duplicate successful receipt, maintain a separate audited reconciliation case. Since the order is terminal after cancellation/expiry, the case cannot auto-settle or fulfill it. If an actual gateway receipt is confirmed for a terminal order, the admin records a manual external return of the actual received amount and resolves the case only when that transfer is completed and recorded.

## Discount reservations

- Create global-capacity/per-user reservation atomically when a pending order locks the code's use.
- A successful payment consumes the redemption permanently, including after subsequent refund. A fully wallet-funded order performs capacity validation and immediately consumes the redemption in the same order/wallet settlement transaction, without an externally visible pending reservation.
- Release an unconsumed reservation atomically when its pending order is directly cancelled or expires, regardless of unresolved payment outcomes. A late external receipt does not re-consume the released reservation; successful paid orders consume redemption permanently.
- Unique DB constraints and idempotency keys—not only an in-process mutex—protect global capacity and one-per-user rules.

## Refund simplicity rule

V1 has full refunds only and no independent complex refund state machine. Ordinary in-app refunds are only available for paid/processing orders cancelled before shipment; no in-app refund transition exists for `shipped` or `delivered`. The order remains `cancelled` while a refund is pending completion and moves to `refunded` only after the entire selected-destination refund is actually completed and recorded. For a mixed wallet/gateway order, one selected destination receives the full payable total, not a source-by-source split. Post-shipment damage/replacement claims are handled outside the application. Reconciliation-only external returns for late or duplicate gateway receipts remain separate exceptions and do not use the `refunded` order state. Admin/dashboard queues can identify approved refunds awaiting completion from a simple refund-completion record/flag, without introducing a separate multi-step provider refund state machine.

## Idempotency and concurrency acceptance tests

- Duplicate gateway callback/verification response cannot post two wallet debits, create duplicate redemption consumption, or duplicate paid transition/outbox records.
- Parallel checkout requests cannot reserve the same available wallet amount twice.
- Parallel orders cannot exceed a discount global cap or redeem one-per-user code twice.
- Multiple repeated redirect requests with the same idempotency key increment the redirect count once; a fourth distinct redirect is rejected.
- Redirect deadline extension and expiry run under atomic transaction/conditional update so they cannot race into an incorrect settled/expired state.
- Shopper cancellation of a pending order atomically releases its hold and unused discount reservation; a concurrent callback can either settle before the terminal transition or be routed to reconciliation after it, never both.
- A new Zarinpal authority marks the preceding attempt superseded; a callback for the superseded authority cannot settle the order.
- A wallet-only payable order (available wallet balance >= complete total) is marked paid by one transaction without a gateway attempt.
- Expiry/cancellation releases wallet holds and unconsumed discount reservations even when payment remains unknown; reconciliation stays open separately and never auto-fulfills/reopens the order.
- Fully wallet-funded checkout commits the wallet debit, discount redemption (if any), order `paid` state, state history, and logical notification/outbox entries atomically without a gateway redirect.
- Manual wallet refund can be submitted twice but credits wallet and sets `refunded` only once. Bank/IBAN refund state only changes to `refunded` after an authorized admin records completed transfer reference. Ordinary refunds after `shipped`/`delivered` are rejected; support/replacement exceptions are outside the app.
- Notification delivery failure never rolls back a domain transition; in-system/outbox event keys prevent duplicate logical events.

## Checkout quote lifecycle

The server-generated checkout quote/confirmation token expires five minutes after issuance. It is bound to the authenticated shopper, cart lines/quantities, current prices, address/contact details, locale, discount decision/reservation, delivery and gift-wrap settings, and payable total. Any material input change invalidates it. Order creation revalidates expiry, binding, current values, and unused status and recomputes the total transactionally; a token may create at most one order.
