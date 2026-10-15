# Product decision log — perfume shop v1

This file is the source of truth for confirmed product decisions and unresolved questions. A recommendation is not approved until the product owner confirms it. Coding agents MUST NOT silently invent behavior for an unresolved business rule.

Last updated: 2026-10-15

## Confirmed decisions

### Product scope and market

- V1 serves Iran only. International selling and delivery are out of scope for v1.
- The application's money unit is integer Toman. Currency conversion is confined to the payment-provider boundary.
- Every feature currently specified under `.specs/` is in v1, including wallet, reviews, favorites, admin permissions, and catalog sorting.
- The shop intentionally does not track stock quantities, stock movements, inventory reservations, or bottle/ml balances. Supply is unlimited by design. Any admin-controlled `Unavailable` status is a purchase/catalog control, not a stock condition; its visibility and existing-cart behavior remain open below.
- Bottle sizes are global, not configured independently for each perfume. Every perfume must have a valid positive price for every globally enabled size. A new size cannot become purchasable until a valid price exists for every existing perfume; activation must be atomic from the shopper's perspective. The exact initial list of sizes remains unconfirmed.
- Gift wrapping is optional and paid. An authorized admin configures its fee. When selected, the configured fee is added to the order total and its exact amount is snapshotted on the order. Gift wrapping not selected means no gift-wrap fee.
- Order fulfillment is manual in v1. Authorized admins update fulfillment states. A shipping-provider integration is not required.

### Design system and Figma

- The admin panel uses shadcn-vue's default visual appearance and base primitives. The
  storefront uses a separate Figma-derived design system; importing storefront tokens must
  not globally restyle admin screens.
- The two visual surfaces have isolated token contracts. Keep default shadcn semantic
  variables for admin and use a distinct namespace for storefront/Figma tokens.
- The project uses Tailwind CSS v4 through `@tailwindcss/vite`; CSS-first theme configuration
  in `app/assets/css/tailwind.css` (the path referenced by `nuxt.config.ts`) is canonical.
  Use `@theme` / `@theme inline` to map Tailwind utilities to CSS variables instead of adding
  a competing legacy Tailwind token configuration.
- Figma MCP is configured and is the primary inspection source for actual variables, modes,
  typography, components, and frames. The initial Figma-to-code inventory must be populated
  from the live file before the design system can be declared complete.
- The storefront supports both light and dark mode with Figma-derived tokens. Admin retains
  the default shadcn light/dark token values. Theme scoping must cover portal/teleport UI.
- Reusable Figma-aligned components live in `components/design-system/`; domain storefront
  compositions live in `components/shop/`; admin-specific compositions live in
  `components/admin/`; shadcn-vue primitives remain in `components/ui/`.
- New branded components compose existing primitives and must not copy their interaction or
  accessibility logic. Use shared tokens/variants; avoid hardcoded hex colors and arbitrary
  one-off styles when a shared token or variant can express the design.
- A standalone component showcase and Storybook are explicitly out of v1 scope. Validate
  the design system on real product/admin pages and through relevant tests/visual review.
- Design implementation must be staged: inventory Figma, map tokens and both modes, build
  core wrappers, then deliver higher-level v1 components alongside relevant feature work.

### Stack and workflow

- Database: PostgreSQL with Drizzle ORM. Prisma is not part of v1.
- API-backed frontend server state: Vue Query (`@tanstack/vue-query`). `$fetch` may be the transport inside feature query/mutation composables; pages and components must not create a parallel direct-fetch path.
- The supplied `package.json` is intentional and is the dependency-manifest source of truth. If an explicitly required package is missing, the implementation must add it deliberately (and update the lockfile) or update the related decision/spec before importing it. Do not assume omitted dependencies are installed.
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
- The order's selected delivery address, line-item prices, delivery charge, gift-wrap choice/fee, discount result, and total must remain stable after order creation. Later profile or pricing changes must not mutate an existing order's commercial snapshot.

## Open decisions — resolve before implementing affected behavior

### P0 — checkout, payment, and delivery blockers

1. **Initial bottle-size list.** The proposed set is 10, 20, 30, 50, and 100 ml. Confirm the exact initial sizes, or provide the desired list. Do not treat the proposed list as approved until confirmed.
2. **Iranian address validation.** The address form currently requires province, city, postal code, and full address text. Confirm postal-code validation (recommended default: exactly 10 digits), whether the address also stores an optional label, and whether recipient phone belongs on the saved address, the order, or both. Order contact already requires the logged-in user's given name, family name, and phone, with a separate telephone field optional.
3. **Delivery-charge model.** Is the admin-configured delivery fee one shop-wide flat amount, region-dependent, or based on order value? Is free delivery ever offered? The chosen fee and its value at order creation must be snapshotted on the order.
4. **Manual shipping details.** Since fulfillment is manual, do admins need an optional carrier name and/or tracking/reference number, or are order-state updates sufficient for v1?
5. **Unavailable perfumes.** The glossary defines an admin-controlled `Unavailable` state that withdraws a perfume from purchase. Confirm whether an admin must be able to toggle it. If yes, should an unavailable perfume (a) disappear from catalog/search, (b) remain visible with purchasing disabled, or (c) behave differently? What should happen to existing cart lines—remove them, retain them but block checkout, or show a warning and prevent checkout?
6. **Wallet hold release.** When a pending order expires or is cancelled, should its active wallet hold be released automatically? Recommended default: release the hold atomically with the terminal state transition, except when a gateway result is uncertain and requires reconciliation.
7. **Late successful Zarinpal callback.** If Zarinpal confirms payment after the deadline or after cancellation, should the system settle the order or record the verified receipt for admin reconciliation? Recommended default: never fulfill an expired/cancelled order automatically; record the receipt and flag it for reconciliation.
8. **Order expiry state.** Should timeout use a distinct terminal `expired` state or `cancelled` with an expiration reason? Recommended default: distinct `expired` state.
9. **Cancellation permissions and statuses.** Can the shopper cancel a paid order directly before shipment, or must an admin approve it? Does “before shipping” include `processing`? After a successful refund, should the order remain `cancelled` with a separate refund status, or move to `refunded`? Post-shipment returns are not yet specified.
10. **Refund scope and card destination.** Are partial refunds allowed, or only full-order refunds? Does “provided bank card” mean the original payment card or a different card supplied by the user? Are card refunds initiated through an approved provider integration or manually outside the app? Record only masked/reference information needed for audit; never collect or store full card details or CVV.
11. **Discount-code policy.** Define permitted percentage range, eligible subtotal (perfume items only vs delivery/gift wrap too), minimum order, start/end time, global redemption cap, per-user cap, case sensitivity, rounding rule, and when redemption is consumed (order creation vs successful payment). Current rule says a logged-in user can successfully redeem a given code on only one order, but expiry/cancellation handling and discount stacking are unresolved.
12. **Cart quantity and merge.** The glossary says each perfume+size cart line has a quantity, but the maximum is undefined. Can a line quantity exceed one, what is the allowed maximum, and should adding the same perfume+size increment the existing line? When a guest signs in, should the browser cart merge with the user's cart, replace it, or remain separate? The cart is currently specified to persist in the browser for one week.

### P1 — merchandising, wallet, and account policies

13. **Popular ranking.** Define the time window, weighting of product-page views versus search appearances, bot filtering, and tie-break rules. Best seller counts bottles on paid, non-refunded orders; Suggested counts favorites. Define tie-breaks for Best seller and Suggested too.
14. **Wallet balance UI and top-ups.** Should users see posted, held, and spendable balances separately? Can a user top up any amount, and what are the minimum/maximum amounts? Which admin wallet-adjustment operations, if any, are required?
15. **Disabled admin account.** A disabled admin cannot access the admin panel. Can that account still sign in and shop as a normal user, or should disabling the account block all authentication?
16. **OTP abuse limits.** Existing OTP behavior defines a 2-minute validity, 10 failed attempts, and a 30-second resend interval. Confirm additional per-phone and per-IP hourly/daily send limits, lockouts, and whether CAPTCHA is needed. Recommended default: server-side rate limits by phone and IP, configured through environment variables.
17. **Repeated Zarinpal redirects.** The deadline adds 10 minutes per newly created redirect. Confirm whether retries are allowed only on the same pending order (recommended) and whether repeated attempts can extend the deadline without a maximum. Consider a retry/rate limit if indefinite extension is undesirable.

### P2 — implementation setup and architecture

18. **API deployment boundary.** The current target is direct Nuxt Nitro `/api/v1/...` routes on the shop's origin; a separate upstream backend/proxy is not required for v1. An agent must get approval before introducing a separate service.
19. **Required package additions.** `package.json` is authoritative. The accepted specs require `@tanstack/vue-query`, `nuxt-auth-utils`, and `@nuxt/image`; add these packages intentionally with compatible versions and update the lockfile before importing them, or revise the relevant decision/spec with approval. `@fontsource/inter` and `@fontsource/vazirmatn` are already present; ADR-0012 uses these packages by default rather than requiring `@nuxt/fonts`.
20. **Data model and order snapshots.** Before database-backed implementation, specify entities, columns, relations, indexes, uniqueness, nullability, ownership, money units, and transaction invariants. Order-time snapshots are required for the delivery address, prices, fee choices, discount result, and payable total.

## Agent rules

- Do not treat a recommendation above as a confirmed decision.
- If an unresolved policy blocks a feature, ask one concise, specific question and propose a default; do not bury the assumption in code.
- Continue work on independent, fully specified areas where possible.
- When a decision is confirmed, update this file and every affected spec in the same change.
- Keep requirements observable and testable. For important flows include success, validation failure, unauthorized access, retry/idempotency, and empty/loading/error outcomes where relevant.
