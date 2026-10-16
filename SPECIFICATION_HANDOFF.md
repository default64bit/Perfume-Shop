# Specification handoff — Attrr perfume shop v1

This repository is the canonical handoff for agents implementing the Nuxt 4 full-stack perfume shop. `.specs/` contains the product specifications, `CONTEXT.md` is the shared domain glossary, `docs/adr/` records architecture decisions, and `AGENTS.md` contains implementation-agent rules.

## Current confirmed product decisions

- Iran-only v1; all application money is integer Toman. Stock is unlimited by design; do not implement quantity inventory.
- Global bottle sizes: 10, 20, 30, 50, 100 ml. Every published perfume must have a positive price for each enabled size. Unavailable perfumes remain visible; purchasing is blocked and cart lines show a warning until removed.
- Product lifecycle is draft/published/archived, independent of available/unavailable. Product descriptions/names, scent-note labels, occasion labels, and relevant image alt text support Persian and English. Brand and scent-note images are optional. Product images are capped at 10 per perfume, JPEG/PNG/WebP, maximum 10 MiB each.
- The cart is one browser-local basket, independent of account/session, retained seven days after last save. Sign-in/out or changing accounts does not modify the basket. It is not account-owned, not merged, not server-stored, and not synced across devices. The authenticated account that completes checkout owns the resulting order.
- Delivery is manual. Admins configure the base fee and free-delivery threshold; both must exist before accepting orders. Free delivery uses merchandise subtotal after discount and excludes gift wrap/delivery. Gift wrap is an optional admin-priced service; if no valid fee exists, it is hidden/disabled while checkout without it remains available. Recipient phones are required on saved addresses, copied into order snapshots, and optionally overrideable per order.
- Storefront catalog uses Persian-aware normalized partial search; URL-backed filters/sort; infinite scroll in batches of up to 24; admin tables use Previous/Next pagination. Confirmed filter semantics and Popular/Best seller/Suggested formulas are in `.specs/catalog-browsing/spec.md` and `.specs/decision-log.md`.
- Wallet displays posted, held, and spendable amounts. Top-ups have no shop-configured minimum/maximum; each is a positive integer Toman amount subject to provider constraints. Admin adjustments are permissioned, reasoned, audited immutable ledger entries that cannot consume held funds or make spendable funds negative.
- Discount-code rules are in `.specs/discounts/spec.md`: integer percentage 1–99, trimmed/case-insensitive code, merchandise-only discount, floor rounding to whole Toman, optional pre-discount merchandise minimum and global redemption cap, per-user successful use once, no stacking, and transactional pending reservations.
- Zarinpal is the only v1 gateway, behind the provider-agnostic interface in accepted ADR-0021. Flow: server request → hosted redirect → configured callback → server verification → normalized outcome. Only verified, matched success settles an order. No automatic verification polling/retry loops. Unknown/late results require manual reconciliation and do not auto-fulfill expired/cancelled orders. Only the initial 15-minute deadline is presently binding. The earlier maximum-three user-created redirect rule and +10-minute extension are awaiting clarification against the owner's latest “no retries” wording.
- V1 supports full refunds only. An admin can issue one wallet credit or perform a manual bank-card/IBAN transfer outside the app. The order reaches `refunded` only after refund completion is recorded. Refund-destination retention remains unresolved.
- The admin panel retains default shadcn-vue appearance. Storefront gets isolated Figma-derived tokens and composed components, both light and dark. No showcase/Storybook in v1; the live Figma inventory remains a prerequisite.

## Canonical documents

- Product/engineering principles: `.specs/constitution.md`
- Current decisions and unresolved decisions/prerequisites: `.specs/decision-log.md`
- Shared terms: `CONTEXT.md`
- Orders: `.specs/orders/spec.md`
- Payments/provider normalization: `.specs/payments/spec.md` and `docs/adr/0021-provider-agnostic-payment-interface.md`
- Wallet: `.specs/wallet/spec.md`
- Discounts: `.specs/discounts/spec.md`
- Cart: `.specs/cart/spec.md`
- Product/catalog: `.specs/products/spec.md`, `.specs/catalog-browsing/spec.md`
- Design system: `.specs/design-system/` and accepted ADR-0012
- Runtime/deployment/data-model readiness: `.specs/decision-log.md` P2 prerequisites

## Before generating implementation tickets

1. Resolve all P0/P1 open decision questions in `.specs/decision-log.md`.
2. Complete the data model/order-payment state-machine contracts and review relevant ADR statuses.
3. Inspect the live Figma file through configured MCP and populate `.specs/design-system/component-inventory.md`.
4. Verify package manager/lockfile, approved dependencies, test/lint/typecheck/build commands, and a fresh checkout.
5. Complete the RustFS/S3 storage and release-quality contracts.
6. Only then generate tickets for the ready scope. The decision log may still contain technical readiness tasks during discovery, but no affected feature should be ticketed while a required business decision remains open.

No application feature implementation code was changed in the round-3 specification update.
