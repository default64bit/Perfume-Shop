# Product decision log — perfume shop v1

This file is the source of truth for confirmed product decisions and unresolved questions. A recommendation is not approved until the product owner confirms it. Coding agents MUST NOT silently invent behavior for an unresolved business rule.

Last updated: 2026-10-16

## Confirmed decisions

### Product scope, market, and money

- V1 serves Iran only. International selling and delivery are out of scope for v1.
- The application's money unit is integer Toman. Currency conversion is confined to the payment-provider boundary.
- Every feature currently specified under `.specs/` is in v1, including wallet, reviews, favorites, admin permissions, catalog sorting, and a full v1 design system.
- The shop intentionally does not track stock quantities, stock movements, inventory reservations, or bottle/ml balances. Supply is unlimited by design. An admin-controlled `Unavailable` state is a catalog/purchasing control, never a stock condition.
- Bottle sizes are a global list. The initial enabled sizes are **10, 20, 30, 50, and 100 ml**. Every perfume MUST have a valid positive integer-Toman price for every globally enabled size. A new size cannot become purchasable until every existing perfume has a valid price for it; activation must be atomic from the shopper's perspective.
- A perfume marked unavailable remains visible in catalog, search, and its product page. Its unavailable state MUST be shown and purchasing disabled. Existing cart lines remain visible with an unavailable warning. Checkout MUST be blocked until unavailable lines are removed from the cart.
- Perfumes have lifecycle status `draft`, `published`, or `archived`, separate from `available`/`unavailable` purchase availability. Drafts may be incomplete and admin-only; published perfumes require Persian/English names and descriptions, localized notes/occasion labels, required attributes, at least one image with Persian/English alt text, and a positive integer-Toman price for every enabled bottle size. Archived perfumes leave normal public discovery but retain order history.
- Slugs are generated from the English name initially, may be edited by an authorized admin, do not change automatically when the name changes, and retain permanent redirects when a published slug changes.
- Perfumes support up to 10 images, each JPEG/PNG/WebP and at most 10 MiB; admins can reorder them and select a primary image. Brand image and scent-note image are optional, use JPEG/PNG/WebP up to 10 MiB, and require localized alt text when provided. Brands have an English official name and optional Persian alias. Scent notes and occasion labels have Persian and English values. Referenced brands/notes/occasions are archived rather than hard-deleted.
- Gift wrapping is optional and paid. An authorized admin configures its fee. When selected, the configured fee is added to the order total and its exact amount is snapshotted on the order. When not selected, no gift-wrap fee is charged.
- Delivery pricing is threshold-based. An authorized admin MUST configure both a delivery fee and a free-delivery threshold before the shop may accept orders; the application MUST NOT invent defaults. Values are runtime admin configuration and need not be hardcoded into the specs. Delivery is free when merchandise subtotal after discounts is greater than or equal to the configured threshold. Gift wrapping and delivery itself are excluded from the qualifying subtotal. The configuration must be validated and order creation blocked until both values are set.
- Order fulfillment is manual in v1. No shipping-provider integration is required. Admins may optionally enter a carrier name and tracking/reference number when managing shipment; tracking fields are not required to mark an order shipped.
- Iranian delivery addresses require province, city, a postal code of exactly 10 digits, full address text, and a valid recipient phone. A saved address may have a user-facing label such as “Home” or “Office”. Recipient phone is required on the saved address and is copied into the order snapshot; checkout may override the recipient phone for one order without modifying the saved address. The logged-in user's order-contact phone remains separate.

### Cart

- Cart persistence in the browser lasts one week after the most recent save; an expired browser cart becomes empty.
- Each cart line represents one unique perfume plus one globally enabled bottle size. The maximum quantity for that perfume-size line is **1**. Adding a different size of the same perfume creates a separate line.
- On sign-in, the guest cart MUST merge with the user's existing cart. Matching perfume-size combinations remain a single line; no combination may exceed quantity 1. Cart data remains browser-only for seven days after the last save, including a browser-local cart namespace for the currently signed-in account. V1 has no server-side cart persistence or cross-device synchronization. Cart data MUST NOT leak between accounts on a shared browser. The exact feedback for adding an already-present perfume-size combination remains an open UX decision; duplicates and quantity increases are always forbidden.

### Catalog and merchandising

- Storefront catalog supports brand, gender, cold/warm temperature, occasion, scent note, inclusive price range, and category filters where relevant. Filter groups combine with AND; multiple values within a group combine with OR. Search/filter/sort state is represented in URL query parameters. The semantics of gender filter value `both` and the price-range basis for multi-size perfumes remain explicitly unresolved below.
- Search covers Persian/English perfume names and descriptions, localized brand names, scent-note labels, occasion labels, and category names. Normalize Persian/Arabic Yeh and Kaf variants, whitespace, diacritics, and English case consistently. V1 requires normalized partial matching; typo-tolerant fuzzy matching is out of scope.
- The public storefront uses infinite scrolling in batches of up to 24 perfumes per request, with cursor pagination and stable deterministic ordering. Admin tables use explicit Previous/Next pagination controls.
- Popular uses a rolling 30-day score: 1.0 point per unique perfume-detail view and 0.2 point per unique search-result appearance, excluding identified bots/crawlers and applying the deduplication rules in `.specs/catalog-browsing/spec.md`. Best seller is all-time qualifying bottle-line quantity in successfully paid orders that have not been fully refunded. Suggested is the count of current active favorites from logged-in users. Each ranking has deterministic tie-break rules defined in the catalog spec.
- Any logged-in user may submit a review without having purchased the perfume. A `Buyer` badge is based on trusted order/payment records: the reviewer has at least one successfully paid order containing the perfume that has not been fully refunded. Edge cases involving cancellations or refund states remain listed below. Admin review moderation is required before a review is public.
- Favorites are available to logged-in users only. Clicking the favorite control as a guest opens the sign-in dialog, and no favorite is persisted before authentication. Published unavailable perfumes may still be favorited. Favorites are account-owned; each user/perfume pair counts at most once in Suggested.
- Product publication requires Persian and English product names/descriptions, Persian and English scent-note labels and occasion labels, required product attributes, at least one product image with localized alt text, and a positive integer-Toman price for every enabled bottle size. Drafts may be incomplete; archived products leave normal public discovery while historical order snapshots remain intact.
- Brands are reusable entities with an English official name, optional Persian display alias, and optional image. Scent notes are reusable bilingual entities and may have an image. Occasions are reusable bilingual labels. Referenced brands, notes, and occasions are archived rather than hard-deleted. Product images are limited to 10 per perfume; accepted formats are JPEG, PNG, and WebP, at most 10 MiB each, with localized alt text, ordering, and one primary image. Brand and scent-note images use the same type/size limits and localized alt text when present.
- Delivery fee and free-delivery threshold are admin-configurable runtime settings and MUST both be set before new orders can be accepted. The qualifying amount is merchandise subtotal after discounts, excluding gift wrap and delivery. The application must never invent fee/threshold values. Gift-wrap fee is also admin-configured; the server rejects the gift-wrap selection if its fee is absent/invalid, while the shopper-facing fallback is an open decision below.

### Design system and Figma

- The admin panel uses shadcn-vue's default visual appearance and base primitives. The storefront uses a separate Figma-derived design system; importing storefront tokens must not globally restyle admin screens.
- The two visual surfaces have isolated token contracts. Keep default shadcn semantic variables for admin and use a distinct namespace for storefront/Figma tokens.
- The project uses Tailwind CSS v4 through `@tailwindcss/vite`; CSS-first theme configuration in `app/assets/css/tailwind.css` (the path referenced by `nuxt.config.ts`) is canonical. Use `@theme` / `@theme inline` to map Tailwind utilities to CSS variables instead of adding a competing legacy Tailwind token configuration.
- Figma MCP is configured and is the primary inspection source for actual variables, modes, typography, components, and frames. The initial Figma-to-code inventory must be populated from the live file before the design system can be declared complete.
- The storefront supports both light and dark mode with Figma-derived tokens. Admin retains the default shadcn light/dark token values. Theme scoping must cover portal/teleport UI.
- Reusable Figma-aligned components live in `components/design-system/`; domain storefront compositions live in `components/shop/`; admin-specific compositions live in `components/admin/`; shadcn-vue primitives remain in `components/ui/`.
- New branded components compose existing primitives and must not copy their interaction or accessibility logic. Use shared tokens/variants; avoid hardcoded hex colors and arbitrary one-off styles when a shared token or variant can express the design.
- A standalone component showcase and Storybook are explicitly out of v1 scope. Validate the design system on real product/admin pages and through relevant tests/visual review.
- Design implementation must be staged: inventory Figma, map tokens and both modes, build core wrappers, then deliver higher-level v1 components alongside relevant feature work.

### Stack and workflow

- Database: PostgreSQL with Drizzle ORM. Prisma is not part of v1.
- API-backed frontend server state: Vue Query (`@tanstack/vue-query`). `$fetch` may be the transport inside feature query/mutation composables; pages and components must not create a parallel direct-fetch path.
- The supplied `package.json` is the dependency-manifest source of truth. If an explicitly required package is missing, the implementation must add it deliberately (and update the lockfile) or update the related decision/spec before importing it. Do not assume omitted dependencies are installed.
- Use the repository's `.specs/` files as the source of truth. Do not assume the OpenSpec CLI or standard OpenSpec paths exist unless added explicitly.
- The current API target is Nuxt Nitro `/api/v1/...` routes on the shop's origin. A separate backend service/proxy is not required for v1 and needs explicit approval before introduction.
- Figma is the primary visual reference. It may be incomplete or may not match behavioral specs. Specs govern behavior and acceptance criteria; Figma governs visual style. Agents must use the existing design language to complete missing frames/states and record conflicts rather than silently altering business rules.

### Orders and payment

- A new `pending_payment` order has a payment deadline 15 minutes after server-side order creation.
- Each newly created Zarinpal redirect for a pending order adds 10 minutes to the currently stored payment deadline.
- A maximum of **three Zarinpal redirects per order** is allowed in total (initial redirect plus up to two retries). Once three redirects have been created, no further redirect may be started for that order. Failed/abandoned attempts are recorded separately and do not fail or cancel the order; it remains `pending_payment` until successfully paid, cancelled through an allowed flow, or expired.
- The wallet is always applied first, up to the order's payable total. Zarinpal collects only the remainder. If the wallet covers the full order, gateway payment is not required.
- Before redirecting to Zarinpal, the wallet contribution is held for that order. The hold does not debit the posted wallet balance; it reduces spendable funds for all concurrent tabs/orders.
- If a Zarinpal attempt fails, the wallet contribution remains held while the order is pending. Another order cannot reuse it. Retrying the pending order must reuse the existing hold and must not make a duplicate hold.
- Successful combined settlement must convert the held wallet amount into one wallet debit and mark the order paid exactly once. Callback handling and settlement must be idempotent.
- An order that reaches its payment deadline without a verified payment enters a distinct terminal `expired` state. Its active wallet hold is released atomically with expiry/cancellation when no gateway result is uncertain. If the gateway result is uncertain, the hold remains until reconciliation safely establishes whether funds must be captured or released.
- A verified gateway success received after the payment deadline or after cancellation MUST be recorded as a verified receipt and flagged for admin reconciliation. It MUST NOT automatically fulfill the expired/cancelled order. Reconciliation must determine the appropriate settlement/refund outcome.
- A shopper may request cancellation of a paid or processing order before it reaches `shipped`. An admin approves or rejects that request and controls any refund execution. A cancellation request is not itself a completed cancellation. Pending-payment and other admin-initiated cancellation details must follow the central state-machine contract; agents MUST NOT invent extra transitions.
- V1 has no self-service post-shipment return flow. Customers contact the shop; admins handle exceptions manually through approved operational/refund procedures.
- Refunds are initiated/processed through an admin-controlled workflow and may be sent to the user's wallet or a bank card provided for the refund. Full card details must never pass through or be stored by the app. Partial-refund policy, bank-card destination/provider process, and the relationship between order state and refund state remain open.
- The order's selected delivery address, recipient contact snapshot, line-item prices, delivery charge, gift-wrap choice/fee, discount result, and total must remain stable after order creation. Later profile or pricing changes must not mutate an existing order's commercial snapshot.

## Open decisions — resolve before implementing affected behavior

### P0 — financial and checkout blockers

1. **Discount-code policy.** Define allowed percentage range; minimum qualifying order value; start/end validity; global redemption cap; case sensitivity; rounding; discount base; whether delivery or gift wrapping can be discounted; stacking with other promotions; and when a redemption is consumed. Decide what happens to a code reservation/use when its order is pending, expired, cancelled, refunded, or payment outcome is uncertain. The intended per-user rule is that a user can successfully redeem the same code on at most one order. Do not implement discount administration/settlement until these rules are confirmed.
2. **Refund scope and execution.** Decide full-only vs partial refunds; whether a card refund targets the original payment card or a separately provided card; whether card refunds are executed through an approved provider integration or manually outside the app; which masked/reference details are recorded; and whether an order remains `cancelled` while its separate refund record changes state or transitions to an order state such as `refunded`. Never collect/store full card numbers or CVV.
3. **Wallet operation policy.** Decide wallet balance presentation (ledger/posting balance, held amount, spendable amount), minimum/maximum top-up values and increments, and whether admins can make wallet adjustments. If adjustments are allowed, decide permitted reasons, permissions, approval rules, audit fields, and whether an adjustment can ever create a negative spendable balance.
4. **In-flight gateway attempt on cancellation/expiry.** Define how the system establishes that a Zarinpal attempt is no longer uncertain and which provider status/evidence permits releasing a wallet hold. A browser redirect return or elapsed timeout alone is not proof that payment failed. A verified late success must be recorded and reconciled; do not release a hold while payment outcome remains uncertain.

### P1 — remaining UX, product, and security choices

5. **Repeat-add cart feedback.** The cart must not contain duplicate perfume-size lines and quantity is fixed at one. Choose user-visible feedback for adding a combination already in the cart. Recommended default: a localized “Already in cart” toast/message, leaving the cart unchanged.
6. **Gender filter semantics.** Confirm the filter mapping for `both`. Recommended default: Women includes `women` and `both`; Men includes `men` and `both`; a standalone `both`/Unisex filter returns only `both`.
7. **Price-range filter basis.** Confirm how a product with multiple bottle-size prices matches an inclusive min/max filter. Recommended default: with no size selected, use the minimum price across globally enabled sizes; when a size is selected, use that size's price.
8. **OTP abuse limits.** Existing OTP behavior defines a 2-minute validity, 10 failed attempts, and a 30-second resend interval. Confirm per-phone and per-IP hourly/daily send limits, lockouts, and whether CAPTCHA is required. At minimum, use server-side rate limiting by both phone and IP; agree exact thresholds before public launch.
9. **Disabled admin account.** Decide whether disabling an admin account blocks all authentication or allows the person to continue as a normal shopper. A disabled admin MUST NOT retain admin access in either case.
10. **Buyer-badge edge cases.** The confirmed baseline is a verified successful paid order containing the perfume that has not been fully refunded. Confirm whether cancelled-after-payment but not-yet-refunded, partially refunded (if partial refunds are allowed), or paid-but-not-shipped orders qualify. Recommended default: the badge remains while at least one qualifying paid order has not been fully refunded.
11. **Gift-wrap setting is not configured.** The server must never invent a gift-wrap fee and must reject a gift-wrap selection if no valid fee exists. Confirm shopper-facing behavior when delivery settings are valid but the gift-wrap fee is missing. Recommended default: hide/disable gift wrap and allow checkout without gift wrap.
12. **Cart namespace on sign-out.** Cart is browser-only with guest and user-specific local namespaces. Confirm sign-out behavior. Recommended default: switch to the guest cart on sign-out, retain the signed-in account's cart only in that account's local namespace for its seven-day TTL, and never display one account's cart to another account.

### P2 — technical readiness prerequisites (not product-policy questions)

13. **Dependency and toolchain baseline.** Inspect the actual repository, package manager, lockfile, Nuxt module setup, and test/lint/typecheck/build scripts. Add approved packages deliberately and verify the fresh-checkout workflow. Missing packages must not be treated as installed.
14. **Data model and financial invariants.** Before database-backed implementation, document entities, columns, relations, indexes, uniqueness, nullability, ownership, money units, order-time snapshots, state transitions, and transaction/idempotency invariants.
15. **ADR approval pass.** Review Proposed ADRs and mark each Accepted, Superseded, or Deferred. Accepted specs and the constitution must not mandate tooling whose ADR is still unresolved.
16. **RustFS/S3 storage contract.** Specify endpoint and path-style behavior, bucket/environment configuration, upload authorization, server-side type/size verification, object key generation, public/private read policy, URL strategy, orphan cleanup, deletion behavior, image processing, and local/deployment setup. RustFS is the selected S3-compatible object store; these operational details remain to be specified in the technical round.
17. **Catalog technical contracts.** Resolve the two filter semantics above and specify Popular-event storage, indexing, deduplication keys, retention, and bot/crawler exclusion as part of the data-model/technical readiness documents.

## Agent rules

- Do not treat a recommendation above as a confirmed decision.
- If an unresolved policy blocks a feature, ask one concise, specific question and propose a default; do not bury the assumption in code.
- Continue work on independent, fully specified areas where possible.
- When a decision is confirmed, update this file and every affected spec in the same change.
- Keep requirements observable and testable. For important flows include success, validation failure, unauthorized access, retry/idempotency, and empty/loading/error outcomes where relevant.
