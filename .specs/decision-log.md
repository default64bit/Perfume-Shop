# Product decision log — perfume shop v1

This file is the source of truth for confirmed product decisions and unresolved questions. A recommendation is not approved until the product owner confirms it. Coding agents MUST NOT silently invent behavior for an unresolved business rule.

Last updated: 2026-10-15

## Confirmed decisions

### Stack and workflow

- Database: PostgreSQL with Drizzle ORM. Prisma is not part of v1.
- API-backed frontend server state: Vue Query (`@tanstack/vue-query`). `$fetch` may be the transport inside feature query/mutation composables; pages and components must not create a parallel direct-fetch path.
- The supplied `package.json` is intentional and is the dependency-manifest source of truth. If an explicitly required package is missing, the implementation must add it deliberately (and update the lockfile) or update the related decision/spec before importing it. Do not assume omitted dependencies are installed.
- Every feature currently in the supplied specs is v1 scope, including wallet, reviews, favorites, admin permissions, and catalog sorting.
- Use the repository's `.specs/` files as the source of truth. Do not assume the OpenSpec CLI or standard OpenSpec paths exist unless added explicitly.
- Figma is the primary visual reference. It may be incomplete or may not match behavioral specs. Specs govern behavior and acceptance criteria; Figma governs visual style. Agents must use the existing design language to complete missing frames/states and record conflicts rather than silently altering business rules.

### Orders and payment

- A new `pending_payment` order has a payment deadline 15 minutes after server-side order creation.
- Each newly created Zarinpal redirect for a pending order adds 10 minutes to the currently stored payment deadline.
- A failed or abandoned Zarinpal attempt does not fail or cancel the order. The order remains `pending_payment`; the individual attempt is recorded separately.
- The wallet is always applied first, up to the order's payable total. Zarinpal collects only the remainder. If the wallet covers the full order, gateway payment is not required.
- Before redirecting to Zarinpal, the wallet contribution is held for that order. The hold does not debit the posted wallet balance; it reduces spendable funds for all concurrent tabs/orders.
- If a Zarinpal attempt fails, the wallet contribution remains held while the order is pending. Another order cannot reuse it. Retrying the pending order must reuse the existing hold and must not make a duplicate hold.
- Successful combined settlement must convert the held wallet amount into one wallet debit and mark the order paid exactly once. Callback handling and settlement must be idempotent.
- Refunds are initiated/processed through an admin-controlled workflow and may be sent to the user's wallet or a bank card provided for the refund. Full card details must never pass through or be stored by the app.
- A paid order may be cancelled before shipment. Refund execution remains admin-controlled.

## Corrections made in this spec revision

- Removed stale Prisma language in favor of Drizzle.
- Clarified Vue Query as the API-backed server-state layer.
- Removed order-level `payment_failed` as the result of a single gateway failure.
- Codified the 15-minute initial order deadline and +10 minutes per newly issued gateway redirect.
- Codified wallet-first combined payments and the active wallet hold after a failed gateway attempt.
- Clarified that all specified features are v1 scope.
- Added agent rules for incomplete or behaviorally conflicting Figma designs.
- Clarified the `.specs/` workflow and removed the assumption that OpenSpec tooling/configuration exists.

## Open decisions — resolve before implementing the affected behavior

### P0 — checkout, payment and delivery blockers

1. **Launch market and address rules.** Is v1 Iran-only, international from day one, or Iran-first with international later? Which address fields are required? For Iran, should province, city, full address, postal code, and recipient phone be validated? Is the postal code required and how is it validated?
2. **Delivery fulfillment.** Is delivery manual (admins update order status) or integrated with a shipping provider? Is a tracking number/provider field required in v1? Is the delivery charge a single fixed shop-wide fee or can it vary by address/region?
3. **Wallet hold release.** When a pending order expires or is cancelled, should its active wallet hold be released automatically? Recommended default: release the hold atomically with the terminal state transition, unless a verified/uncertain gateway result requires reconciliation.
4. **Late successful Zarinpal callback.** If Zarinpal verifies payment after the deadline or after cancellation, should the system settle the order or record the verified payment for admin reconciliation? Recommended default: do not fulfill an expired/cancelled order automatically; record the verified receipt and alert an admin.
5. **Order expiry state.** Should the state machine have a distinct terminal `expired` state, or use `cancelled` plus an expiration reason? Recommended default: a distinct `expired` state.
6. **Cancellation permissions and statuses.** The owner confirms a paid order may be cancelled before shipping. Can the shopper request/execute cancellation directly, or is admin approval required? Does “before shipping” include `processing`? If a cancellation is refunded, should the order remain `cancelled` with a separate refund status, or become `refunded`?
7. **Refund scope and card destination.** Are partial refunds allowed, or only full-order refunds? Does “provided bank card” mean the original payment card or a different card supplied by the user? Are card refunds initiated through a supported provider integration or manually outside the app? Which masked/reference fields are needed for audit? The app must not collect or store full card credentials.
8. **Bottle sizes.** The existing spec proposes a global list of 10, 20, 30, 50, and 100 ml, and requires every perfume to be offered in every enabled size. Confirm the set and whether adding a size plus all corresponding prices is one atomic admin operation.
9. **Gift-wrap pricing.** Is gift wrap free, a fixed admin-configured fee, or conditional (for example by order value)? The glossary currently conflicts with the previous wording that the payable amount does not change. Do not implement a fee until decided.
10. **Cart behavior.** Each cart line is a perfume + bottle size, but quantity behavior is underspecified. Can a line quantity be greater than one? What is the allowed maximum? Can users increase/decrease quantities and remove lines? If a guest logs in, should the guest cart merge with the account cart, replace it, or remain separate?

### P1 — merchandising and account policies

11. **Supply and manual unavailability.** Is supply truly unlimited for every perfume forever, or must an admin be able to mark a perfume unavailable? If a perfume is unavailable, should it disappear from catalog/search, remain visible with purchase disabled, or stay purchasable for users who already added it to a cart? The reviews spec currently allows reviewing an unavailable perfume.
12. **Popular, Best seller, and Suggested.** Confirm Popular’s time window, weighting between page views and search appearances, and bot filtering. Best seller counts bottles in paid non-refunded orders. Suggested counts favorites. Confirm tie-break rules (recommended default: newest perfume first, then stable ID).
13. **Discount-code policy.** What percentage range is allowed? Does the discount apply to perfume subtotal only, or also delivery and gift wrap? Is there a minimum order, start/end time, total redemption cap, and per-user limit? Are codes case-insensitive? What rounding rule applies? Does a code usage count at order creation, successful payment, or after a grace period? A user may redeem a given code on only one order unless changed explicitly.
14. **Wallet display and top-ups.** Should the profile show posted balance, active held amount, and spendable balance separately? Can users add money to the wallet in any amount, and are there min/max top-up limits or admin-adjustment flows?
15. **Disabled admin behavior.** A disabled admin cannot use the admin panel, but can that person still sign in and shop as a normal user? The admin spec explicitly says disabled normal users cannot authenticate; confirm if disabled-admin rules differ.
16. **Authentication abuse limits.** The current OTP spec sets a 2-minute validity, 10 failed attempts, and 30-second resend interval. Should there also be a per-phone and per-IP daily/hourly send limit, lockout after repeated OTP requests, or CAPTCHA? Recommended: server-side rate limits by phone and IP, configured via environment.

### P2 — consistency and implementation setup

17. **API deployment boundary.** Current implementation target is direct Nuxt Nitro `/api/v1/...` routes on the shop's origin; a separate upstream backend/proxy is not required for v1. If that assumption is wrong, the owner must approve an architecture decision before implementation introduces a separate service.
18. **Required package additions (implementation prerequisite, not a product decision).** Because `package.json` is the authoritative manifest and the accepted specs require `@tanstack/vue-query`, `nuxt-auth-utils`, and `@nuxt/image`, add these packages intentionally with compatible versions and update the lockfile before importing them. The implementation must not assume they already exist. `@fontsource/inter` and `@fontsource/vazirmatn` are already present; ADR-0012 now uses these packages by default rather than requiring `@nuxt/fonts`.
19. **Address snapshot.** Recommended default: persist a snapshot of address/recipient details on the order at checkout, so editing a saved address cannot silently change an existing order. Confirm whether to implement a snapshot or an immutable address version.
20. **Order deadline retries.** The confirmed rule is +10 minutes for every newly created Zarinpal redirect. Confirm whether retries are allowed only on the same pending order (recommended) and whether the deadline may be extended indefinitely with repeated attempts. Consider a retry-count/rate limit if unlimited retries are not desired.
21. **Dependency/data ownership.** `CONTEXT.md` says the cart stores bottles with quantities, while the cart spec does not fully define quantity semantics. Confirm the quantity rule before writing the cart schema/API.

## Agent rules

- Do not treat a recommendation above as a confirmed decision.
- If an unresolved policy blocks a feature, ask one concise, specific question and propose a default; do not bury the assumption in code.
- Continue work on independent, fully specified areas where possible.
- When a decision is confirmed, update this file and every affected spec in the same change.
- Keep requirements observable and testable. For important flows include success, validation failure, unauthorized access, retry/idempotency, and empty/loading/error outcomes where relevant.
