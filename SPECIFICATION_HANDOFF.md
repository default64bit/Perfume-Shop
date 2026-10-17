# Specification handoff — Attrr perfume shop v1

Last updated: 2026-10-16 (Rounds 1–16 product decisions incorporated; current handoff separates confirmed decisions from deferred provider selections and runtime validation)

## Purpose

This is the current entry point for coding agents and ticket generation. The canonical requirements live in `.specs/`; confirmed product decisions live in `.specs/decision-log.md`; architecture choices live in Accepted ADRs under `docs/adr/`. `AGENTS.md` defines the agent workflow and precedence rules. `CONTEXT.md` is the domain glossary.

## Product and architecture decisions now confirmed

- Iran-only v1; integer Toman; Persian default locale with unprefixed routes and English under `/en/`; Jalali dates in Persian UI, Gregorian dates in English UI; persisted timestamps in UTC and business deadlines in `Asia/Tehran`.
- Unlimited supply by design; no stock quantities/reservations; global 10, 20, 30, 50, and 100 ml bottle sizes; mandatory current price for each enabled size.
- Browser-local cart, seven-day persistence, one cart shared across login/logout/browser users, unique perfume-size line, quantity 1–5.
- Threshold delivery configuration must be explicitly supplied by an admin before orders are accepted. Gift wrapping is paid and configured separately. No tax/VAT calculation, formal invoice generation, gift message, or customer-facing provider-fee surcharge in v1; the shop absorbs provider processing fees.
- Order/payment, wallet, discount, refund, authentication/session, review/favorite, admin permission, shop-content, notification and design-system behaviors are specified in their feature specs and decision log. Delivery fee, threshold, and gift-wrap edits invalidate outstanding checkout quotes, while created-order snapshots remain unchanged. Suggested ranking is both a catalog sort and a fixed landing section after Best seller; stale prices require explicit quote confirmation; a hidden review does not block resubmission; wallet cash-out is excluded; gift-wrap fees must be positive; optional detail rows are bilingual plain text; public reviews are newest-verified-first with 10-item cursor pagination.
- Admin and storefront themes are separate. Admin uses the default shadcn-vue visual contract; storefront components compose base primitives and use isolated Figma-derived tokens for light/dark mode.
- PostgreSQL + Drizzle; provider-agnostic payment/SMS interfaces; Zarinpal is the initial payment provider; the SMS vendor is intentionally deferred until owner selection; SMS uses a provider-agnostic interface; external template providers may use up to three token values, while a future in-house adapter may render localized messages.
- Node.js 24 LTS, pnpm 12.14.0 and `justfile` are the supported developer workflow. Docker Compose targets a Linux VPS with Nuxt, notification worker, PostgreSQL, RustFS, GlitchTip and Caddy. Caddy uses Let's Encrypt with automatic certificate renewal and persistent certificate state.
- FAQ starts empty, is never seeded, and can be fully deleted. The FAQ section is omitted if no entries exist.
- There is no cookie/consent banner, customer account deletion UI/API, gift-message workflow, tax calculator, invoice-generation system, or marketing SMS in v1.
- Successful external notification delivery payload/destination details are retained 90 days; terminally failed details 180 days, after which sensitive payload/destination fields are purged while minimum delivery/source/idempotency metadata remains. Audit events are append-only with no automatic expiry.
- Product descriptions are bilingual plain text; guest favorite actions resume automatically after sign-in, while review composition resumes without auto-submission. Admin notification read state is per admin. SMS uses provider-agnostic semantic event/locale mappings; external template providers may use at most three token values, and a future in-house adapter may render localized messages behind the same interface.
- Self-hosted GlitchTip is best-effort and must not block core app startup or CI. An off-host backup destination is intentionally deferred and non-blocking; do not claim backup RPO/RTO as active until an external destination is configured and restore-verified.

## Ready for ticket generation versus operational validation

Owner product-policy decisions through Round 17 are recorded as resolved in `.specs/decision-log.md`. The seven Round 17 cross-feature questions (initial seed scope, taxonomy archiving, pending-order survival of catalog/settings changes, pre-shipment delivery correction, historical order-line/media retention, disabled-account Suggested ranking, and disabled-account reviews/Buyer badge) are now resolved and binding — see the Round 17 section below. If implementation discovers a new material ambiguity, pause the affected ticket, record the question, and ask the owner before inventing behavior. The late-top-up, terminal-order late-payment, and account-retention decisions are settled: a merchant-confirmed late top-up may be credited exactly once after audited evidence; a verified gateway receipt for an expired/cancelled order is returned manually for the actual gateway-received amount without reopening/fulfilling the order; all account hard/soft deletion is out of scope and non-default accounts may only be disabled. Rounds 13 and 16 cross-spec questions are resolved and binding: amount-mismatch top-ups are credited for the explicitly confirmed actual amount; a distinct second gateway charge is manually returned without resettling; checkout quotes expire after five minutes and are invalidated by material changes; archived favorites remain as non-linked removable rows and are excluded from Suggested while archived; only published perfumes (including unavailable ones) block size activation; and only an existing `super` actor may assign `super`, subject to normal checks.

Tickets may now be generated from accepted specs, but keep prerequisites and dependencies explicit:

1. Review `docs/architecture/data-model.md` and `docs/architecture/order-payment-state-machines.md` against every feature spec before dependent schema/financial tickets are implemented.
2. Inspect the live Figma file through the configured MCP and populate `.specs/design-system/component-inventory.md` before design-system implementation.
3. In the complete application repository, generate and commit `pnpm-lock.yaml` using Node 24/pnpm 12; run install, lint, typecheck, tests, migration checks, build and critical browser/accessibility tests. This handoff currently lacks the complete app source and lockfile, so those checks are not claimed as passed.
4. Validate Docker Compose, Caddy/Let's Encrypt, RustFS S3 behavior, GlitchTip, permissions and persistent volumes on the target Linux VPS before production.
5. Select/configure an actual SMS provider before production go-live. The provider-agnostic adapter and test/mock adapter can be implemented before selection; production must not silently use a mock.
6. The external off-host backup endpoint/bucket/provider credentials may be added later. Missing configuration MUST remain a warning and MUST NOT block CI, local startup, app readiness or deployment. Do not claim backup coverage or recovery objectives are active until actual jobs and a restore drill pass.
7. Real domains, payment credentials, SMS credentials, Telegram token, RustFS credentials and encryption keys are environment-specific secrets and must be configured securely for staging/production.

## Validation status of this handoff

Owner product-policy decisions through Round 17 are recorded as resolved in `.specs/decision-log.md`. This does not imply that implementation and deployment validation has already passed. The supplied archive has passed ZIP integrity checking; JSON/YAML and selected script syntax have been checked. Dependency installation, lockfile resolution, Nuxt build, automated tests, migrations, and Docker Compose runtime have not been validated in this environment because the full application source, lockfile, package registry access, and Docker/Just runtime were unavailable. Agents must run and report these checks in the full repository; they must not infer success from configuration files alone.

Localization conventions are now specified in `.specs/localization/spec.md`: default Persian unprefixed routes, English `/en/` routes, Persian/Jalali formatting, Western/Gregorian English formatting, explicit localized currency labels, UTC storage and `Asia/Tehran` business time.

## Round 14 — cross-spec behavior decisions (resolved)

- Existing pending-order discount reservations remain valid with their order snapshots if the code is edited/disabled/ends; new quotes/orders use the updated code.
- Explicit zero delivery fee is valid and distinct from unconfigured delivery pricing.
- Published perfumes always have at least one image and exactly one primary; primary deletion promotes the first remaining image and the final image cannot be removed while published without atomic replacement or unpublishing.
- Review average is calculated across all verified reviews, displayed to one decimal with verified-review count; empty state is five empty stars plus localized “No ratings yet”.
- Standard admin tables use Previous/Next with 20 rows per page and no selector; FAQ management remains non-paginated.
- Order SMS destination is the verified purchaser phone snapshotted at order creation and cannot be overridden by an unverified checkout value; later phone changes affect new orders only.

## Round 16 decisions applied (resolved)

- Ordinary full refunds are only for eligible paid/processing orders cancelled before shipment. There is no in-app refund after shipment or delivery; damage/loss/replacement/compensation cases are handled outside the application in v1. Payment reconciliation-only external returns for actual late/duplicate gateway receipts remain separate exceptions and do not change the original order to `refunded`.
- Mixed-source ordinary full refunds send the complete payable total to one chosen destination (wallet OR manual external card/IBAN transfer).
- Published unavailable items may appear in rankings with purchasing disabled; archived items are excluded. Disabling a bottle size blocks new selections and checkout for existing cart lines until removal, preserving historical snapshots.
- Iran Post tracking uses a configurable URL prefix/template plus URL-encoded code, with no outbound TLS certificate or availability check in v1.
- SMS provider interface remains stable and provider-agnostic, supporting external templates with at most three token values or future in-house localized rendering.
- Multiple wallet top-ups may remain unresolved independently.
- OTP uses five numeric digits and plaintext in the short-lived active server-side challenge for v1 by explicit owner decision; clear after use/expiry/invalidation and never log, audit, expose to clients, or store in outbox/telemetry. A merchant-confirmed late top-up amount mismatch credits only the explicitly confirmed actual amount with audit evidence; distinct duplicate gateway charges are manually returned without resettlement; ordinary in-app refunds are forbidden after shipment/delivery; checkout quotes expire after five minutes; archived favorites are retained as non-linked removable rows; only published perfumes (including unavailable ones) block size activation; only a current `super` actor may assign `super`; and all customer/admin hard/soft account deletion is out of scope.

## Round 17 — cross-feature decisions resolved

- Initial seed scope is immutable system/reference data only: the five global bottle sizes, the seeded permission catalog and `super` role, and the env-configured default admin. No products/brands/notes/occasions/reviews/FAQs are seeded; delivery fee, free-delivery threshold, and gift-wrap fee stay unconfigured until an admin sets them.
- **Taxonomy archiving is removed, reversing the original proposal:** brand, scent note, and occasion have no archive state. An admin may permanently delete one only while zero perfumes reference it; once referenced, it is permanent and edit-only. Gender/temperature remain fixed code-level enums, unaffected and never archivable to begin with.
- A `pending_payment` order created before a later product-archive/unavailable change or bottle-size disabling remains payable up to its own deadline exactly as quoted; those changes only block new cart/quote/order activity.
- An admin with `manage-order-fulfillment` may correct a paid/processing order's delivery destination/contact before shipment as an audited fulfillment-only override; it never touches product lines, prices, discount, delivery fee, or payable total, and is unavailable once shipped.
- Order lines snapshot localized name, size, unit price, quantity, subtotal, and the primary-image object key at order time. Referenced media is never physically deleted; a missing referenced image falls back to one fixed generic bilingual placeholder.
- A disabled account's favorites are retained but excluded from the live Suggested count while disabled, and become eligible again immediately on re-enable.
- Disabling an account never hides or changes its already-verified reviews, their contribution to the average, or any Buyer badge; only a `moderate-reviews` admin's separate action can do that.
