# Specification handoff — perfume shop v1

This repository is ready for iterative spec-driven implementation, but several business decisions remain open. Do not interpret the existence of a feature spec as proof that every edge case is already decided.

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
- A new pending-payment order starts with a 15-minute deadline; each newly issued Zarinpal redirect adds 10 minutes.
- A failed Zarinpal attempt leaves the order pending payment and keeps its wallet contribution held.
- Wallet funds are applied first; Zarinpal is used for any remainder.
- Concurrent orders may not spend wallet funds held for another pending order.
- Successful payment and wallet settlement must be idempotent.
- Refunds are controlled by an admin and may go to the wallet or a provided bank card; the bank-card operation and partial-refund rules still need definition.
- A paid order may be cancelled before shipping.
- V1 launches in Iran only; money is calculated in integer Toman.
- Supply is unlimited and stock is never tracked; bottle sizes are a global list and every enabled size must have a price for every perfume. The exact initial size list still needs confirmation.
- Gift wrapping is optional, paid, configured by an admin, added to the order total when selected, and snapshotted at order creation.
- Fulfillment is manual in v1; no shipping-provider integration is required. The delivery-fee model and manual tracking fields remain undecided.
- Figma may be incomplete or conflict with specs. Preserve Figma's style, implement specified behavior, complete missing UI using nearby patterns, and log conflicts.

## Important open decisions

See `.specs/decision-log.md`, especially exact initial bottle sizes, Iranian address validation, delivery-fee rules, optional manual tracking fields, unavailable-product behavior, hold release on expiry/cancellation, late gateway callbacks, refund details, cancellation permissions/statuses, discounts, cart quantities/merge, ranking metrics, and missing dependencies.

## Current package gaps

The selected stack/specs require `@tanstack/vue-query`, `nuxt-auth-utils`, and `@nuxt/image`, but the current manifest does not declare them. Do not import them until they are deliberately added and the lockfile is updated. Fontsource packages are already declared; ADR-0012 now uses them by default rather than assuming `@nuxt/fonts`.

## Implementation rule

Implement one coherent, testable slice at a time. Update the affected spec(s), acceptance scenarios, and decision log in the same change whenever a product decision changes. Never let code become the only source of a business rule.
