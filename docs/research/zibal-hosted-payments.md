# Zibal for order payments and wallet top-ups

Research for [Verify the Zibal hosted payment contract against primary sources](https://github.com/default64bit/Perfume-Shop/issues/458), 2026-12-12. This is a documentation review. No merchant credentials, payment requests or live tests were used.

**Planning recommendation.** The standard hosted flow fits the shop’s existing GET callback. Limit each Zibal intent to one issued redirect until there is evidence that stale charges can be neutralized. Require individual reconciliation for uncertain receipts. Zibal documents automatic return after 20 minutes for its separate Lazy flow only. The [payment contract](../../.specs/payments/spec.md), [ADR-0021](../adr/0021-provider-agnostic-payment-interface.md) and [Zibal’s explanation of callback limits][callback] are the basis for this recommendation.

## Sources and scope

The primary contract is [Zibal’s IPG OpenAPI JSON][spec], version 1.0.0, SHA-256 `62042866cb9522f46a47dbecaf74801159fc60c8bc3556a903f7a2f18e09bedb`. Its introductory text, path schemas and Persian tables under `tags` describe the standard and Lazy protocols. Zibal’s own [API guide][api], [result tables][codes], [callback notes][callback] and [checklist][checks] explain implementation choices. Examples and suggested recovery algorithms are guidance. The shop retains ownership of settlement policy.

## Standard hosted contract

| Step | Evidence and implications |
| --- | --- |
| Configure | [Authentication][api] uses a string `merchant` from the gateway panel. The public test value is `zibal` on the same HTTPS API. IP allowlisting is optional. Proposal for the [agreed operator switch](https://github.com/default64bit/Perfume-Shop/issues/457) — select `NUXT_PAYMENT_PROVIDER=zibal`, read an opaque server-only `NUXT_ZIBAL_MERCHANT_ID`, leave the template empty, and reject blank or test credentials for production Zibal. Keep secrets, request bodies and card fields out of logs, audit events and client state per [Zibal’s checklist][checks] and the [shop constitution](../../.specs/constitution.md). |
| Request | [POST https://gateway.zibal.ir/v1/request][api] as JSON with `merchant`, integer `amount` in Rials and `callbackUrl`. The [schema][spec] restricts the URL to 5,000 characters and a domain related to the registered website. Use the configured HTTPS site origin and `/api/v1/payments/callback/zibal`. Send an opaque unique attempt ID in optional string `orderId` for either flow. Omit optional personal data. [Zibal’s checklist][checks] gives no request idempotency guarantee or reuse semantics for `orderId`. |
| Amount | [Request codes 105 and 113][codes] give a floor of 1,000 Rials and a general cap of 4,000,000,000 Rials. That is **100 to 400,000,000 Toman**, subject to a lower terminal cap. Multiply server-calculated Toman by ten once in the adapter. Apply limits to the gateway remainder after wallet use and to the top-up. A fully wallet-funded order bypasses Zibal under the [payments spec](../../.specs/payments/spec.md). These provider bounds do not set shop policy. |
| Redirect | Require request `result=100` and a valid `trackId` before issuing a redirect. Store this unique session identifier with provider and attempt first. The [schema][spec] uses int64, so preserve decimal identity and reject rounded values. Navigate from the registered website to `https://gateway.zibal.ir/start/{trackId}` by GET. [Zibal requires a matching Referer][api]. Test actual browser navigation and avoid [policies that strip it][checks]. |
| Callback | [Standard GET parameters][callback] are `trackId`, `success` (0 or 1), `status` and the supplied `orderId`. No documented signature authenticates these parameters. Correlate by persisted provider and track ID. Ignore unknown or malformed callbacks and check identity before claiming a verification. Neither success flag proves a payment outcome. Status 2 indicates paid but unverified, 1 paid and verified, 3 cancelled and 18 reversed in [the status table][codes]. |
| Verify | [POST https://gateway.zibal.ir/v1/verify][api] with JSON `merchant` and stored integer `trackId`. The expected amount is checked **on the response**. Require `result=100`, `status=1`, exact Rial amount, matching supplied `orderId` and a usable, previously unused `refNumber`. The response schema does not promise a `trackId` echo. Bind the request to the current attempt and its owner. Discard the masked card field. Commit at most one settlement transaction under [ADR-0021](../adr/0021-provider-agnostic-payment-interface.md). |

## Outcomes and recovery

The left column follows [the provider result tables][codes] and [OpenAPI][spec]. The right column proposes handling under [the shop’s verification and reconciliation rules](../../.specs/payments/spec.md). HTTP 200 alone is insufficient.

| Evidence | Proposed shop behavior |
| --- | --- |
| Request failure, including 102–104 merchant, 106/117/140 callback, 115 IP, 105/113 amount | No redirect. Surface a safe error. Never retry automatically. A lost response may conceal a created session. |
| Verify 100 with inconsistent status, mismatched amount or identity, missing evidence, or reused reference | Withhold settlement. Reconcile uncertain evidence. Return a stored outcome idempotently for an exact processed duplicate. |
| Verify 201, already verified | Zibal [recommends inquiry][callback] because 201 fields are unspecified. Without an exact local success, record unknown for manual review. Exclude automated inquiry and repeat verification from this plan. |
| Verify 202, unpaid or failed | No credit. An early forged callback could race genuine payment. [Zibal suggests later verification][callback], conflicting with the shop’s single verification rule. Decide how to protect the first verification and reconcile a subsequent credible success signal. Never rely on browser failure alone. |
| Verify 203 invalid track, 102–104 or 115 configuration error, timeout, unreadable reply, 5xx or unknown code | Preserve uncertainty, record only safe diagnostics, route to manual review, and avoid automated retries or status polling. |

[Zibal’s checklist][checks] suggests a 15-second HTTP timeout, retries and background checks as engineering practice. This is separate from any payment deadline. The shop must keep a bounded timeout, **one verification per eligible attempt**, and no automated retry or polling under [ADR-0021](../adr/0021-provider-agnostic-payment-interface.md). Retain idempotent duplicates, late-order protection, separate wallet reconciliation and the release of pending order holds at cancellation or expiry under the [shop spec](../../.specs/payments/spec.md).

## Questions before launch

- **Standard versus Lazy.** [Lazy][api] uses `/request/lazy`, a JSON POST callback and `/verify`. It returns unverified funds to the paying card after 20 minutes. [Zibal leaves the standard verify window unspecified][callback]. The reviewed [OpenAPI][spec] gives no standard session lifetime, guarantee that a newer track invalidates an earlier one, or equivalent standard reversal guarantee. Confirm these with Zibal before promising automatic returns, permitting replacement links or bulk-closing missing callbacks as unpaid.
- **Merchant setup.** Confirm activation and contract, the actual gateway cap, registered site and callback domain, outbound IP if restricted, and the browser Referer. [Request codes][codes] and [the launch checklist][checks] identify these constraints. Test exact amount boundaries and unsupported wallet remainders. Keep merchant values private.
- **Acceptance.** Exercise [the documented test merchant][api] outside production when implementation is authorized. Cover separate orders and top-ups, concurrent duplicate callbacks, a forged early return, a lost verify response, stale and expired attempts, mismatched amounts and provider changes while an attempt is open. [ADR-0021](../adr/0021-provider-agnostic-payment-interface.md) requires contract tests before adding a supported provider. The [Zarinpal-only v1 scope](../../.specs/decision-log.md) needs an explicit amendment first.

[spec]: https://api.zibal.ir/static/helpdocs/ipg.json
[api]: https://github.com/zibalco/zibal-payment-skill/blob/55daebe4c334a6ad6efacfebee69cae19dc87430/references/api.md
[codes]: https://github.com/zibalco/zibal-payment-skill/blob/55daebe4c334a6ad6efacfebee69cae19dc87430/references/result-codes.md
[callback]: https://github.com/zibalco/zibal-payment-skill/blob/55daebe4c334a6ad6efacfebee69cae19dc87430/references/callback.md
[checks]: https://github.com/zibalco/zibal-payment-skill/blob/55daebe4c334a6ad6efacfebee69cae19dc87430/references/security-checklist.md
