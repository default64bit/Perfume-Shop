# checkout

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the storefront **cart page** (`/cart`), the **checkout page** (`/checkout`), the live **checkout quote**, **order creation**, the **first and later gateway redirects** of an order, the order branch of the payment **callback**, the **result page** (`/checkout/result/{orderId}`), the shopper's **cancel** of a pending order, and the public checkout-settings read. Every route also exists under `/en/`. The order state machine, snapshot and fulfillment rules are owned by `.specs/orders/spec.md`; the provider contract, attempts, deadlines and reconciliation by `.specs/payments/spec.md`; holds and the ledger by `.specs/wallet/spec.md`; discount maths and the reservation lifecycle by `.specs/discounts/spec.md`; the browser-local cart by `.specs/cart/spec.md`; the four settings by `.specs/shop-settings/spec.md`.

Source decisions: the wayfinder map "Checkout, Orders, Cancellations, Refunds, Reconciliation and admin notifications" (GitHub #213): Cart and checkout pages (#217), Quote and order-creation contract (#218), Order payment (#219), Checkout flow prototype (#220, branch `prototype/checkout-flow`, never merged). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

## Purpose

Let a signed-in shopper turn the browser cart into one order whose total they have seen and confirmed, pay it from the wallet, the bank or both, and always know where the payment stands, without the server ever trusting a client price, total or payment status.

## Terms

- **Live quote:** the one checkout quote the checkout page keeps current; its numbers are the numbers on screen (see `CONTEXT.md`, Checkout quote).
- **Wallet contribution / bank amount:** the split of the payable total between available-to-spend wallet funds (wallet first) and the gateway.
- **Payment outcome:** the result page's reading of an order's payment: `paid`, `pending`, `not_completed`, `under_review`, `replaced`, `ended`.

## Requirements

Order payment starts, continuations and callbacks follow the original-gateway rule in the payments spec. An order without a recorded attempt uses the active gateway on its first start.

### Requirement: Cart page

`/cart` (`noindex`; the server renders the page frame, the browser-local lines render on the client) MUST use a checkout-style two-column layout:

- **Cart card** (inline-start): the header dropdown's line rows (photo, name, size, unit price, quantity control with trash at 1 and plus disabled at 5, line subtotal, a "Price changed" note). Unavailable, archived and disabled-size lines are dimmed with their reason and a **Remove** action.
- **Summary card** (inline-end): "Estimated subtotal" over purchasable lines at current prices; "Delivery and discounts are calculated at checkout"; while the threshold is set, a free-delivery hint ("Free delivery from X Toman" or "Add Y Toman more for free delivery"); and **Checkout**.
- Below `lg`: one column with a sticky bottom bar (subtotal and Checkout). Empty cart: the Figma empty state with **Browse the shop**.

**Checkout** MUST be disabled with a reason line while any line is not purchasable ("Remove the unavailable items to continue") or delivery is unconfigured ("Ordering is temporarily unavailable. Your cart is saved."). A guest gets the existing sign-in dialog with the `checkout` intent. The stored last-seen price is replaced only when the shopper confirms a total at checkout, never on the cart page. The phone Cart tab links to `/cart`; the interim cart drawer is removed. The header dropdown footer shows **View cart** (outline) and **Checkout** (primary), Checkout blocked by the same rules.

#### Scenario: Unavailable line blocks checkout

- **GIVEN** the cart holds an archived perfume and an available one
- **WHEN** the shopper opens `/cart`
- **THEN** the archived line is dimmed with its reason and Remove, the subtotal counts only the available line, and Checkout is disabled with "Remove the unavailable items to continue"

### Requirement: Public checkout settings

`GET /api/v1/public/checkout-settings` MUST return `{ checkoutAvailable, deliveryFeeToman, freeDeliveryThresholdToman, giftWrapFeeToman }` (nulls when unset) with a 60 s shared cache. The cart page and the dropdown use it for the free-delivery hint and the closed-checkout state; the checkout page relies only on the quote.

### Requirement: Checkout page

`/checkout` is private, uncached and `noindex`; a guest is redirected as in the cart spec. An empty cart or any non-purchasable line sends the shopper to `/cart`. No header item is active. The page has these cards (below `lg` in this order, one column, with a sticky bottom bar showing Total and the submit button):

1. **Your details:** given and family name prefilled from the account and editable; an edit applies **to this order only**, except when the account has no names yet, in which case they are also saved to the account. The phone is the verified account phone, **read-only** in local `0912 000 0000` form, with "Order updates are texted to this number" and no Change action. "Telephone, optional": an Iranian mobile or landline, normalized.
2. **Recipient:** a "Send to another person" checkbox. Checked: a Recipient card with given name, family name and phone, all snapshotted on the order; the recipient phone is the order-specific override, prefilled from the selected address. Unchecked: the recipient is the purchaser's names plus the selected address's recipient phone.
3. **Delivery address:** the saved addresses as radio rows (title = label or city, address lines with the province name in the viewer's language, recipient phone), the default preselected; with several addresses and no default nothing is selected and a choice is required. **Add address** opens the shared address dialog and selects the saved address; **Edit** opens the same dialog; there is no Remove here; at 10 addresses Add is disabled with the profile's cap message. The dialog scrim uses the shared blur 6.
4. **Delivery and gift wrap:** the delivery row shows the fee or **Free** once merchandise after discount reaches the threshold, with the free-delivery hint. A gift-wrap checkbox with its fee, **absent** while the fee is unset; packaging only, no message.
5. **Summary:** lines with the `Toman` unit and no brand; rows Merchandise, Discount (−), Gift wrap, Delivery, **Total = payable total**; then a separate payment block "From your wallet −X" and "To pay at the bank Y", or "Paid in full from your wallet", and the note "Your wallet is used first." The button is **Continue to payment**, or **Place order** when no bank payment is needed.
6. **Discount field:** Apply asks the server; success shows the code with "10% off merchandise" and Remove (×); a failure shows an inline reason per stable code and leaves the total unchanged.

Loading shows skeleton cards. Closed checkout shows a top notice "Ordering is temporarily unavailable. Your cart is saved." and a disabled submit. A server failure shows an inline error with Retry.

### Requirement: The live quote is the confirmation

The page MUST keep one live quote, refreshed with `POST /api/v1/me/checkout/quote` on any input change (debounced), and MUST always display that quote's numbers. Pressing the submit button sends that quote's token to `POST /api/v1/me/orders`; the press is the explicit confirmation of the total on screen. There is no separate review step.

- **Request:** cart lines (`perfumeId`, `sizeMl`, `quantity`, `lastSeenPriceToman`), `addressId`, purchaser given and family name, optional telephone, optional recipient `{ givenName, familyName, phone }`, `discountCode?`, `giftWrap`, `locale`.
- **Response:** priced lines (each with `priceChanged` and the old price), merchandise, discount result or `discountError`, delivery (fee, threshold, free or not), gift wrap, `payableTotalToman`, `walletContributionToman`, `gatewayAmountToman`, `token`, `expiresAt`, per-field validation errors. Field problems and an invalid code come back **inside a 200 quote**; only unpurchasable lines, closed checkout or a foreign address reject the quote (`409`/`422`).
- **Price changes:** changed lines are marked and the page shows "Prices changed since you added these items" with old → new per line above the summary. Stored cart prices are never rewritten by a quote. On success the ordered lines are removed. A stored price changes only when that line is added again.
- **Expiry:** the page re-quotes quietly when the five-minute quote expires (timer and window focus) and shows nothing when total and split are unchanged.
- **Stale submit:** an expired or stale token (price, settings revision, code, wallet or address changed) answers `409 quote_expired` or `409 quote_stale` **with a fresh quote**. The page swaps in the new numbers with an inline notice above the summary and never resubmits automatically: "Your total changed to X. Check it and press again."; when nothing changed, "The price check timed out. Your total is still X Toman. Press again."; when only the wallet split changed, "Your wallet balance changed, so the amount to pay at the bank is now Y Toman. Check it and press again."
- **Wallet split is bound:** `walletContributionToman` is part of the quote fingerprint; a spendable-balance change before submit makes the quote stale. There is no "don't use my wallet" option.

#### Scenario: Price changes between quote and submit

- **GIVEN** the shopper sees a live quote of 1,200,000 Toman
- **WHEN** an admin raises a price and the shopper then presses Continue to payment
- **THEN** no order is created, the answer is `409 quote_stale` with a fresh quote, the page shows the new total with "Your total changed to ..." and waits for another press

### Requirement: Gateway limits on the split

The active gateway's inclusive limits default to 1,000–100,000,000 Toman, and a gateway adapter may declare a lower effective ceiling. Both the live quote response (`gatewayLimits: { minToman, maxToman }`) and limit-rejection errors expose the effective limits so the checkout summary shows accurate localized guidance and inline errors.

- A fully wallet-funded order settles without a gateway, including totals below the minimum.
- A bank remainder of 1 to 999 Toman (when the total is at least 1,000) makes the wallet contribute less so exactly 1,000 Toman goes to the bank (hold = payable − 1,000), preserving the exact order total.
- A bank remainder above the effective ceiling rejects the quote and order creation with `gateway_amount_too_large` before any order, hold, discount reservation or redirect is created (higher totals are accepted when the wallet brings the bank portion within the ceiling).
- A payable total under 1,000 Toman that the wallet cannot fully cover is rejected with `order_amount_too_small`.

### Requirement: Order creation

`POST /api/v1/me/orders` takes the quote's inputs again plus its `token` (never a price or a total) and MUST, in **one transaction**: validate the token (owner, not expired, unused) and recompute everything (a difference answers `409 quote_stale` with a fresh quote); insert the order, its lines and state history `→ pending_payment`; mark the quote used; save the purchaser names to the account if it has none; and reserve the discount (lock the code row, check the global and per-user limits, increment `used_count`).

- **Gateway path:** hold the wallet contribution under the wallet row lock and create the payment intent with deadline `created + 15 min`.
- **Wallet-only path:** debit the wallet, consume the redemption, move the order to `paid` and write the paid notification rows; no visible reservation or intent.
- **Response:** `201 { orderId, orderNumber, status: 'pending_payment' | 'paid', redirectUrl?, paymentStartFailed? }`.
- **Replay:** a used token replayed by the same user answers `200` with the order it created; another user's token answers `404`.
- **Open-order limits:** at most **3 `pending_payment` orders per user** (`409 order_open_limit`: "You already have 3 orders waiting for payment. Pay or cancel one first.") and **10 order creations per rolling hour** (`429 order_rate_limited`).
- **Cart clearing:** on `201` or the replay `200` the client removes exactly the ordered lines (`removeMany`); every error leaves the cart unchanged; an expired or cancelled pending order never puts lines back.

#### Scenario: Double submit

- **WHEN** the shopper's browser sends the same token twice
- **THEN** one order exists, the second answer is `200` with that order, and the wallet is held and the code reserved once

#### Scenario: Fourth pending order

- **GIVEN** a shopper has three `pending_payment` orders
- **WHEN** they submit a fourth checkout
- **THEN** no order is created and the answer is `409 order_open_limit`

### Requirement: First bank redirect

After the order commits, the same request MUST ask the provider for redirect #1 in a **separate transaction** under the intent row lock, so wallet and discount locks are never held across the provider call. Success adds `redirectUrl`. A provider start failure leaves the order **pending**, uses no redirect and returns `paymentStartFailed: true`; the browser goes to the result page with "Couldn't start the payment. Nothing was charged." and **Try again**.

### Requirement: Callback, settlement and the result page

`GET /api/v1/payments/callback/{provider}` gains an order branch with the same classify → single verify → settle steps as top-ups. An order authority answers `302` to **`/checkout/result/{orderId}`** (`/en/...` from the order's checkout locale). Wallet-only orders land there after Place order. The settlement and late-callback rules are in `.specs/payments/spec.md`.

The result page is private and uncached; it reads `GET /api/v1/me/orders/{id}/payment-outcome` once after lazy expiry (no polling) and renders a **centred status card**: the status icon, an "Order {number}" tag, the outcome title and body, the outcome's actions, and the order's items and total folded into an "Items · {total}" disclosure.

| Outcome | Title / body (draft) | Actions |
| --- | --- | --- |
| `paid` | "Order placed", how it was paid | **View order** (`/profile/orders/{orderId}`), Continue shopping |
| `pending` | "Checking your payment..." | **Refresh** (no auto-refresh) |
| `not_completed` | "Payment not completed", "Pay by {time}" | **Continue payment**, **Cancel order**, View order |
| `under_review` | "We couldn't confirm the payment yet. The shop will check it. Nothing more is needed from you." | View order |
| `replaced` | "This payment link was replaced. Any charge is returned automatically." | View order |
| `ended` | "This order is no longer payable. Any charge is returned automatically." | Continue shopping, View order |

`GET /api/v1/me/orders/{id}/payment-outcome` (owner only, others `404`, `private, no-store`) returns `{ outcome, orderNumber, deadlineAt, canContinue, canCancel, startFailed, payableTotalToman, walletToman, items }` (`startFailed`: no redirect was used because the provider could not start the payment, which the card words as "Couldn't start the payment. Nothing was charged." with **Try again**; the last three fields feed the "Items · {total}" disclosure and the line saying how the order was paid; `items` are the order's snapshot lines with both names); it never calls the provider or changes attempt statuses.

### Requirement: Continue payment and cancel

- **Continue payment:** `POST /api/v1/me/orders/{id}/payment/redirect` → `{ redirectUrl }` while `canContinue` (pending, deadline in the future, below the gateway’s redirect limit, current attempt not in verification, unknown or succeeded). It reuses the hold and reservation, extends the deadline by 10 minutes and supersedes the previous attempt. Errors `409 order_not_payable` and `409 order_redirect_limit`. An unavailable original gateway returns `503 payment_unavailable` without issuing a redirect.
- **Cancel order:** `POST /api/v1/me/orders/{id}/cancel` (owner only; confirm "Cancel this order? Funds on hold go back to your wallet."). One transaction: order → `cancelled` (actor `user`), intent → `cancelled`, current attempt → `superseded`, hold and reservation released. `409 payment_in_progress` ("We're confirming a payment for this order. Try again in a minute.") while a verification is claimed without an outcome; `409 order_not_cancellable` when the order is not `pending_payment`. It frees one of the three open-order slots. The answer is `200 { "status": "cancelled" }` (`private, no-store`); a redirected attempt that never reached an outcome keeps its `no_callback` case, as at expiry. The result card offers **Cancel order** (behind the confirm) only on `not_completed` outcomes while `canCancel` is true, shows "We're confirming a payment for this order. Try again in a minute." on `payment_in_progress`, and re-reads the order after any answer but a failed request.

Every shopper order read and action (orders list and detail, result page, continue, cancel) runs lazy expiry first.

### Requirement: Motion

Motion uses the storefront motion tokens; durations are approximate and tuned against the prototype.

- **Valid code applied ("Pop + roll"):** the code chip pops in (scale about 0.6 → 1.08 → 1, about 380 ms, springy), the Discount row slides in (about 300 ms), the Total and "To pay at the bank" amounts roll from old to new (about 600 ms, ease-out), and the total row flashes the success tint once (about 900 ms).
- **Code rejected ("Shake"):** the field shakes horizontally (about 420 ms, ±6 px, symmetric so it works in RTL), its border turns destructive (about 300 ms) and the reason slides in (about 300 ms).
- **Result check mark ("Pop + draw"):** on arrival with outcome `paid` the green circle springs in (about 400 ms) and the tick draws itself (about 300 ms, from about 250 ms in). Other outcomes only pop their icon.
- **Reduced motion:** no pop, roll, shake or draw; a valid code gives a success-colour ring flash on the chip and total, a rejected code a destructive ring flash on the field, and the check mark appears drawn. A polite live region announces the applied discount and new total, the rejection reason, and "Order placed".

## Stable errors

All in the existing `{ code, fieldErrors? }` shape: `checkout_unavailable`, `cart_line_unavailable` (with the lines; the page sends the shopper to `/cart`), `cart_invalid` (empty, more than 20 lines, quantity outside 1–5, unknown size), `address_not_found`, `gift_wrap_unavailable`, `quote_expired`, `quote_stale`, `gateway_amount_too_large`, `order_amount_too_small`, `order_open_limit`, `order_rate_limited`, `order_not_payable`, `order_redirect_limit`, `order_not_cancellable`, `payment_in_progress`. Discount failures inside the quote (no reservation): `discount_invalid` (unknown or disabled), `discount_not_started`, `discount_ended`, `discount_below_minimum` (with the pre-discount minimum), `discount_used_up`, `discount_already_used`.

## API contract

| Endpoint | Who | Purpose |
| --- | --- | --- |
| `GET /api/v1/public/checkout-settings` | public, 60 s cache | Settings for the cart page and dropdown |
| `POST /api/v1/me/checkout/quote` | signed-in | The live quote |
| `POST /api/v1/me/orders` | signed-in | Create the order (and redirect #1) |
| `GET /api/v1/me/orders/{id}/payment-outcome` | owner | Result page outcome |
| `POST /api/v1/me/orders/{id}/payment/redirect` | owner | Continue payment |
| `POST /api/v1/me/orders/{id}/cancel` | owner | Cancel a pending order |

All `me` endpoints are `private, no-store`, Zod-validated, Origin/CSRF-protected on mutations, and answer `404` for another user's order.

## Data and code notes

- `orders` gains nullable recipient given name, family name and phone columns (the snapshot of the Recipient card).
- The quote fingerprint includes `walletContributionToman`.
- Indexes for the open-order and hourly limits: `orders(user_id, state)` and the creation time.
- `expireDueIntents()` and `openExpiryCase` cover order intents (`.specs/payments/spec.md`).

## Design

Figma file `CC2UAvtrSVZeDoH9pWni5m`: `Checkout / Light` `106:4383`, `/ Another person` `107:4712`, `/ Discount and gift wrap` `107:4836`, `/ Add address` `112:4727` and their dark twins. Conflicts resolved: editable phone (F1, read-only), Send to another person (F2, Recipient card), fixed delivery (F3, threshold), Total after wallet (F6, payable total plus a split block), Continue to payment without quote states (F7, live quote), address without recipient phone (F8), brand on lines (F9, none), scrim blur (F13), active Home (F14), unit-less amounts (F15). The cart page and result page have no frame and follow the checkout cards and the prototype's status card.

## Out of scope

A gift message; a "don't use my wallet" option; automatic resubmission; payment polling; shipping-provider integration; any provider other than Zarinpal or standard Zibal IPG.

## Verification and acceptance

See `.specs/orders-effort/plan.md` (test matrix rows C1–C14). Acceptance: on a fresh database with delivery configured, a shopper adds two lines, applies a code, places a mixed wallet and bank order, pays through the mock gateway and lands on the `paid` card; a second shopper's checkout goes stale on a price change and is confirmed again; a third cancels a pending order and sees the hold released.

## Assumptions and open items

All copy is draft and unapproved (Persian to be drafted). Debounce timing, motion curves and the 60 s cache value are inferred.
