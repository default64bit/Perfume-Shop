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

| From              | To           | Actor/trigger                                                   | Preconditions / atomic side effects                                                                                                                                                                                                                                                                                                         |
| ----------------- | ------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending_payment` | `paid`       | payment settlement service                                      | A provider adapter returned server-verified success with matching local order, amount and provider reference before the order became terminal; one order settlement idempotency key; consume one wallet hold and discount reservation; create paid ledger movement if applicable; record history + logical notifications/outbox atomically. |
| `pending_payment` | `expired`    | deadline/expiry operation                                       | Current server time is at/after authoritative deadline; no settled payment; redirect cap/deadline checked atomically. If any payment outcome is `unknown`, expiry does not release wallet/discount reservations until manual reconciliation establishes definite outcome.                                                                   |
| `pending_payment` | `cancelled`  | only an explicitly authorized operational path if later defined | No shopper cancellation-request flow exists for this state. Agents MUST NOT invent a new customer action; prefer expiry for unattended pending orders. If ops cancels, require recorded reason and safe resolution of financial holds.                                                                                                      |
| `paid`            | `processing` | authorized fulfillment admin                                    | Order paid and no pending cancellation request.                                                                                                                                                                                                                                                                                             |
| `paid`            | `cancelled`  | admin approves customer cancellation or authorized exception    | Order has not shipped; request/decision is recorded. Any refund remains not completed until wallet credit/manual bank transfer is actually completed and recorded.                                                                                                                                                                          |
| `processing`      | `cancelled`  | admin approves customer cancellation                            | Order has not shipped and request/decision is recorded. Same refund rule as above.                                                                                                                                                                                                                                                          |
| `processing`      | `shipped`    | authorized fulfillment admin                                    | No pending cancellation request. Optional postal tracking code and the approved external Iran Post tracking link are recorded as configured by the orders spec.                                                                                                                                                                             |
| `shipped`         | `delivered`  | authorized fulfillment admin                                    | Admin records delivery; no carrier API integration.                                                                                                                                                                                                                                                                                         |
| `cancelled`       | `refunded`   | authorized refund completion action                             | Full refund only. Wallet refund credit and state transition commit atomically. For bank/IBAN transfer, admin records completion and transaction/reference after transfer outside app; the state transition is committed only then.                                                                                                          |
| `delivered`       | `refunded`   | authorized admin exception                                      | Full refund exception has been approved and full wallet/manual transfer is completed and recorded. Delivery history remains immutable.                                                                                                                                                                                                      |

Other order-state transitions are forbidden unless an accepted ADR/spec is deliberately amended. Every transition writes append-only state history and a correlated audit event for admin actions.

## Payment attempt lifecycle

1. When the order is created, snapshot totals and set the base deadline to creation time + 15 minutes.
2. Creating a shopper-initiated payment redirect is an explicit mutation that increments the redirect counter atomically; at most three redirects per order. Every newly created redirect extends the order deadline by 10 minutes. Repeated requests for the same logical attempt must be idempotent and must not increment the counter twice.
3. A redirect receives a normalized hosted URL/authority from the selected `PaymentProvider` adapter. The shopper enters card/authentication information only in hosted Zarinpal checkout.
4. Callback parsing is normalized by the adapter. One server-side verification request is made for each callback/attempt; there is no automatic verification retry and no payment-status polling.
5. `succeeded` is accepted only when provider verification succeeds and provider/order/reference/amount all match. Repeated callbacks cannot settle an order twice.
6. `failed`, `cancelled`, or an incomplete redirect result does not by itself cancel the order. If the order remains pending, its wallet hold and discount reservation remain active and the user may start another permitted redirect for the same order, reusing the same hold/reservation.
7. A verified success after deadline/expiry/cancellation is recorded as a verified receipt and flagged for manual reconciliation. It does not automatically fulfill the order. A provider response that remains inconclusive after the one verification call also creates a reconciliation case.

## Wallet holds

- Hold creation and the available-to-spend check occur in one database transaction with a row lock/atomic conditional update sufficient to prevent concurrent spending.
- Available-to-spend equals posted ledger balance minus active holds; it cannot become negative.
- A hold is created at most once per order wallet contribution. Gateway redirects/retries reuse the same hold.
- On verified timely settlement, consume the hold and post the wallet debit exactly once in the settlement transaction.
- On definite failure followed by order expiry/cancellation, release the hold atomically with the safe terminal resolution.
- On `unknown`, late success, amount/reference mismatch, or any uncertain provider outcome, retain the hold until the admin records a reconciliation outcome supported by authoritative provider evidence. The admin resolution may lead to safe settlement/refund/release only through explicit audited actions that maintain ledger invariants.

## Discount reservations

- Create global-capacity/per-user reservation atomically when a pending order locks the code's use.
- A successful payment consumes the redemption permanently, including after subsequent refund.
- Release reservations only after definite non-payment or a safe terminal cancellation/expiry. Unknown/late payment cases keep reservations until reconciliation.
- Unique DB constraints and idempotency keys—not only an in-process mutex—protect global capacity and one-per-user rules.

## Refund simplicity rule

V1 has full refunds only and no independent complex refund state machine. The order remains in its current state while a refund is approved/pending completion, and moves to `refunded` only after the full refund is actually completed and recorded. Admin/dashboard queues can identify approved refunds awaiting completion from a simple refund-completion record/flag, without introducing a separate multi-step provider refund state machine.

## Idempotency and concurrency acceptance tests

- Duplicate gateway callback/verification response cannot post two wallet debits, create duplicate redemption consumption, or duplicate paid transition/outbox records.
- Parallel checkout requests cannot reserve the same available wallet amount twice.
- Parallel orders cannot exceed a discount global cap or redeem one-per-user code twice.
- Multiple repeated redirect requests with the same idempotency key increment the redirect count once; a fourth distinct redirect is rejected.
- Redirect deadline extension and expiry run under atomic transaction/conditional update so they cannot race into an incorrect settled/expired state.
- Late or unknown payment does not release the wallet hold/discount reservation or auto-fulfill an expired/cancelled order.
- Manual wallet refund can be submitted twice but credits wallet and sets `refunded` only once. Bank/IBAN refund state only changes to `refunded` after an authorized admin records completed transfer reference.
- Notification delivery failure never rolls back a domain transition; in-system/outbox event keys prevent duplicate logical events.
