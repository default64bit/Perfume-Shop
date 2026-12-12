# ADR-0021: Provider-agnostic payment gateway interface

- **Status:** Accepted
- **Date:** 2026-10-16

## Context

The shop launches in Iran with Zarinpal and standard Zibal IPG as its v1 hosted gateways, but the payment flow must not bind order, wallet, or checkout business logic directly to a vendor API. Future gateways should be addable by implementing one application-owned provider contract, or by declaring unsupported optional capabilities with an explicit safe fallback. V1 refunds are handled manually outside the app, so gateway refund APIs are not required.

## Decision

- All gateway requests and callbacks go through an application-owned payment-provider port. Only provider adapters may speak vendor protocols.
- The core contract supports payment initiation, callback parsing/handling, and server-side verification. Adapter outputs use normalized application statuses: `succeeded`, `failed`, `cancelled`, `pending`, `unknown`, or `unsupported`.
- A normalized `succeeded` result is permitted only after server-side verification and correlation to the stored payment attempt, expected user/order, provider reference, and expected integer-Toman amount. Client redirects and client-supplied statuses are never proof of payment.
- Provider-specific authority values, reference formats, error codes, response payloads, and currency-unit conversions remain inside each adapter. The application persists the original integer-Toman amount and validates the adapter's normalized result.
- Each adapter declares optional capabilities. If a capability is unsupported, it must return a normalized unsupported outcome or use an explicitly documented application fallback. Required verification must never be skipped, and an adapter must never emulate success for an unsupported operation.
- Provider callbacks and resulting wallet/order settlement are idempotent and protected by database constraints/transactions. Unknown/late results enter an auditable manual reconciliation path. Order cancellation/expiry releases active wallet holds and unconsumed discount reservations even when reconciliation remains open; reconciliation cases never keep customer funds reserved beyond the pending-order lifecycle. A merchant-confirmed late wallet top-up may be credited exactly once through an audited idempotent ledger entry. A gateway payment confirmed as received for a terminal expired/cancelled order is returned manually for the actual amount received; the order never reopens or fulfills automatically.
- The contract requires adapters to declare authority replacement/supersession support. Zarinpal cannot invalidate an earlier authority (amended 2026-10-21 after sandbox evidence: an older and a newer authority for the same intent were both payable), so supersession is enforced locally: each shopper-initiated redirect issues a new authority and marks the previous attempt `superseded`; only the most recent authority can be verified or settle, a payment on a superseded or `NOK` authority is never verified (the adapter sends `auto_verify: false`, so the gateway returns an unverified payment to the buyer) and a reported success is recorded for reconciliation. An adapter whose stale authorities could still capture money that cannot be neutralized this way must declare this and enforce a safe one-redirect fallback for the same intent.
- The operator selects one gateway for new payments. The first recorded attempt fixes a payment’s provider across changes and rollbacks. Callbacks correlate by stored provider and authority. Missing original credentials block continuations and send uncertain receipts to individual reconciliation. Further gateways and automated provider polling/retries are out of scope. Zarinpal allows up to three shopper-initiated redirects and Zibal allows one. Each issued redirect extends the deadline by 10 minutes. This is distinct from an automatic API retry, which is forbidden. Each callback/attempt gets one server-side verification request. An unknown result goes to manual reconciliation; the application does not issue another verification API call from the reconciliation UI.
- Manual refunds do not call a provider refund API in v1.

## Consequences

- Positive: vendor-specific behavior stays isolated; adding a future gateway primarily requires a new adapter plus capability declarations and tests.
- Positive: application services consume consistent statuses and Toman-denominated results.
- Negative: the core interface and reconciliation path must represent `unknown` outcomes without marking orders paid; order expiry/cancellation still releases wallet holds by explicit product decision, so late verified receipts require manual resolution without automatically reopening the order.
- Negative: each new adapter requires contract tests proving consistent idempotency, amount handling, callback correlation, and normalization.

## Verification requirements

- Contract tests cover initiation, callback parsing, successful/failed/unknown/unsupported outcomes, amount mismatch, duplicate callbacks, and provider-reference reuse.
- Integration tests prove that an unverified callback cannot settle an order or wallet top-up.
- Future providers cannot be marked supported until they pass the same provider contract tests.
