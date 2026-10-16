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
- There is one browser-local cart, persisted for seven days after the latest save and independent of authentication. Signing in, signing out, or changing accounts MUST NOT change, namespace, merge, or replace the cart. There is no account-owned or server-side cart and no cross-device synchronization. The same browser profile therefore shows the same cart to whoever uses it; only the authenticated account that completes checkout owns the resulting order. Each unique perfume-size line has quantity 1. A repeated-add attempt cannot create a duplicate; exact user-facing feedback remains open.

### Catalog and merchandising

- Storefront catalog supports brand, gender, cold/warm temperature, occasion, scent note, inclusive price range, and category filters where relevant. Filter groups combine with AND; multiple values within a group combine with OR. Search/filter/sort state is represented in URL query parameters. Women includes `women` and `both`; Men includes `men` and `both`; a standalone `both`/Unisex filter returns only `both`. Without a selected size, price range is based on the minimum price across enabled sizes; when a size is selected, it uses that size price.
- Search covers Persian/English perfume names, localized brand names, scent-note labels, occasion labels, and category names. Full-description search is out of v1 scope. Normalize Persian/Arabic Yeh and Kaf variants, whitespace, diacritics, and English case consistently. V1 requires normalized partial matching; typo-tolerant fuzzy matching is out of scope.
- The public storefront uses infinite scrolling in batches of up to 24 perfumes per request, with cursor pagination and stable deterministic ordering. Admin tables use explicit Previous/Next pagination controls.
- Popular uses a rolling 30-day score: 1.0 point per unique perfume-detail view and 0.2 point per unique search-result appearance, excluding identified bots/crawlers and applying the deduplication rules in `.specs/catalog-browsing/spec.md`. Best seller is all-time qualifying bottle-line quantity in successfully paid orders that have not been fully refunded. Suggested is the count of current active favorites from logged-in users. Each ranking has deterministic tie-break rules defined in the catalog spec.
- Any logged-in user may submit a review without having purchased the perfume. A `Buyer` badge appears when trusted records show at least one successfully paid order containing the perfume that has not been fully refunded; paid but unshipped and paid-then-cancelled-but-not-yet-refunded orders qualify. V1 permits full refunds only. Admin review moderation is required before a review is public.
- Favorites are available to logged-in users only. Clicking the favorite control as a guest opens the sign-in dialog, and no favorite is persisted before authentication. Published unavailable perfumes may still be favorited. Favorites are account-owned; each user/perfume pair counts at most once in Suggested.
- Product publication requires Persian and English product names/descriptions, Persian and English scent-note labels and occasion labels, required product attributes, at least one product image with localized alt text, and a positive integer-Toman price for every enabled bottle size. Drafts may be incomplete; archived products leave normal public discovery while historical order snapshots remain intact.
- Brands are reusable entities with an English official name, optional Persian display alias, and optional image. Scent notes are reusable bilingual entities and may have an image. Occasions are reusable bilingual labels. Referenced brands, notes, and occasions are archived rather than hard-deleted. Product images are limited to 10 per perfume; accepted formats are JPEG, PNG, and WebP, at most 10 MiB each, with localized alt text, ordering, and one primary image. Brand and scent-note images use the same type/size limits and localized alt text when present.
- Delivery fee and free-delivery threshold are admin-configurable runtime settings and MUST both be set before new orders can be accepted. The qualifying amount is merchandise subtotal after discounts, excluding gift wrap and delivery. The application MUST never invent fee/threshold values. Gift-wrap fee is admin-configured; if it is missing/invalid, the storefront hides or disables the option and checkout without gift wrap remains available. Server-side validation rejects tampered gift-wrap selection.

### Wallet and discount policy

- Wallet UI separates posted balance, held funds, and available-to-spend balance; available-to-spend equals posted balance minus active holds. The wallet is ledger-backed, and transaction history includes top-ups, order debits, wallet refunds, and admin adjustments. Holds are not posted ledger movements.
- Wallet top-ups have no shop-configured minimum or maximum amount in v1. Each amount must be a positive integer Toman and satisfy the selected gateway's constraints. Only verified and matched provider success may create one top-up credit.
- An admin with a dedicated wallet-adjustment permission may create a positive/negative immutable ledger adjustment only with a mandatory reason. The actor, timestamp, amount, and audit record are required. An adjustment may not consume active holds, make available-to-spend negative, or overwrite the ledger/balance directly.
- Discount codes are percentage-only, integer 1–99, normalized by trimming and case-insensitive matching. One code per order; no stacking with another code or automatic promotions in v1. An optional minimum is based on pre-discount merchandise subtotal; optional global redemption cap is supported. Start/end validity uses one configured shop timezone, which must be established before implementation. Discount uses merchandise subtotal only, excludes delivery/gift wrap, rounds down to an integer Toman, and code validity requires the configured active window.
- A pending order with a code reserves global capacity and the user's one-use eligibility atomically. A successful paid order consumes that redemption permanently, including after a later refund. Reservations release only after definite non-payment/terminal expiry/cancellation; unknown/late payments keep the reservation until reconciliation. A user may successfully redeem a given code on at most one paid order.

### Payment-provider architecture

- All provider calls pass through the application-owned `PaymentProvider` contract accepted in ADR-0021. Zarinpal is the only v1 gateway. The provider adapter normalizes results to `succeeded`, `failed`, `cancelled`, `pending`, `unknown`, or `unsupported`; only a server-verified, reference/amount-matched `succeeded` outcome can settle payment. Provider-specific formats/statuses and unit conversion stay inside the adapter.
- Zarinpal uses request → hosted redirect → configured callback → one server-side verification request. No automatic polling or automatic provider-call verification retry loops are allowed in v1. Unknown/late results go to manual reconciliation and MUST NOT fulfill an expired/cancelled order automatically. The earlier policy allowing up to three user-created redirects, each adding ten minutes, conflicts potentially with the latest “no retries here” wording and remains explicitly unresolved until clarified.
- Order-payment settlement, wallet holds, wallet ledger entries, and discount reservations MUST be idempotent and transactionally coordinated.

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

- A new `pending_payment` order has an initial payment deadline 15 minutes after server-side order creation. The previously approved extension for subsequent user-created redirects (add 10 minutes each) is not currently implementation-ready because the latest “no retries here” instruction may supersede it; resolve P0 item 1 before generating affected tickets.
- A prior draft allowed a maximum of three user-created Zarinpal redirects per order and added 10 minutes per new redirect. The latest instruction “there is no retries here” may remove additional user-initiated redirects altogether. Until the owner confirms its meaning, only the initial 15-minute deadline is binding. No automatic polling or automatic provider-call/verification retry loop is allowed in v1.
- The wallet is always applied first, up to the order's payable total. The active provider collects only the remainder; Zarinpal is the sole v1 adapter. If the wallet covers the full order, gateway payment is not required.
- Before redirecting to Zarinpal, the wallet contribution is held for that order. The hold does not debit the posted wallet balance; it reduces spendable funds for all concurrent tabs/orders.
- If a Zarinpal attempt definitively fails, the wallet contribution remains held while the order is pending. Another order cannot reuse it. Any permitted new user-created redirect for the same order reuses the existing hold; it must not make a duplicate hold. Automatic provider-call retries are not allowed.
- Successful combined settlement must convert the held wallet amount into one wallet debit and mark the order paid exactly once. Callback handling and settlement must be idempotent.
- An order that reaches its payment deadline without a verified payment enters a distinct terminal `expired` state. Its active wallet hold is released atomically with expiry/cancellation when no gateway result is uncertain. If the gateway result is uncertain, the hold remains until reconciliation safely establishes whether funds must be captured or released.
- A verified gateway success received after the payment deadline or after cancellation MUST be recorded as a verified receipt and flagged for admin reconciliation. It MUST NOT automatically fulfill the expired/cancelled order. Reconciliation must determine the appropriate settlement/refund outcome.
- A shopper may request cancellation of a paid or processing order before it reaches `shipped`. An admin approves or rejects that request and controls any refund execution. A cancellation request is not itself a completed cancellation. Pending-payment and other admin-initiated cancellation details must follow the central state-machine contract; agents MUST NOT invent extra transitions.
- V1 has no self-service post-shipment return flow. Customers contact the shop; admins handle exceptions manually through approved operational/refund procedures.
- V1 supports full refunds only. Admins either credit the wallet once or perform a manual bank-card/IBAN transfer outside the app; the user may provide the destination for that transfer. No separate refund state machine or provider refund API is required. After the refund is completed and recorded, the order transitions to `refunded`. The destination is sensitive financial data; the retention policy is open, but access must be restricted to refund-authorized admins and full destination values must never be logged.
- The order's selected delivery address, recipient contact snapshot, line-item prices, delivery charge, gift-wrap choice/fee, discount result, and total must remain stable after order creation. Later profile or pricing changes must not mutate an existing order's commercial snapshot.

## Open decisions — resolve before implementing affected behavior

Only genuine unknowns and technical readiness prerequisites belong here. Confirmed product decisions above MUST NOT be re-opened unless the owner explicitly changes them.

### P0 — questions blocking the affected payment/catalog work

1. **Payment attempt/retry semantics.** Earlier decision: maximum three user-created Zarinpal redirects per order, each adding 10 minutes to the deadline. Latest payment-interface description says “there is no retries here” while describing request → redirect → callback → server verification. Confirm whether that means no automatic provider-call/verification retry (already the v1 default) while retaining the three-redirect user flow, or whether all further user-initiated redirects after the first are forbidden. Do not generate payment attempt tickets until clarified.
2. **Unknown payment reconciliation action.** Automatic polling/retries are not allowed. When one callback verification is `unknown`, decide whether an authorized admin may trigger one explicit provider verification from the dashboard, or whether the admin must inspect the gateway's merchant portal and record the outcome manually. Do not release wallet holds or discount reservations while the result is unresolved.
3. **Sensitive refund destination retention.** The user provides a card or IBAN/Sheba for a manual external transfer. Confirm whether the full destination should be retained only while a refund is pending and then deleted/masked, or retained encrypted for a defined period. In all cases, restrict access to refund-authorized admins, never log the full value, and never collect CVV/authentication data.

### P1 — remaining product, security, and UX decisions

4. **Repeated cart add feedback.** The cart must stay unchanged when the same perfume-size combination is added again. Choose whether to show a localized “Already in cart” toast/message, simply indicate the existing cart line, or use another response.
5. **OTP abuse limits.** Current authentication spec defines OTP validity and basic failed-attempt/resend rules. Decide exact per-phone/per-IP hourly and daily send caps, lockout durations, and whether CAPTCHA is required. Server-side limits by both phone and IP are required before public launch.
6. **Disabled admin account behavior.** Decide whether disabling an admin blocks all sign-in or permits storefront-only access. A disabled admin MUST lose admin access immediately and have elevated sessions revoked; it must not keep access through an existing session.
7. **Refund destination data policy.** Decide the acceptable card/IBAN formats, when the user supplies it in the cancellation/refund flow, and retention/deletion timing (related to P0 item 3).
8. **Shop timezone.** Choose the canonical IANA timezone used for discount start/end times, order expiration displays, and admin-facing timestamps. The server MUST not use an unspecified host-local timezone.
9. **Shared-browser cart notice.** The accepted cart rule is one browser-local cart independent of account. Decide whether the UI needs a small privacy notice on shared/device contexts; this does not change cart persistence semantics.

### P2 — technical readiness prerequisites (not additional business-policy questions)

10. **Toolchain and dependency baseline.** Inspect the actual repository, package manager, lockfile, Nuxt module integration, and test/lint/typecheck/build scripts. Add approved missing packages deliberately and verify a fresh checkout. Do not assume absent packages are installed or claim checks passed without running them.
11. **Complete data model and state-machine contracts.** Document entities, relationships, ownership, indexes, uniqueness constraints, order-time snapshots, wallet ledger/holds, discount reservations, payment attempts, idempotency keys, and all allowed order/payment transitions before database-backed tickets are generated.
12. **ADR approval pass.** Review proposed ADRs and mark Accepted, Superseded, or Deferred. The constitution/specs must not depend on tooling whose decision remains unreviewed.
13. **RustFS/S3 storage contract.** Specify endpoint/path-style config, buckets/environment separation, signed upload flow, server-side type/size verification, object keys, read access, URL policy, orphan cleanup, deletion rules, image processing, and local/deployment setup.
14. **Catalog event implementation contract.** Define persistence, deduplication keys, retention, indexing, and bot/crawler filtering for Popular events; preserve the confirmed score formula and tie-breaks.
15. **Figma inventory and visual proof.** Use configured Figma MCP to populate actual variables/components/modes/frames and map gaps. Validate both isolated visual surfaces, both modes, and portaled overlays on real pages. A showcase/Storybook remains out of v1.
16. **Release quality thresholds.** Define measurable SEO/performance budgets and the required automated/manual accessibility, RTL/LTR, responsive, error-monitoring, backup/restore, and deployment checks.

## Agent rules

- Do not treat a recommendation above as a confirmed decision.
- If an unresolved policy blocks a feature, ask one concise, specific question and propose a default; do not bury the assumption in code.
- Continue work on independent, fully specified areas where possible.
- When a decision is confirmed, update this file and every affected spec in the same change.
- Keep requirements observable and testable. For important flows include success, validation failure, unauthorized access, retry/idempotency, and empty/loading/error outcomes where relevant.
