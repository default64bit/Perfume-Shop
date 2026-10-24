# refunds

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the ordinary **full refund** of an order cancelled before shipment, from the moment the order is `cancelled` after payment until it is `refunded`: the admin's choice of method, the shopper's **refund details** form (card or IBAN), field encryption and the audited admin **reveal**, the wallet refund, the recorded bank transfer, and the reuse of the same form and storage for **reconciliation-only returns**. The state rules are owned by `.specs/orders/spec.md` and `.specs/payments/spec.md`; the wallet ledger by `.specs/wallet/spec.md`. The admin Refund panel lives on the order detail page (`.specs/admin-orders/spec.md`); the shopper's entry lives in the profile order dialog (`.specs/profile/spec.md`).

Source decisions: wayfinder map GitHub #213, ticket Refunds: destination collection, encryption and completion (#226), with inputs from Cancellation requests (#225) and Payment reconciliation (#227). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

## Purpose

Return the whole payable total of a cancelled order exactly once, to one destination the shop chose, without ever exposing or logging a card number or IBAN.

## Terms

- **Refund pending:** derived, never stored: `orders.state = 'cancelled' AND orders.paid_at IS NOT NULL`. It puts the order in the admin Orders **Needs action** queue.
- **Refund details:** a card number or IBAN (Sheba) plus the account holder's name, supplied by the shopper and stored only encrypted (`refund_destinations`).
- **Manual return:** the reconciliation-only return of money the gateway kept for an ended order or a duplicate charge (`.specs/admin-payment-reconciliation/spec.md`); it never changes the order state.

## Requirements

### Requirement: The admin chooses the method

Approving a cancellation request creates **no** `order_refunds` row. On a refund-pending order, an admin with `issue-refunds` chooses exactly one method in the order's **Refund** panel, which shows "Refund {payable total} Toman" with **Refund to wallet** and **Refund by bank transfer**. The whole payable total goes to the chosen destination; it is never split by the original payment sources. An admin cannot act on an order they purchased (`403 own_order`). For a **disabled** purchaser account the panel warns "This account is disabled; they can't use wallet funds until it's enabled." and suggests a bank transfer; a wallet refund stays allowed.

### Requirement: Wallet refund

**Refund to wallet** asks for confirmation ("Credit 1,200,000 Toman to {name}'s wallet? The order becomes Refunded.") and then commits **one transaction** under the order row lock and then the wallet row lock: an `order_refunds` row (`method = 'wallet'`, approved and completed by this admin), one `refund_credit` ledger entry with idempotency key `refund:<orderId>`, order → `refunded`, the refund-completed SMS row, the resolution of the "refund awaiting completion" attention item and an audit event. A repeated submit answers `200` with the existing result and never posts a second credit.

#### Scenario: Double click on Refund to wallet

- **WHEN** an admin submits the wallet refund twice
- **THEN** one ledger credit exists, the order is `refunded` once, and both answers describe the same refund

### Requirement: Bank transfer

**Refund by bank transfer** creates the `order_refunds` row (`method = 'bank_transfer'`, approved, no destination) and queues the shopper SMS **refund details needed**. The shopper's dialog then shows **Refund details needed**. Once details exist, the panel shows "Card number added {date}" or "IBAN added {date}" with **Reveal**. After transferring outside the app, the admin presses **Record transfer**: a required bank **reference** (1–100 characters) and a **transfer date** that defaults to today, is never in the future and is never before the method was chosen; the amount is the payable total, shown and not editable. One transaction completes the row, moves the order to `refunded`, writes the refund-completed SMS row, resolves the attention items and writes the audit event. Record transfer is disabled until details exist (`409 refund_destination_missing`); a second submit answers `409 refund_already_completed`.

While a bank refund has **no destination yet**, the admin MAY **Switch to wallet refund**, which runs the wallet transaction on the same row. Once the shopper has supplied details, the method is locked.

#### Scenario: Shopper never sends details

- **GIVEN** an admin chose bank transfer a week ago and no details arrived
- **WHEN** the admin presses Switch to wallet refund and confirms
- **THEN** the wallet is credited once, the row's method becomes wallet, and the order is `refunded`

### Requirement: Refund details form

The shopper reaches **Add refund details** as a second step inside the routed order dialog while the server flag `needsRefundDestination` is true. The form offers **Card** or **IBAN (Sheba)**:

- **Card:** 16 digits after normalizing Persian digits and stripping spaces and dashes, with a **Luhn** check.
- **IBAN:** `IR` + 24 digits (`IR` optional on input), with the **ISO 7064 mod-97** check.
- **Account holder name:** required, 2–100 characters.

A note says "The card or account should be in your name. We never ask for your PIN, CVV or expiry date." Until the transfer is recorded the shopper MAY **Change refund details**: each change writes a new write-once `refund_destinations` row and the refund points to the latest. Afterwards the shopper sees only "Card number added on {date}" or "IBAN added on {date}", never the value. The first submission raises the `refund.details_added` attention item; the order timeline records "Refund details added" (not the admin audit log). The app MUST NOT collect a CVV, PIN, expiry date or authentication code.

#### Scenario: Invalid IBAN

- **WHEN** the shopper submits an IBAN whose mod-97 check fails
- **THEN** the field shows an error and nothing is stored

### Requirement: Encryption and reveal

The value and the holder name are stored together in one versioned **AES-256-GCM** envelope (key version | nonce | ciphertext | tag) whose additional authenticated data binds `refund_destinations.id` and `user_id`, so a ciphertext copied to another row does not decrypt. Keys come from `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY` (current), `NUXT_REFUND_DESTINATION_ENCRYPTION_KEY_VERSION` and an optional `NUXT_REFUND_DESTINATION_PREVIOUS_KEYS` (`version:base64` list, decrypt only). New writes always use the current key; there is no re-encryption job in v1. Production configuration validation rejects a missing or malformed key. The value never reaches logs, errors, telemetry, URLs, notification payloads or audit records.

**Reveal** (`view-refund-destinations`) calls `POST .../refund/destination/reveal`; every call writes audit `refund_destination.reveal` (actor, order, row, time; never the value). The response is `private, no-store` and is not kept in the Vue Query cache; value and holder name show with **Copy** and hide again after 60 seconds or when the panel closes. Without the permission the panel shows "You don't have permission to see refund details."

### Requirement: Reconciliation-only returns reuse the form

A reconciliation manual return uses the same form and the same `refund_destinations` rows. It is reached from the ended order's dialog once a reconciliation admin presses **Ask for return details**, with the copy "The shop confirmed your bank payment of {amount} Toman for this order and will return it." and **Add return details**; the case's `refund_destination_id` points to the latest row. Top-ups never use it (they resolve by wallet credit).

### Requirement: Audit and notifications

Audit: `refund.choose_bank_transfer`, `refund.wallet` (amount), `refund.switch_to_wallet`, `refund.record_transfer` (reference and date, no destination), `refund_destination.reveal`. Shopper SMS: `order.refund_details_needed` when bank transfer is chosen and `order.refund_completed` on both completion paths. Admin attention: `refund.awaiting_completion` (created when a paid order becomes `cancelled`, resolved at `refunded`) and `refund.details_added`. Catalogs in `.specs/notifications/spec.md`.

## API contract

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `PUT /api/v1/me/orders/{id}/refund-destination` | owner | `{ kind, value, holderName }` while a bank refund is not completed, else `409 refund_destination_not_needed` |
| `PUT /api/v1/me/orders/{id}/return-destination` | owner | The same body for a reconciliation return that asked for details |
| `POST /api/v1/admin/orders/{id}/refund` | `issue-refunds` | `{ method, expectedState }`; wallet completes at once |
| `POST /api/v1/admin/orders/{id}/refund/switch-to-wallet` | `issue-refunds` | Bank refund without destination → wallet refund |
| `POST /api/v1/admin/orders/{id}/refund/complete` | `issue-refunds` | `{ externalReference, transferredOn }` |
| `POST /api/v1/admin/orders/{id}/refund/destination/reveal` | `view-refund-destinations` | The decrypted value, audited |

All under the order row lock, `private, no-store`, Origin/CSRF-protected. Errors: `409 invalid_transition`, `409 refund_already_completed`, `409 refund_destination_missing`, `409 refund_destination_not_needed`, `403 own_order`.

## Out of scope

Partial refunds; refunds after `shipped`/`delivered`; a provider refund API; splitting a refund by source; collecting card authentication data; a re-encryption job.

## Verification and acceptance

`.specs/orders-effort/plan.md`, matrix rows R1–R10, including the encryption helper's tamper, wrong-AAD, previous-key and missing-key tests.

## Assumptions and open items

All copy is draft and unapproved. The 60-second hide and the 2–100 character holder-name limit are inferred.
