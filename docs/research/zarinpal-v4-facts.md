# Zarinpal v4 facts for wallet top-up (and checkout)

- **Ticket:** issue #139 (child of map #136). Unblocks #140 and #145.
- **Researched:** 2026-10-21.
- **Question:** what does a Zarinpal v4 `PaymentProvider` adapter depend on, and what conflicts with the repo rules?

## How to read this

Every fact carries a tag.

- **[doc]** stated by Zarinpal's own documentation (URL in the Sources section).
- **[sandbox]** observed by calling `sandbox.zarinpal.com` with a throwaway random merchant UUID and fake amounts on 2026-10-21. No real merchant id, money, user data or card was involved. Sandbox is Zarinpal's own service, so it is first-party evidence, but it is **not** proof of production behavior (see "Sandbox vs production").
- **[gap]** Zarinpal does not document it. Do not assume; confirm with Zarinpal support or a production smoke test before launch.
- **[rec]** a recommendation of this note, not a Zarinpal fact.

The official docs are inconsistent in a few places (amount unit on verify, minimum amount). Those are called out where they occur.

## 1. Endpoints and hosts

| Purpose | Method and URL | Source |
|---|---|---|
| Payment request | `POST https://payment.zarinpal.com/pg/v4/payment/request.json` | [doc] connectToGateway |
| Hosted gateway (StartPay) | `https://payment.zarinpal.com/pg/StartPay/{authority}` (authority appended to the end) | [doc] connectToGateway |
| Verify | `POST https://payment.zarinpal.com/pg/v4/payment/verify.json` | [doc] connectToGateway |
| Inquiry (status only) | `POST https://payment.zarinpal.com/pg/v4/payment/inquiry.json` | [doc] Inquiry |
| Unverified list | `POST https://payment.zarinpal.com/pg/v4/payment/unVerified.json` (last 100 unverified successful payments only) | [doc] unVerified |
| Reverse | `POST https://payment.zarinpal.com/pg/v4/payment/reverse.json` (successful payments up to 30 minutes old, no fee, requires a registered server IP) | [doc] reverse |
| Fee calculation | `POST https://payment.zarinpal.com/pg/v4/payment/feeCalculation.json` | [doc] feeCalculation |
| Sandbox | Same paths on `https://sandbox.zarinpal.com/...` (docs: "change `payment.zarinpal.com` to `sandbox.zarinpal.com`") | [doc] sandBox |

- All requests and responses are JSON (`content-type` and `accept: application/json`). [doc]
- Sandbox: `request`, `verify`, `inquiry`, `unVerified` and `StartPay` work. `feeCalculation.json` returns 404 on sandbox. [sandbox]
- Unrelated: the `docs/apiDocs` GraphQL/OAuth API (`next.zarinpal.com/api/v4/graphql`) is for account management, not payments. Ignore it for the adapter. [doc] apiDocs

## 2. Payment request (`request.json`)

| Field | Type | Required | Notes |
|---|---|---|---|
| `merchant_id` | string | yes | 36-character UUID-style code. Sandbox: any random UUID. [doc][sandbox] |
| `amount` | integer | yes | See section 3 for the unit. Doc examples show both `1000` and `"1100"`; sandbox accepts a numeric string but rejects a float (`-9 The amount must be an integer`). Send a JSON integer. [doc][sandbox] |
| `currency` | string | no | `IRR` (default) or `IRT`. Sandbox rejects any other value (`-9`). [doc][sandbox] |
| `description` | string | yes | Required; max 500 characters (error `-3`). Sandbox confirms 501 chars is rejected with `-9`. Persian text is shown in the doc examples. [doc][sandbox] |
| `callback_url` | string | yes | Absolute return URL. See section 8 for domain registration. [doc] |
| `referrer_id` | string | no | Referral code; invalid value gives `-5`. Not needed. [doc] |
| `metadata` | object | no | Documented keys: `mobile`, `email`, `order_id` (all strings, optional). Also `auto_verify` (boolean, see section 7), and `card_pan` (restrict payment to one card; do not use). [doc] |

Notes:

- `metadata.order_id` is returned on verify (sandbox echoes it back; the doc's verify field table does not list it). Zarinpal does **not** enforce uniqueness; two requests with the same `order_id` both succeed. [sandbox]
- `mobile` is optional. Sandbox does not validate its format at all (accepted `123` and Persian digits). Production validation is [gap]. [rec] Normalize to ASCII digits `09xxxxxxxxx` before sending, or omit it.
- An undocumented request extra `expire_in` exists: the error list has `-40 Invalid extra params, expire_in is not valid`, but no doc describes it. Sandbox accepted `metadata.expire_in: 600` silently. [doc][sandbox] Do not use it.
- Success response (HTTP 200): `{"data":{"code":100,"message":"Success","authority":"...","fee_type":"Merchant","fee":N},"errors":[]}`. Redirect only if both `code` (100) and `authority` are present. [doc]
- Failure responses carry a non-200 HTTP status (observed 401 for `-50`/`-51`, 422 for `-9`/`-54`) and the shape `{"data":{},"errors":{"message":"...","code":-N,"validations":[]}}`. On success `errors` is `[]`; on failure `data` is `{}` (PHP empty-array JSON quirk, so production may send `[]` for `data`). The inquiry endpoint returns a different Laravel-style error body (`{"message":"Invalid authority.","errors":{"authority":["Invalid authority.","-54"]}}`). [sandbox][doc] [rec] Parse with a Zod union that accepts `data: {} | []` and `errors: [] | {code,message,validations}`.

## 3. Amount unit, currency, minimum and maximum

- Default unit is **Rial** (`IRR`). Passing `currency: "IRT"` makes `amount` mean Toman ("10,000 means 10,000 Toman is sent to the gateway"). [doc] currency page
- The currency page says "all other steps are as in the connection guide", and the connection guide says the verify `amount` is "in Rial". It never says what unit verify expects when the request used `IRT`. [doc][gap]
- **Observed on sandbox:** a request with `currency: "IRT"` and `amount: 10000`, then verify with `amount: 100000` (the Rial equivalent) failed with `-50 amounts values is not the same`; verify with `amount: 10000` succeeded. So verify uses the **same unit as the request** and the verify call carries no `currency` field. A mismatched verify did not burn the session: the correct amount verified successfully afterwards. [sandbox]
- Maximum: `-41 Maximum amount is 100,000,000 tomans` (100 million Toman, i.e. 1,000,000,000 Rial). [doc] errorList. Sandbox does not enforce it (accepted 100,000,001 Toman). [sandbox]
- Minimum: the docs disagree.
  - SDK request page: "minimum 10,000 Rial" (= 1,000 Toman). [doc]
  - `feeCalculation` page: "at least 1000 Rial". [doc]
  - Error `-4` "amount lower or higher than allowed" gives no number. [doc]
  - Sandbox: rejects below 1000 for **both** currencies (`The amount must be at least 1000`, `-9`; `IRT 999` rejected, `IRT 1000` and `IRR 1000` accepted). Verify also enforces `>= 1000`. [sandbox]
  - [rec] Treat **1,000 Toman (= 10,000 Rial)** as the safe floor, satisfying the strictest source. The wallet spec delegates min/max to "the selected gateway's constraints", so the adapter should expose `minAmountToman = 1000` and `maxAmountToman = 100_000_000`, and the top-up form should validate against them (server-side authoritative).
- [rec] Unit choice. Two safe options: (a) default Rial path, adapter sends `toman * 10` on request and verify, no `currency` field, which is the unambiguous path in the connection guide; or (b) `currency: "IRT"` on request with Toman on verify, which is what sandbox accepts and the currency page suggests. Pick one in the adapter and use it for both calls. Option (a) avoids relying on the undocumented verify-unit rule; its only cost is the `* 10` conversion, which the payments spec already allows inside the adapter. Either way run one production smoke test at the minimum amount before launch.
- `fee` / `shaparak_fee` units are not documented (sandbox fees looked like 30% of an IRT amount, so sandbox numbers are not meaningful). [gap] Store them as opaque diagnostics, never as money.

## 4. Authority

- Doc: a 36-character string beginning with `A`, described as UUID-like (example `A0000000000000000000000000000wwOGYpd`). [doc] intro
- Sandbox authorities begin with `S` and are 36 characters (docs: "all sandbox authorities start with S"). [doc][sandbox]
- [rec] Store as `varchar(36)` unique per provider; validate `^[AS][0-9A-Za-z]{35}$` loosely or just length 36. The callback query parameter is spelled `Authority` (capital A); the verify body field is lowercase `authority`.
- **Lifetime: not documented.** There is no stated authority/StartPay session expiry and no documented way to set one (see `expire_in` above). [gap] The repo's 15-minute deadline (+10 minutes per redirect) is therefore an application-side rule only; Zarinpal will not enforce it.
- Verify with an unknown authority gives `-54` (HTTP 422); malformed length gives `-9 The authority must be 36 characters`. [sandbox][doc]
- A new `request.json` call always creates a new independent authority. Zarinpal has no endpoint to cancel or invalidate an authority. See conflict C1.

## 5. Redirect and callback

- Redirect the browser to `https://payment.zarinpal.com/pg/StartPay/{authority}` (sandbox: `https://sandbox.zarinpal.com/pg/StartPay/{authority}`). [doc]
- Return is a **browser redirect (GET)** to `callback_url` with query parameters `Authority` and `Status`. `Status` is exactly `OK` or `NOK`; `NOK` means failed or cancelled by the buyer (the two are not distinguished). Call verify **only** when `Status=OK`. [doc]
- No server-to-server webhook is documented. If the buyer's browser never returns, the shop sees nothing. [doc][gap]
- The callback carries only `Authority` and `Status`; no `order_id` or amount. Correlate by looking up the stored `Authority`. A query string already present on `callback_url` is preserved and `Authority`/`Status` are appended with `&` (observed `?x=1&Authority=...&Status=OK`). [sandbox]
- Sandbox StartPay page shows no card form, only two links ("OK" and "NOK") that redirect to the callback. A NOK click followed by an OK click on the **same** authority succeeded and verified, so a `NOK` callback is not necessarily final for an authority. Re-opening StartPay for an already-paid authority returns HTTP 400. [sandbox]
- Treat `Authority` and `Status` as untrusted: `Status=OK` proves nothing until verify succeeds. [doc]

## 6. Verify (`verify.json`)

Request: `merchant_id`, `amount` (integer, section 3), `authority`. [doc]

Success body (`data`): `code`, `message`, `ref_id` (integer), `card_pan` (masked), `card_hash` (SHA256), `fee_type`, `fee`. Sandbox also returns `wages`, `shaparak_fee`, `order_id`. [doc][sandbox]

| Code | Meaning | Source |
|---|---|---|
| 100 | Success. Returned **once**, on the first successful verify. | [doc] |
| 101 | Already verified. Every later verify of the same transaction returns 101. | [doc] |
| -9 | Validation error (missing/invalid fields, e.g. amount, authority length, merchant id length). | [doc][sandbox] |
| -10 | Terminal invalid: bad `merchant_id` **or IP address**. | [doc] |
| -11 / -15 / -16 / -17 / -19 | Terminal inactive, suspended, level too low, restricted, banned. | [doc] |
| -12 | Too many attempts in a short window (rate limit). | [doc] |
| -13 | Terminal transaction limit reached. | [doc] |
| -50 | Paid amount differs from the verify amount. | [doc][sandbox] |
| -51 | Payment failed / session not active-paid (also what an unpaid or NOK authority returns). | [doc][sandbox] |
| -52 | Unexpected error, contact support. | [doc] |
| -53 | Authority belongs to a different merchant id. (Sandbox does not check this; a wrong merchant id returned `-51`.) | [doc][sandbox] |
| -54 | Invalid authority. | [doc][sandbox] |
| -55 | Manual payment request not found. | [doc] |

Idempotency (observed): a second verify returned `101` with the same `ref_id`, `card_hash` and fees as the first `100`; a later verify with a different amount returned `-50`. So a repeat verify is safe on Zarinpal's side and carries the original `ref_id`, which lets the adapter prove a `101` matches the stored attempt. [sandbox] (The repo still forbids automatic retries; this only describes provider behavior.)

Timing: verify must happen within a limited window after payment, otherwise the payment is returned to the buyer, but **the length is not in the technical docs**.
- Session-validation doc: if verify is not called "within the stipulated period", the amount is returned to the buyer. No number. [doc][gap]
- A 2021 Zarinpal blog post says the merchant has "about 15 minutes" to verify before automatic return, and that by default Zarinpal does not auto-return and instead lists payments in `unVerified`. It is old and describes an opt-in refund mode; the 2025 session-validation doc supersedes it. [blog, secondary first-party] Confirm the current window with Zarinpal support before relying on it.
- The only hard number in the docs is the reverse limit: 30 minutes (`-63`). [doc]

Timeouts and rate limits:
- No client timeout or request-time limit is documented (doc samples set `CURLOPT_TIMEOUT => 0`). Sandbox calls took roughly 0.4 to 2 seconds, and the sandbox showed occasional unexplained 5xx/non-200 responses. [doc][sandbox]
- Rate limit: `-12` exists, and sandbox responses carry `X-RateLimit-Limit: 200` and `X-RateLimit-Remaining`. The window and production limit are not documented. [doc][sandbox][gap]
- [rec] Set an explicit adapter HTTP timeout (for example 10 to 15 seconds). A timeout or 5xx on verify is `unknown` (no automatic retry per repo rules); on request it just means no authority was issued, so the shopper can retry by user action.

## 7. Auto-verify and unverified payments (important for the repo design)

- Zarinpal can verify with the bank (PSP) by itself right after payment ("auto-verify") or wait for the merchant's verify call. The default comes from a panel setting; the optional request field `metadata.auto_verify` (boolean) overrides the panel for that payment. [doc] session-validation
  - `true`: Zarinpal finalizes automatically; no merchant verify needed.
  - `false`: Zarinpal never finalizes without the merchant's verify call; if not called in time the payment is returned to the buyer.
  - omitted: follows the panel setting.
- Sandbox does not simulate this: with `auto_verify` true or false the first merchant verify returned `100`. So production behavior (does the first merchant verify return `100` or `101` under auto-verify, and what does the panel default?) is [gap]. [sandbox]
- [rec] Send `metadata.auto_verify: false` explicitly. Then (a) our single verify call is the only finalization and returns `100` exactly once, matching the payments spec; (b) stale-authority, no-callback and expired attempts are returned to the buyer by Zarinpal instead of leaving money captured at the merchant. Consequence to decide: with `false`, the "late top-up confirmed in the merchant portal" credit path in the payments spec would mostly find nothing to confirm, because unverified money flows back to the buyer. With `true`, money is captured even when the callback never arrives, which matches the spec's reconciliation design but makes `101` on the first verify possible. This is an owner decision; see open decisions.

## 8. Domain, IP and account requirements

- `-14`: the callback URL's domain must match the domain registered for the terminal (gateway) in the Zarinpal panel. Sandbox does not check (accepted `example.com`, `http://localhost:3000/...` and even a scheme-less value). [doc][sandbox]
- `-10` ("check merchant_id or ip address") and the intro page say the merchant registers the **IP of the main server** that calls the web service. Reverse explicitly requires it (`-62`). Whether production `request`/`verify` reject unregistered IPs is [gap] but plan for it: register the egress IP of the Nuxt/Nitro container's VPS. [doc]
- `-16`/`-17`: merchant verification level (below silver, or blue level) blocks the gateway. `-13`: terminal transaction limit until documents are completed. [doc]
- `-18`: a referral/dedicated gateway code cannot be used on another site. [doc]
- HTTPS: Zarinpal states the shop's own SSL is not mandatory but recommended; the shop and Zarinpal never receive card data, which the buyer enters only on the hosted page. [doc] intro

## 9. Sandbox vs production

Sandbox (docs: use any UUID as merchant id, no real payment): it simulates request, hosted page with success/fail links, callback, verify (100 then 101), inquiry (`IN_BANK` before pay, `PAID` after pay, `VERIFIED` after verify), `unVerified` (returns canned sample rows). It does **not** simulate: merchant id validation (`-53`), callback domain (`-14`), IP restriction (`-10`), maximum amount (`-41`), real min amount semantics, authority/session expiry, auto-verify, the verify-time window, panel fee settings, real card data (fixed fake card `999999******9999` and a constant `card_hash`), or the 15-minute behaviors. Sandbox `ref_id` values are 9-digit numbers while the doc example is `201`; store `ref_id` as text or bigint. Some sandbox behaviors look like quirks (opening an unopened older authority issued with the same `order_id` returned HTTP 500; one request returned non-200 once) and must not be relied on. [sandbox]

## 10. Inquiry (status) endpoint

- `inquiry.json` with `merchant_id` + `authority` returns `data.status` of `VERIFIED`, `PAID` (paid, not verified), `IN_BANK` (in progress), `FAILED`, or `REVERSED`, plus `code`/`message`. The doc warns: never use it to confirm a payment; it only reports status. An unknown authority gives `-54`. [doc][sandbox]
- It never finalizes a payment, so it is not a "verification" call, but the repo says no automated provider call and no admin-triggered re-verification. See conflict C6 for whether an admin-triggered, read-only inquiry may be allowed. `unVerified` (list of up to 100 unverified successful payments) is likewise read-only and merchant-wide.
- No "list all transactions" endpoint exists in the payment API; the merchant portal (UI) is the evidence source the repo already assumes.

## 11. What is safe to store (no card data)

Persist (per attempt): internal attempt id, provider `zarinpal`, `authority` (unique), `ref_id` (on success), the original integer-Toman amount, the unit actually sent, callback status/received-at, verify `code`, `fee_type`, `fee` and `shaparak_fee` as opaque diagnostics, and a safe diagnostic code. [rec]

- `card_pan` arrives already masked (`502229******5995`); the masked value is permitted but not needed. [rec] Do not store it by default.
- `card_hash` is a SHA256 of the card number and is stable per card (sandbox returns a constant), so it is a cross-user/cross-order linkable identifier derived from card data. [rec] Do not persist or log it; AGENTS.md forbids storing card details and the payments spec forbids persisting unnecessary raw provider payloads. Keep only a minimal parsed result, never the raw body.
- Never log `merchant_id`. Do not put `merchant_id` or the raw response in the browser-visible callback handling.

## 12. Persian-digit and encoding gotchas

- `amount` must be an ASCII-digit JSON integer; floats are rejected. Convert from the app's integer Toman, never from a formatted (Persian-digit) string. [sandbox]
- `Authority`/`Status` are ASCII. Do not run them through locale digit normalization. [doc]
- `description` is UTF-8 JSON, max 500 characters; Persian is fine. Keep it free of user-supplied free text (use "Wallet top-up #id" style text) and strip control characters. [doc][rec]
- `mobile`: normalize Persian digits to ASCII (`09xxxxxxxxx`) before sending; Zarinpal's validation of the field is undocumented. [rec]
- Sandbox's `StartPay` page and callback use HTTP 302; the adapter should build the redirect URL itself from the authority and a configured base (`payment` vs `sandbox`), never from user input.

## 13. Conflicts with repo rules

Repo rules checked: `.specs/payments/spec.md`, `docs/adr/0021-provider-agnostic-payment-interface.md`, `.specs/decision-log.md`, `AGENTS.md`.

**C1. "New authority invalidates the previous one" is not a Zarinpal capability (real conflict).** ADR-0021 says "Zarinpal v1 issues a new authority on each shopper-initiated redirect, invalidating the prior authority", and the payments spec says Zarinpal v1 "MUST use latest-authority-wins semantics". Zarinpal has no cancel/invalidate call; every `request.json` creates an independent authority, and the older one stays payable. On sandbox an older, already-opened authority was paid and verified after a newer one existed, and two authorities for the same intent were both paid and verified (double payment). [sandbox][doc] The rule can be kept only as an **application-side** rule: mark the previous attempt `superseded` locally, refuse to settle it, and never verify it as settling. The adapter capability should be declared as "supersession not supported by the provider; enforced locally", and a payment that arrives on a superseded authority must go to reconciliation (the spec already has this: "unexpected success for a superseded authority"). Using `auto_verify: false` (section 7) lets Zarinpal return such money to the buyer automatically. The ADR and spec wording should be corrected from "invalidating" to "superseded locally".

**C2. Authority lifetime and the 15-minute / +10-minute deadline.** Zarinpal documents no authority lifetime and no way to set one. The deadline (15 minutes, +10 minutes per redirect, max 3 redirects) is purely app-enforced; the gateway session can outlive it. This is compatible with the repo rule (late success goes to reconciliation) but means "expired" in the app does not mean "dead" at Zarinpal. The repo cap of three redirects is the app's own; Zarinpal does not limit authorities per order, only the short-window rate limit (`-12`). No conflict, but the app must refuse to start a redirect after the deadline.

**C3. Amount unit.** Compatible with "integer Toman internally, convert only inside the adapter" if the adapter converts consistently. Risk: the docs do not state the verify unit when `currency: "IRT"` is used; sandbox shows verify uses the request's unit. Rial path (`toman * 10` on both calls) avoids it. Spec line "consistent conversion when verifying" is satisfied either way.

**C4. "First processable callback triggers exactly one verify" vs `Status=NOK`.** Zarinpal docs say call verify only on `Status=OK`; a `NOK` callback must not trigger verify. Sandbox shows an authority can still be paid after a `NOK`. So a `NOK` callback should be recorded as a failed outcome but must **not** consume the "exactly one verification" slot, and a later `OK` callback for the same authority must remain processable. The spec's `cancelled` normalized status cannot be derived from Zarinpal (it cannot tell cancel from failure); map `NOK` to `failed`. The spec wording should say what a `NOK` does to the attempt (needs a decision, see below).

**C5. `101` handling.** Spec: "already verified may be treated as a duplicate only after it is matched to the previously recorded attempt." Zarinpal returns the original `ref_id` on `101`, so matching works. But if auto-verify is on in production, the very first merchant verify may legitimately be `101` (undocumented), which would be classified `unknown` under a strict reading. Another reason to pin `auto_verify` explicitly.

**C6. Inquiry vs "no automatic polling / no admin-triggered provider call".** An inquiry endpoint exists and is read-only. The payments spec forbids calling the provider "verification endpoint" again during reconciliation and says unknown outcomes are not re-verified by an automated or admin-triggered provider API call; the architecture relies on the merchant portal instead. Nothing forces the adapter to implement inquiry; if the owner wants an admin "check status" button for reconciliation, that needs an explicit spec/decision-log change. Default: do not implement it in v1.

**C7. Provider fees.** Decision log: the shop absorbs provider fees; nothing extra is charged to the shopper. Zarinpal lets the panel choose `fee_type` `Merchant` or `Payer` (request/verify responses report which). If the panel is set to `Payer`, the buyer pays more than the app's amount. The panel must be set to `Merchant` for the gateway used in production, and the adapter should record `fee_type` and flag anything other than `Merchant` as a diagnostic. The request has no documented per-call fee-type switch. [doc]

**C8. Callback/domain/IP prerequisites for deployment.** Not a conflict with a rule, but production requires the callback host to match the terminal's registered domain (`-14`) and likely the server egress IP to be registered (`-10`). The spec says callback URLs are built from validated deployment config, which fits. Add both to the deployment checklist; sandbox will not catch either.

**C9. "Server-only, never log credentials".** `merchant_id` doubles as the credential (there is no secret key or signature in v4). It appears in every request body, so redact it from logs, error reports and any stored raw payload. Compatible with the spec, but worth an explicit redaction rule.

No conflict found with: no automatic verification retries (Zarinpal does not require retries, and a repeat verify is safe if ever needed), integer-Toman storage, hosted redirect (no card data touches the shop), or idempotent crediting by unique `authority`/`ref_id`.

## 14. Open decisions for the owner or coordinator

1. **`auto_verify` choice** (section 7): `false` (recommended, our verify is the only finalization, stale/no-callback money returns to the buyer) vs `true`/panel default (money captured even without a callback, reconciliation credit path stays meaningful). Also confirm with Zarinpal support the current verify window and whether the first merchant verify under auto-verify returns `100` or `101`.
2. **Unit path**: Rial (`toman * 10`, no `currency`) vs `IRT`; recommendation is Rial.
3. **Wording fixes** to ADR-0021 and the payments spec: authority supersession is local, not provider-side (C1); `NOK` callback semantics and what counts as the "processable" callback (C4).
4. **Gateway minimum/maximum** shown in the top-up form: 1,000 to 100,000,000 Toman (section 3), subject to a production check.
5. **Inquiry** in reconciliation (C6): default no.
6. **Production prerequisites**: register callback domain and egress IP; set panel fee type to `Merchant`; confirm the terminal's verification level allows the expected top-up volume.

## Sources

Zarinpal first-party documentation (fetched 2026-10-21):

- Introduction and technical vocabulary (authority format, IP registration, security): https://www.zarinpal.com/docs/paymentGateway/
- Connection guide (request, StartPay redirect, callback, verify, codes 100/101): https://www.zarinpal.com/docs/paymentGateway/connectToGateway.html
- Sandbox (host swap, `S` prefix, any UUID as merchant id): https://www.zarinpal.com/docs/paymentGateway/sandBox.html
- Error list (codes -9 to -19, -40, -41, -50 to -55, -60 to -63, 100, 101): https://www.zarinpal.com/docs/paymentGateway/errorList.html
- Currency (`IRR`/`IRT`): https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency.html
- Transaction validation, auto-verify and `metadata.auto_verify`: https://www.zarinpal.com/docs/paymentGateway/moreFeatures/session-validation.html
- Payment with a specific card (`metadata.card_pan`, verify card fields): https://www.zarinpal.com/docs/paymentGateway/moreFeatures/card-pan.html
- Transaction inquiry: https://www.zarinpal.com/docs/paymentGateway/otherMethods/Inquiry.html
- unVerified list: https://www.zarinpal.com/docs/paymentGateway/otherMethods/unVerified.html
- Reverse (30-minute window, IP requirement): https://www.zarinpal.com/docs/paymentGateway/moreFeatures/reverse.html
- Fee calculation (min 1000 Rial, `fee_type` Merchant/Payer): https://www.zarinpal.com/docs/paymentGateway/otherMethods/feeCalculation.html
- PHP SDK request page (min 10,000 Rial, currency default): https://www.zarinpal.com/docs/sdk/php/method/request
- PHP SDK verify page (amount from database, 100/101 handling): https://www.zarinpal.com/docs/sdk/php/method/verify

Zarinpal first-party blog (secondary to the docs; used only for the verify-window hint):

- 2025 (1404-05-31), validation modes in the panel: https://www.zarinpal.com/blog/?p=8240
- 2021 (1400-02-19), unverified payments and the "about 15 minutes" auto-return: https://www.zarinpal.com/blog/unverified/

Empirical sandbox calls against `https://sandbox.zarinpal.com/pg/v4/payment/*` and `/pg/StartPay/*`, 2026-10-21, random UUID merchant id, no real data.
