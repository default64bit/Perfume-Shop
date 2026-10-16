# Specification handoff — Attrr perfume shop v1

This repository is the canonical handoff for agents implementing the Nuxt 4 full-stack perfume shop. `.specs/` contains the product specifications, `CONTEXT.md` is the shared domain glossary, `docs/adr/` records architecture decisions, and `AGENTS.md` contains implementation-agent rules.

## Current confirmed product decisions

- Iran-only v1; all application money is integer Toman. Stock is unlimited by design; do not implement quantity inventory.
- Global bottle sizes: 10, 20, 30, 50, 100 ml. Every published perfume must have a positive price for each enabled size. Unavailable perfumes remain visible; purchasing is blocked and cart lines show a warning until removed.
- Product lifecycle is draft/published/archived, independent of available/unavailable. Product descriptions/names, scent-note labels, occasion labels, and relevant image alt text support Persian and English. Brand and scent-note images are optional. Product images are capped at 10 per perfume, JPEG/PNG/WebP, maximum 10 MiB each.
- The cart is one browser-local basket, independent of account/session, retained seven days after last save. Sign-in/out or changing accounts does not modify the basket. It is not account-owned, not merged, not server-stored, and not synced across devices. Each unique perfume-size line has quantity 1–5; repeated adds increment the existing line to 5, and the decrement control becomes a trash/remove action at quantity 1. The authenticated account that completes checkout owns the resulting order.
- Delivery is manual. Admins configure the base fee and free-delivery threshold; both must exist before accepting orders. Free delivery uses merchandise subtotal after discount and excludes gift wrap/delivery. Gift wrap is an optional admin-priced service; if no valid fee exists, it is hidden/disabled while checkout without it remains available. Recipient phones are required on saved addresses, copied into order snapshots, and optionally overrideable per order.
- Storefront catalog uses Persian-aware normalized partial search; URL-backed filters/sort; infinite scroll in batches of up to 24; admin tables use Previous/Next pagination. Confirmed filter semantics and Popular/Best seller/Suggested formulas are in `.specs/catalog-browsing/spec.md` and `.specs/decision-log.md`.
- Wallet displays posted, held, and spendable amounts. Top-ups have no shop-configured minimum/maximum; each is a positive integer Toman amount subject to provider constraints. Admin adjustments are permissioned, reasoned, audited immutable ledger entries that cannot consume held funds or make spendable funds negative.
- Discount-code rules are in `.specs/discounts/spec.md`: integer percentage 1–99, trimmed/case-insensitive code, merchandise-only discount, floor rounding to whole Toman, optional pre-discount merchandise minimum and global redemption cap, per-user successful use once, no stacking, and transactional pending reservations.
- Zarinpal is the only v1 gateway, behind the provider-agnostic interface in accepted ADR-0021. Flow: server request → hosted redirect → configured callback → exactly one server verification request → normalized outcome. Only verified, matched success settles an order. Automatic verification retries and payment-status polling are forbidden. Shoppers may initiate up to three redirects per order, with each new redirect adding 10 minutes to the server-side deadline. Unknown/late results require audited manual reconciliation using authoritative provider evidence and do not auto-fulfill expired/cancelled orders.
- V1 supports full refunds only. An admin can issue one wallet credit or perform a manual bank-card/IBAN transfer outside the app. The user provides a card or IBAN/Sheba destination after refund approval. The encrypted full destination is retained with the order/refund record for future operational reference, protected by permission checks and access audit; full values are never logged. The order reaches `refunded` only after refund completion is recorded.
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
- Authentication: `.specs/authentication/spec.md`
- Admin users/roles/permissions: `.specs/admin-accounts/spec.md`
- Administrative audit log: `.specs/audit-log/spec.md`
- Product/catalog: `.specs/products/spec.md`, `.specs/catalog-browsing/spec.md`
- Design system: `.specs/design-system/` and accepted ADR-0012
- Runtime/deployment/data-model readiness: `.specs/decision-log.md` P2 prerequisites

## Before generating implementation tickets

1. Complete the technical readiness prerequisites in `.specs/decision-log.md`; current commerce, catalog, payment, wallet, discount, cart, authentication, and admin policy decisions are confirmed.
2. Complete the data model/order-payment state-machine contracts and review relevant ADR statuses.
3. Inspect the live Figma file through configured MCP and populate `.specs/design-system/component-inventory.md`.
4. Verify package manager/lockfile, approved dependencies, test/lint/typecheck/build commands, and a fresh checkout.
5. Complete the RustFS/S3 storage and release-quality contracts.
6. Only then generate tickets for the ready scope. The decision log may still contain technical readiness tasks during discovery, but no affected feature should be ticketed while a required business decision remains open.

No application feature implementation code was changed in the round-4 specification update. The actual Figma inventory, technical model, toolchain, and RustFS integration remain readiness tasks.


## Authentication and admin security decisions (confirmed)

- Phone OTP only. Iranian mobile numbers are normalized to canonical `+989XXXXXXXXX`; public OTP responses do not disclose account existence. OTP expiry is 2 minutes, maximum 10 wrong attempts, resend at most every 30 seconds, with rolling send limits of 5/phone/hour, 10/phone/24h, 30/IP/hour, and 100/IP/24h. CAPTCHA is not required for v1 initially.
- User sessions expire after 30 minutes idle / 90 days absolute; admin sessions after 30 minutes idle / 12 hours absolute. Sessions use protected cookies plus a PostgreSQL registry for revocation; account disable/delete revokes all sessions and disabled admins cannot sign in.
- The seeded default admin is bootstrap-only and cannot be deleted, disabled, or demoted. Admin permissions are seeded in code, every protected API action enforces permissions server-side, and the `super` role contains all seeded permissions. Audit records are append-only and never contain full refund destinations or auth/payment secrets.
- Refund destinations are collected after refund approval, encrypted at rest, retained for future reference, readable only with `view-refund-destinations`, and every sensitive read is audited. Full card numbers/IBANs must not appear in logs, URLs, analytics, or error reports.


## Public content and notifications (2026-10-16)

- Added `.specs/shop-content/spec.md`: limited editable bilingual About content, FAQs and ordering, required bilingual policy pages, and optional contact/social values; homepage layout remains fixed and there is no general page builder.
- Added `.specs/notifications/spec.md`: customer transactional SMS separate from OTP, admin dashboard/in-system attention notifications, and Telegram Bot subscriptions for active admins with phone ownership verification.
- Expanded shop settings for optional contact/social configuration and a configured external Iran Post tracking page; no postal API integration or automated shipment status is included.
- Updated admin permissions/audit coverage, CONTEXT.md, the decision log, AGENTS.md, and architecture overview.
- Remaining explicit questions: homepage slider editing, order SMS destination phone, FAQ immediate publication vs drafts, admin-side Telegram subscription management, pending-payment cancellation, and cancellation-request withdrawal.


## Round 5 specification additions — 2026-10-16

- `.specs/shop-content/spec.md` defines constrained editable bilingual About/policy content, FAQ management/order, optional contact/social configuration, safe rich-text rendering, and no general page builder.
- `.specs/notifications/spec.md` defines customer transactional SMS, admin attention queues/inbox, and Telegram Bot alerts for verified active-admin subscriptions.
- `.specs/orders/spec.md` now defines cancellation-request reason/review/ship-blocking behavior and external Iran Post tracking code/link with no API integration.
- `.specs/profile/spec.md` now defines profile identity editing, OTP-verified phone changes, and saved-address management while preserving immutable order snapshots.
- The latest explicitly unresolved owner decisions are recorded in `.specs/decision-log.md`; do not generate tickets for affected behaviors until they are settled.
