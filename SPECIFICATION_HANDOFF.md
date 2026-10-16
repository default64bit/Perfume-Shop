# Specification handoff — perfume shop v1

This repository is in specification-readiness work. Core product decisions have been confirmed across commerce and catalog discovery, but financial policy choices and technical prerequisites remain open. Do not interpret the existence of a feature spec as proof that every edge case is ready for implementation.

## Start here

1. Read `AGENTS.md` for instructions applying to every coding agent.
2. Read `.specs/constitution.md` for non-negotiable architecture/security rules.
3. Read `.specs/decision-log.md` for confirmed product choices and open decisions.
4. Read `CONTEXT.md` for domain vocabulary.
5. Read the relevant feature spec(s) under `.specs/` and the relevant ADRs.
6. Inspect Figma for styling and existing patterns, but use written specs for behavior.

## Confirmed project decisions

- All currently specified features are in v1 scope.
- PostgreSQL + Drizzle ORM; no Prisma.
- Vue Query is the API-backed frontend server-state layer.
- A new pending-payment order starts with a 15-minute deadline; each newly issued Zarinpal redirect adds 10 minutes, with a maximum of three redirects per order.
- A failed Zarinpal attempt leaves the order pending payment and keeps its wallet contribution held; hold release on expiry/cancellation follows the confirmed uncertainty-aware rule.
- Wallet funds are applied first; Zarinpal is used for any remainder.
- Concurrent orders may not spend wallet funds held for another pending order.
- Successful payment and wallet settlement must be idempotent.
- Refunds are controlled by an admin and may go to the wallet or a provided bank card; the bank-card operation, partial-refund rules, and refund/order-state relationship still need definition.
- A shopper may request cancellation of a paid/processing order before shipping; an admin approves/rejects, and refund execution is separate. There is no self-service post-shipment return flow in v1.
- V1 launches in Iran only; money is calculated in integer Toman.
- Supply is unlimited and stock is never tracked; initial globally enabled sizes are 10, 20, 30, 50, and 100 ml, each with a price for every perfume.
- An unavailable perfume remains visible but cannot be purchased; existing cart lines remain with a warning and block checkout until removed.
- Every cart line has quantity one; the guest cart merges with the account-specific browser-local cart on sign-in. Cart data remains in the browser for seven days and is not synchronized server-side or cross-device. Repeated-add feedback and sign-out namespace behavior remain open UX decisions.
- Gift wrapping is optional, paid, configured by an admin, added to the order total when selected, and snapshotted at order creation.
- Fulfillment is manual in v1; tracking fields are optional. An admin must configure the integer-Toman base fee and free-delivery threshold before order creation is enabled; free delivery uses merchandise subtotal after discounts, excluding gift wrap and delivery. The amounts are runtime configuration, not spec constants.
- Figma may be incomplete or conflict with specs. Preserve Figma's style, implement specified behavior, complete missing UI using nearby patterns, and log conflicts.

## Important open decisions

See `.specs/decision-log.md` for remaining decisions: discount-code/redemption policy; refund scope, card-refund operation and refund/order-state relationship; wallet top-up/display/admin-adjustment policy; in-flight payment uncertainty; repeated-add feedback and sign-out cart namespace behavior; gender and price-range filter semantics; OTP rate limits; disabled-admin sign-in behavior; buyer-badge edge cases; gift-wrap-unconfigured shopper behavior; and technical readiness work (toolchain, data model, ADR status, RustFS/S3 storage contract, Popular event schema). Delivery threshold formula/configuration gate, recipient-phone requiredness, product lifecycle, bilingual content, image constraints, ranking formulas, and storefront/admin pagination behavior are confirmed.

## Commercial settings

- Delivery fee and free-delivery threshold are admin-configurable and must be set before order creation is enabled. Free delivery uses merchandise subtotal after discounts, excluding gift-wrap and delivery amounts. The application must never invent a gift-wrap fee; see the decision log for the unconfirmed shopper-facing fallback if that fee is missing. See `.specs/shop-settings/spec.md`.

## Design-system decisions

- Admin keeps the default shadcn-vue appearance; Figma storefront tokens must not overwrite
  its semantic variables.
- Storefront receives an isolated Figma-derived design system with both light/dark modes.
- Tailwind CSS v4 CSS-first config in `app/assets/css/tailwind.css` is canonical; `@theme`
  mappings refer to CSS variables instead of duplicating values in a legacy config.
- Branded components compose primitives in `components/ui/`; they live in
  `components/design-system/`. Storefront-domain compositions live in `components/shop/`,
  admin compositions in `components/admin/`.
- Agents must inspect Figma MCP and populate `.specs/design-system/component-inventory.md`
  before declaring design-system work complete. A showcase and Storybook are out of v1.

Start design-system implementation using this order:
1. `.specs/design-system/spec.md`
2. `.specs/design-system/component-architecture.md`
3. `.specs/design-system/token-implementation.md`
4. `.specs/design-system/component-inventory.md`
5. `docs/adr/0012-ui-tailwind-shadcn-vue.md`

## Current package gaps

The selected stack/specs require `@tanstack/vue-query`, `nuxt-auth-utils`, and `@nuxt/image`, but the current manifest does not declare them. Do not import them until they are deliberately added and the lockfile is updated. Fontsource packages are already declared; ADR-0012 now uses them by default rather than assuming `@nuxt/fonts`.

## Implementation rule

Implement one coherent, testable slice at a time. Update the affected spec(s), acceptance scenarios, and decision log in the same change whenever a product decision changes. Never let code become the only source of a business rule.
