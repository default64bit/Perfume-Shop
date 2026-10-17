# Revision notes

> This file is a historical changelog, not the source of truth. Earlier entries may describe decisions that were unresolved at that time. Always follow the current `.specs/` files, `.specs/decision-log.md`, Accepted ADRs, and `AGENTS.md`; later entries supersede earlier notes.

Revision date: 2026-10-15

Historical baseline note (superseded by later discovery-round entries below): this revision incorporated the early product owner's answers on Iran-only launch, unlimited supply without stock tracking, globally managed bottle sizes, paid admin-configured gift wrapping, manual fulfillment, Drizzle ORM, Vue Query, v1 scope, order deadlines, wallet-first combined payment, active wallet holds after failed gateway attempts, admin-controlled refunds, and cancellation of paid orders before shipping.

The products, inventory, orders, glossary, constitution, and decision-log files now reflect the confirmed market, supply, bottle-size model, gift-wrap pricing, and manual fulfillment rules. The decision log no longer treats confirmed answers as open questions; it separately lists remaining address, delivery-fee, availability, cart, discount, wallet-hold, callback, cancellation, and refund questions. It adds binding agent instructions for spec-first implementation and Figma handling, clarifies that written specifications govern behavior while Figma guides visual style, and records missing dependencies as implementation prerequisites instead of pretending they are already installed.

No application feature code was changed. This archive is a specification/architecture handoff for coding agents.

## Design-system revision — 2026-10-15

The product owner's design-system answers are now incorporated across the constitution,
ADR-0012, the decision log, agent instructions, and architecture/handoff documents. Admin
and storefront styling are separate: admin retains the default shadcn-vue token contract,
while the storefront receives isolated Figma-derived tokens and reusable composed components.
The project uses Tailwind CSS v4's CSS-first theme mechanism through the stylesheet already
configured in Nuxt; no parallel legacy Tailwind token source is introduced. Storefront and
admin both support light/dark mode, and portal-rendered controls must follow the active
surface. New component architecture, token implementation, and live-Figma inventory specs
were added. A standalone component showcase and Storybook are explicitly out of v1 scope.
No application feature code or actual Figma token values were changed/extracted in this
documentation update; the initial inventory must be populated by an agent using configured
Figma MCP before implementation can be marked complete.

## Commerce discovery round 1 — 2026-10-16

At the end of this first discovery round, the owner confirmed initial globally enabled bottle sizes (10, 20, 30, 50, 100 ml); unavailable-perfume visibility and cart blocking; one bottle per unique perfume-size line; guest-cart merge intent; Iranian address labels and recipient-phone placement with a 10-digit postal code; optional manual tracking; uncertainty-aware wallet-hold release; late-success reconciliation; a distinct `expired` state; admin review of pre-shipment cancellation requests; manual post-shipment exceptions; and a maximum of three Zarinpal redirects. Delivery threshold calculation/values and some address/cart policies were still unresolved at that point; the next discovery round resolved delivery configuration behavior and recipient-phone requiredness. No application implementation code was changed.

## Commerce and catalog discovery round 2 — 2026-10-16

The owner confirmed both admin-configurable delivery fee and free-delivery threshold must be configured before order creation is enabled; free delivery qualifies on merchandise subtotal after discounts and excludes gift wrap and delivery. Recipient phone is required on saved addresses, is copied into an order snapshot, and may be overridden for one order; the shopper's own order-contact phone remains separate. Cart data remains browser-only for seven days, merges with the signed-in account's browser-local namespace, and is not stored server-side or synchronized across devices.

The owner confirmed the product lifecycle (`draft`, `published`, `archived`) separate from purchase availability; fa/en product names/descriptions and scent-note/occasion labels; publication validation for required fields and all enabled-size prices; stable editable slugs with permanent redirects for changed published slugs; product image limits and rules; optional brand and scent-note images; Persian-aware normalized partial search; the requested catalog filter set; URL-based search/filter/sort state; storefront infinite scrolling in batches of 24 and admin Previous/Next pagination; and the proposed Popular, Best seller, and Suggested ranking formulas and tie-breaks. Any logged-in user may review without a purchase, and a trusted-record-derived Buyer badge is shown for qualifying paid purchases; favorites require login, a guest is prompted to sign in, and a published unavailable perfume may still be favorited.

Open decisions are maintained in `.specs/decision-log.md`. Remaining items include discount-code policy, refund and wallet policies, gateway uncertainty evidence, cart duplicate-add/sign-out behavior, two catalog filter semantics, OTP abuse limits, disabled-admin sign-in behavior, buyer-badge edge cases, shopper-facing behavior when gift wrapping is not configured, and technical readiness contracts. RustFS is the selected S3-compatible image object store, but the detailed storage contract remains for the technical round. No implementation source, dependency manifest, lockfile, or live Figma values were changed in this discovery round.

## Commerce discovery round 3 — 2026-10-16

Added `.specs/discounts/spec.md` and `.specs/wallet/spec.md`; rewrote the cart spec to reflect one browser-local cart independent of login state, without per-account namespaces/merge or server persistence; expanded payment specification for a normalized provider abstraction, Zarinpal request→redirect→callback→server-verification flow, no automatic verification retries/polling, manual reconciliation, full-only manual refunds, and provider-independent results. Added accepted ADR-0021. Updated order discount/refund references, CONTEXT.md, AGENTS.md, decision log, ADR index, and handoff notes. Confirmed filter semantics and price-range basis, wallet balance display, no shop-configured top-up bounds, audited adjustments, discount limits/rounding/reservation lifecycle, and Buyer badge policy. Unresolved: interpretation of prior three-redirect rule vs “no retries,” manual reconciliation action, refund destination data retention, repeated-add feedback, OTP rate limits, disabled-admin behavior, shop timezone, technical readiness, RustFS contract, Popular event model, and measurable release thresholds. No application code or package manifest was changed.

## Commerce discovery round 3 — corrections incorporated, 2026-10-16

This latest update supersedes earlier historical notes that described account-namespaced browser carts or sign-in merge. The current rule is a single browser-local cart shared across login/logout states and accounts using that browser profile; no account cart, merge, server persistence, or cross-device sync exists. Added dedicated wallet and discount specs and accepted ADR-0021 for a normalized provider abstraction; updated payments/orders/decision log/glossary/agent guidance. Confirmed full-only refunds using `refunded` order state after completion, manual external card/IBAN transfer or one wallet credit, no automatic verification polling/retry loops, wallet display and audited adjustment policy, and discount calculation/reservation rules. The prior three-user-redirect allowance is explicitly unresolved against the owner's latest “no retries” wording rather than silently changed. Refund-destination retention, manual reconciliation mechanism, repeated-add feedback, OTP rate limits, disabled-admin behavior, timezone, and technical readiness remain open. No application source code or package dependencies were changed.

## Round 4 — authentication, admin security, and updated cart behavior (2026-10-16)

- Reconciled “no retries” with the approved payment behavior: no automatic provider verification retries/polling; users may initiate up to three redirects per order, and each new redirect adds 10 minutes to the payment deadline. Unknown results go to audited manual reconciliation using the merchant portal; no second provider verification call is triggered by the admin UI.
- Updated the cart line quantity rule to 1–5 per unique perfume-size pair. Repeated add increments an existing line to 5; the decrement button becomes a remove/trash action at quantity 1. Cart remains browser-local for seven days and does not change across login/logout/account changes. No additional browser-cart notice is required.
- Confirmed Asia/Tehran as the business timezone; 5 SMS sends/phone/hour, 10/phone/24h, 30/IP/hour, 100/IP/24h; no CAPTCHA initially; Iranian phone normalization to +989XXXXXXXXX; identical neutral OTP request behavior; 30m idle plus 90d absolute regular sessions; 30m idle plus 12h absolute admin sessions. Disabled accounts cannot sign in and all sessions are revoked.
- Expanded the seeded admin permission catalog, added explicit sensitive-read authorization and append-only audit rules, and created `.specs/audit-log/spec.md`. Bootstrap-only default-admin creation no longer mutates an existing account when env values change.
- Full refund destinations are collected after approval, encrypted at rest, retained with the refund/order record for future operational reference, access-controlled and audit logged; full values must never be logged.

## Round 4 consolidated current-state note — 2026-10-16

This section supersedes earlier revision-note statements about the cart quantity (it is now 1–5, not 1), guest-cart merge, and open payment/security decisions. Current canonical behavior is in the specs and decision log: browser-local cart remains unchanged across sign-in/sign-out and accounts; repeated same perfume-size add increments quantity up to 5; maximum three user-created payment redirects per order, +10 minutes per new redirect, no automated verification retry/polling; unknown outcomes are resolved manually from authoritative provider evidence; full refund destinations are provided after approval, encrypted, access-controlled, retained for future operational reference, and access-audited; Asia/Tehran is the business timezone; OTP rolling-window limits, phone normalization, session lifetimes, admin permission catalog, all-session revocation, bootstrap-only default-admin seeding, and append-only audit logging are specified. See `.specs/decision-log.md`, `.specs/cart/spec.md`, `.specs/payments/spec.md`, `.specs/authentication/spec.md`, `.specs/admin-accounts/spec.md`, and `.specs/audit-log/spec.md` for normative requirements.

## Round 4 answers consolidated — 2026-10-16

The product owner confirmed that “no retries” means no automatic retry of Zarinpal verification requests and no status polling; shoppers may still initiate up to three redirects for an order, adding 10 minutes per newly initiated redirect. Ambiguous verification results are handled through the approved manual reconciliation workflow without making a second verification API call. Refund destinations are collected only after refund approval, encrypted at rest, access-restricted, audited on reads, and retained with the order/refund record for future operational use.

The cart quantity contract is 1–5 per unique perfume-size line: adding the same pair increments quantity to a maximum of 5; adding the same perfume in another size creates a separate line; quantity 1 uses a trash/remove control. The browser-local cart remains the same across sign-in/sign-out and across accounts in the same browser profile, with seven-day expiration and no account namespace/merge/server persistence/sync. No privacy notice is required. Asia/Tehran is the business timezone. The approved auth and admin policies include OTP phone/IP rolling limits, Iranian mobile normalization, opaque OTP responses, 30-minute idle session timeout with user/admin absolute limits, full revocation on account disablement, bootstrap-only default-admin seeding, the seeded permission catalog, and append-only auditing.

Gift-wrap configuration behavior is finalized: when no valid fee is configured, the storefront hides/disables gift wrap; checkout without it remains possible if delivery fee and threshold are valid; server-side requests selecting gift wrap are rejected without a fallback fee. The ADR index now marks ADR-0010 Accepted, consistent with its own status. The admin-account scenarios use the canonical seeded permission names. No application feature implementation code or package manifest was changed.

## Round 5 — content, notifications, customer account behavior (2026-10-16)

Added `.specs/shop-content/spec.md` and `.specs/notifications/spec.md`. Confirmed a fixed homepage layout with no general page builder; bilingual About content, FAQs with non-paginated admin ordering, required policy pages, and optional public contact/social details are managed through constrained forms. FAQ additions append to the end; ordering uses drag-and-drop. Rich content is sanitized; FAQ answers use simple text. Contact fields not configured are omitted. Customer transactional SMS covers paid, shipped, delivered, cancellation approved/rejected, and refund completed; OTP remains authentication-only. Admin alerts surface paid orders needing processing, cancellation requests, payment reconciliation, pending refunds, and review moderation in the dashboard/in-system inbox, and are delivered to subscribed active admins through Telegram. No admin SMS/email alerts. The Telegram bot requires phone ownership verification, not a freely typed phone alone. Added external Iran Post tracking-page behavior with manually entered tracking code, no provider API. Updated admin permission scope, audit coverage, decision log, architecture, AGENTS.md, and CONTEXT.md. No product code or package manifest was changed.

## Round 5 additional architecture note — 2026-10-16

Added proposed ADR-0022 for a durable notification outbox and independent channel delivery. It is marked Proposed because the underlying product behavior is confirmed, while worker/retry/retention details are reserved for the technical-readiness round. Added server-only Telegram configuration placeholders to `.env.example`; no application dependencies or implementation code were changed.

## Round 6 — landing, FAQ, cancellation, notifications, and reviews (2026-10-16)

- Confirmed homepage slider automatically shows newest published perfumes; removed admin slider selection/order and its permission/audit scope.
- FAQ entries publish immediately after valid bilingual save; no FAQ draft/hidden/publish states. FAQ table remains non-paginated and drag/drop ordered; new entries append to end. Admins may delete every FAQ, the empty section is hidden, and no topic coverage is enforced. The remaining decision is whether first-install seed content includes four starter FAQs or starts empty; deletion must never be undone by later seed/deploy runs.
- Customer order SMS goes to the purchaser's verified account phone, not recipient phone. Telegram subscription management is self-service through the bot only, with one active Telegram binding per admin and ownership verification on rebind.
- Pending-payment orders have no separate cancellation request flow and expire if unsettled; cancellation requests for eligible paid/processing orders cannot be withdrawn.
- Shoppers cannot edit/delete pending or verified reviews. Admins with `moderate-reviews` may hide a verified review with a reason; hidden reviews are retained for history and excluded from public lists/averages.
- Removed resolved product-policy questions from the decision log. No application source code or package/dependency changes were made in this round.

## Round 7 technical-readiness update — 2026-10-16

- Closed FAQ deletion policy: admins may delete all FAQ entries; an empty FAQ list removes the FAQ section from the public landing page. Versioned seed script MUST NOT resurrect FAQs after the starter seed version has completed.
- Accepted Node 24 LTS + pnpm 12.14.0, `justfile` workflow, Docker Compose on a Linux VPS, PostgreSQL 18.x, RustFS 1.0.x, transactional notification outbox/worker, self-hosted monitoring requirement, backup/RTO/RPO targets, `prefix_except_default`, localized Jalali/Gregorian dates, and accepted SEO/performance thresholds.
- Updated `package.json` with approved missing packages (Vue Query, Nuxt Auth Utils, Nuxt Image, Nuxt Security, Nuxt ESLint, Playwright, Vue Test Utils, axe integration, vue-tsc, tsx) and standard scripts for lint/typecheck/tests/migrations/seeding/storage/workers.
- Updated `nuxt.config.ts` with modules and locale strategy; added `drizzle.config.ts`, Node pins, `.npmrc`, ESLint flat-config entry, Vue Query plugin, `justfile`, Dockerfile, Compose topology, `.dockerignore`, `.env.example`, Postgres app-role bootstrap, idempotent database-creation helper and RustFS bucket/policy bootstrap helper.
- Added `docs/architecture/local-development-deployment.md` with safe repeatable setup/pre-deploy/release contract. Drizzle schema types are inferred and `db:types` runs Nuxt prepare/typecheck; it is not a database-client codegen step.
- ADRs for migration workflow, runtime/package manager, test strategy, deployment, secrets, rendering, and notification outbox are marked Accepted. ADR-0015 remains Proposed only for the specific self-hosted monitoring product selection.
- Provider-specific SMS choice remains intentionally deferred by owner, not an unknown product rule. The SMS interface is provider-agnostic; production is blocked until a real adapter is selected and configured.
- Validation limitation: this archive excludes the full app source tree and lockfile, and the container environment does not have pnpm, Just or Docker installed and could not contact the npm registry. Therefore a `pnpm-lock.yaml` was not fabricated and install/build/Compose commands could not be executed here. Those verifications are explicitly assigned in `.specs/decision-log.md`.

## Round 7 technical setup and decision closure

- Accepted: Node 24 LTS + pnpm 12.14.0; pnpm build-script allowlist in `pnpm-workspace.yaml`; `justfile` as the task orchestration interface; reviewed Drizzle migrations; idempotent versioned seeds; Docker Compose on Linux VPS with app, notification worker, PostgreSQL and RustFS; operations jobs for migrations, seeding and bucket initialization.
- Added config scaffolding: `Dockerfile`, `compose.yaml`, `.env.example`, Justfile commands, RustFS bucket bootstrap, explicit admin-backed database creation, application liveness/readiness routes, deployment smoke-check script, Vitest/Playwright configs, Vue Query plugin, Nuxt config updates and dependency additions in `package.json`.
- Production deploy now requires `APP_ENV=production`, `DEPLOY_APPROVED=YES` and `BACKUP_CONFIRMED=YES`; non-mutating predeploy checks refuse the production environment.
- Public locale URL strategy is `prefix_except_default`; Persian dates are Jalali, English dates Gregorian, timestamps are persisted UTC and formatted for `Asia/Tehran`.
- Accepted operational targets: encrypted off-host database backups, PITR RPO <= 1 hour, RTO <= 4 hours, 7 daily / 4 weekly / 12 monthly backups and a monthly restore test. Self-hosted monitoring product remains for owner selection.
- Accepted web-performance thresholds: p75 LCP <= 2.5 s, INP <= 200 ms, CLS <= 0.1; mobile Lighthouse targets Performance >= 85, Accessibility >= 95 and SEO >= 95.
- Intentionally deferred SMS provider selection remains a production gate. The provider-neutral adapter and contract can be built without choosing a vendor.
- Limitations: the supplied archive omits application source, `pnpm-lock.yaml` and live Figma exports; the environment cannot reach the package registry and has no `just`/Docker CLI. Dependency lock generation, Nuxt build, tests and Compose validation are not claimed as passing.

## Round 8 — monitoring, TLS, external backups, ADR approval (2026-10-16)

- FAQ starts empty; no FAQ database seed content exists. Admins may add/edit/reorder/delete all entries; empty data omits the landing section.
- Chose GlitchTip for self-hosted error tracking. Added a GlitchTip Compose service, separate logical PostgreSQL DB/role bootstrap, `@sentry/nuxt` dependency, runtime DSN config placeholders, redaction/retention/registration requirements, and an operational monitoring/TLS guide.
- Chose Caddy as public reverse proxy and Let's Encrypt production ACME endpoint for free certificates and automatic renewal. Added `Caddyfile`, edge profile, shop/media/errors host routing, persistent certificate volumes, and DNS/port setup guidance.
- Backup destination is intentionally not selected yet and must not block CI, application startup, readiness, or deployment. `just backup-status` reports absent/partial configuration with a non-failing warning. Approved target remains pgBackRest + off-host S3-compatible destination and restore verification once configured; no active RPO/RTO claim until then.
- Accepted ADRs 0001–0005, 0008–0009 and rewrote ADR-0015 as Accepted. Updated ADR-0020/ADR index to include Caddy, GlitchTip and non-blocking backup semantics.
- Added `scripts/db/ensure-monitoring-database.mjs`, package scripts, and optional backup destination environment variables. Corrected the host-side `DATABASE_ADMIN_URL` example to match `POSTGRES_PASSWORD`.
- Validation limitation remains: no `pnpm-lock.yaml`, complete application source, package registry, Docker CLI or Just CLI is available in this handoff context. JSON/YAML/script syntax and archive integrity can be checked, but a full install/build/test/compose runtime is not claimed.

## Round 8 follow-up — FAQ, monitoring resilience, TLS and ADR index (2026-10-16)

- Reconfirmed that FAQ has no starter seed content and remains empty on fresh installs.
- Made GlitchTip database initialization/start strictly best-effort. Core app database preparation, Compose app services, CI and deployment do not depend on GlitchTip secrets or availability. Caddy no longer has a startup dependency on GlitchTip.
- Added the public and server GlitchTip DSN environment values to the app container. The SDK integration and redaction tests remain implementation-ticket work.
- Reconciled the ADR index table with accepted statuses for ADRs 0001–0022, and replaced stale “Proposed decision” heading in ADR-0022.
- Corrected handoff readiness notes: monitoring is selected, external backup destination remains optional/non-blocking, and readiness/Figma/lockfile validation can be generated as tickets.

## Round 9 — final completeness policy decisions (2026-10-16)

- Resolved all eight product-policy questions from the final completeness audit. V1 has no tax/VAT calculator, separate tax line, or formal invoice-generation workflow; no customer-facing account deletion flow; no gift message; no customer-facing gateway processing surcharge (shop absorbs provider fees); no cookie/consent banner; transactional SMS locale is snapshotted at checkout with no opt-out toggle or marketing SMS; successful external notification payload/destination details retained 90 days and terminal failures 180 days; append-only audit events have no automatic expiry.
- Updated `.specs/decision-log.md`, `.specs/orders/spec.md`, `.specs/profile/spec.md`, `.specs/seo-and-performance/spec.md`, `.specs/notifications/spec.md`, `.specs/audit-log/spec.md`, and ADR-0022 to remove stale unresolved-question statements and make the approved rules binding.
- Rewrote `SPECIFICATION_HANDOFF.md` into a current entry point rather than retaining stale “eight questions remain open” text from earlier rounds.
- Tax scope wording explicitly describes application functionality only and does not claim any external legal/tax obligation is waived. Privacy practices remain in the bilingual privacy policy despite no cookie banner.

The final completeness-audit answers in Round 9 supersede earlier historical notes that described those policy decisions as unresolved. Follow the current decision log and current feature specs, not stale historical wording. Round 9 also corrected the regular-user inactivity timeout to 30 days (30 minutes remains the admin inactivity timeout) and clarified that a user may have no default saved address.

## Round 10 cross-spec consistency pass (2026-10-16)

- Added `checkout_locale` to the order snapshot model so transactional SMS uses the approved checkout locale even if the user later changes locale. Added delivery/terminal-failure timestamps to the notification outbox model so the approved 90/180-day payload retention is implementable.
- Corrected the review status vocabulary in the data model to use `verified` (not `approved`) and found that an unconditional `(user_id, perfume_id)` unique constraint conflicts with re-submission after a rejected review. The model now requires history preservation and one active pending/verified review, with hidden-review resubmission explicitly queued for owner decision.
- Cross-spec review added four focused owner questions to `.specs/decision-log.md`: Suggested ranking placement, changed-price confirmation at checkout, resubmission after a hidden review, and wallet cash-out. These are new follow-up discoveries; the eight Round 9 policy decisions remain resolved.

## Round 10 follow-up — further product contract gaps (2026-10-16)

- Added three new explicit questions to the decision log: zero-fee gift-wrap semantics, the shape of optional product detail rows, and public review ordering/pagination. Linked the relevant product/settings/review specs to those questions.
- Expanded the readiness note from four to seven current cross-spec questions. Ticket generation may proceed for independent features; affected UI/schema tickets should wait for these answers.

## Round 10 — final cross-spec decisions (2026-10-16)

- Confirmed Suggested ranking appears both as a catalog sort and a fixed landing section after Best seller; it is not admin-reorderable. If missing in Figma, reuse the closest product-section pattern and document the gap.
- Checkout price changes require an explicit acknowledgement flow: compare last-displayed prices to server-authoritative prices, show changed lines/total, require shopper confirmation, and reject stale confirmations if calculation inputs change before order creation.
- Hidden reviews remain historical but allow authors to submit a new review. Only one active pending/verified review per user/perfume is permitted; public reviews are verified-only, newest by verification time, first 10 with cursor pagination, and average calculated across all verified reviews.
- Added explicit v1 prohibition on wallet cash-out. Gift-wrap fee must be positive integer Toman; zero disables gift wrap and does not block checkout without it.
- Optional perfume detail rows are ordered bilingual plain-text label/value pairs.
- Updated decision log, catalog/landing/cart/order/product/review/wallet/shop-settings specs, data model and handoff; removed stale Round 10 open-question language.

## Round 10 decisions resolved (2026-10-16)

- Suggested is both a catalog sort and a fixed landing-page section placed after Best seller; updated landing order and Figma gap handling.
- Added checkout price-change confirmation: server-authored quote and total, explicit user confirmation, stale quote invalidation, and atomic quote validation/order creation.
- Hidden review history is retained but no longer blocks a new review by the same author; active uniqueness covers pending/verified only. Public reviews are newest verified first, page size 10, cursor load-more, average across all verified reviews.
- No customer wallet cash-out. Gift-wrap fee must be a positive integer-Toman amount; zero, missing, or invalid disables gift wrap but does not block checkout without it.
- Optional product detail rows are ordered bilingual plain-text label/value pairs with no rich text/HTML.
- Reconciled `.specs/decision-log.md`, feature specs, data model, and handoff; removed stale open-question statements from current specs.

## Round 10 implementation details and Round 11 audit (2026-10-16)

- Added an opaque server-generated short-lived checkout quote/confirmation token to the data-model guidance, bound to the authenticated user, cart lines, prices, checkout settings, and calculated total. Final creation must validate it atomically.
- Added positive gift-wrap fee scenario, explicit product detail row schema, review `verified_at`/partial unique behavior, and removed stale awaiting-owner language in the review spec.
- After resolving the seven Round 10 questions, a further audit identified seven new payment/catalog presentation questions. They are now explicitly tracked under Round 11 in `.specs/decision-log.md` and in `SPECIFICATION_HANDOFF.md`; no agent should silently decide these.

## Round 11 resolution update — 2026-10-16

Resolved the seven Round 11 decisions across `.specs/decision-log.md`, payment/wallet/discount/order specs, catalog/landing specs, `CONTEXT.md`, `AGENTS.md`, ADR-0021, the data model, and the order/payment state-machine contract. Fully wallet-funded orders settle atomically without a gateway. Zarinpal redirects use latest-authority-wins semantics; attempts are marked superseded, and redirect limits/deadlines also apply to wallet top-ups. Pending orders can be directly cancelled by their owner (no approval/request workflow); cancellation/expiry always releases active wallet holds and unused discount reservations, even if a provider outcome is unknown. Uncertain/late results remain in a separate reconciliation queue and cannot auto-reopen/fulfill terminal orders. Default catalog sort is newest; cards use localized From/lowest-price labels; `fa` uses Persian digits/Jalali/`تومان`, `en` uses Western digits/Gregorian/`Toman`. Two new owner questions were identified for Round 12: outcome for merchant-confirmed late wallet top-ups, and disposition of verified payment for terminal expired/cancelled orders.

## Round 11 follow-up — explicit payment semantics — 2026-10-16

Owner approved direct wallet-only settlement when wallet funds cover the full payable total; pending-order cancellation by shopper; release of wallet holds and unused discount reservations on cancellation/expiry even for unknown provider outcomes; latest-authority-wins for Zarinpal; same 15-minute / +10-minute per redirect / maximum-three redirect policy for top-ups; default newest catalog sort; localized From-price card labels; and Persian/Western digit/date/currency formatting by locale. Updated payment, order, wallet, discount, catalog, landing, data model, state-machine, ADR-0021, decision-log, glossary, and agent instructions. Two follow-up payment-reconciliation decisions are open in Round 12: merchant-confirmed late top-up handling and mandatory refund vs explicit fulfillment exception for a late paid gateway receipt on an expired/cancelled order.

Round 11 consistency pass also added `.specs/localization/spec.md`, updated all current docs to distinguish direct cancellation of `pending_payment` from the admin-reviewed cancellation-request workflow for paid/processing orders, and added explicit acceptance scenarios for wallet-only settlement and no-callback expiry. Round 12 now asks for late top-up resolution, terminal-order late-payment disposition, and the scope of admin account hard deletion.

## Round 12 — reconciliation and account-retention decisions resolved (2026-10-16)

- A merchant-confirmed late wallet top-up may be credited exactly once through an immutable wallet-ledger entry linked to the original top-up/user/provider reference, with an atomic audited reconciliation outcome. A mismatch between requested and received amounts is not guessed or silently credited; it requires an explicit audited mismatch resolution.
- A verified gateway payment actually received for an expired/cancelled order does not reopen/fulfill the order. The admin records a completed manual external refund for the actual gateway-received amount. In combined wallet/gateway checkout, the released wallet hold is not reactivated/debited; the reconciliation refund is not general partial-refund capability.
- No customer or admin account hard-delete or soft-delete is supported in v1. Removed `delete-users` from the canonical permission catalog. Non-default accounts can be disabled with session revocation; the default admin cannot be disabled/demoted. Updated admin, profile, authentication, notifications, audit, data-model and handoff docs.
- Round 12's former open-question block is superseded by the resolved decisions in `.specs/decision-log.md`; historical revision notes before this entry describe the state at the time and are not current open questions.

## Round 12 — final reconciliation/account-retention answers incorporated (2026-10-16)

- Merchant-confirmed late wallet top-ups can be credited exactly once after authoritative provider-portal evidence, using an immutable wallet ledger entry linked to the original top-up and an atomic audited reconciliation result. If the received amount differs from the requested amount, it is not silently credited; a new cross-spec question asks for the mismatch outcome.
- A verified gateway payment received for an expired/cancelled order is never fulfilled/reopened. The admin records a manual external refund for the actual amount the gateway received; any wallet hold released on terminal order transition is not reactivated or debited again.
- Account deletion is removed for all actors in v1. The `delete-users` permission is not seeded; non-default accounts can be disabled with session revocation, while all records remain. The default admin cannot be disabled or demoted.

## Round 13 — newly discovered follow-up questions (2026-10-16)

- Added explicit owner questions for provider-confirmed amount mismatches in late top-ups, a distinct second successful gateway charge after an order is paid, checkout quote token TTL, archived product favorites, global size activation against draft/archived perfumes, and who can assign the `super` role. These are recorded in `.specs/decision-log.md`; affected tickets must wait for answers, while independent readiness tasks can proceed.

## Round 13 decisions resolved (2026-10-16)

The owner resolved all six cross-spec questions formerly listed under Round 13. Late top-up amount mismatches now require explicit, audited confirmation of the actual received amount and credit that amount exactly once. A distinct second successful gateway charge is manually returned for the extra amount without settling or fulfilling the original order again. Checkout quotes expire after five minutes and require fresh explicit confirmation after expiry or material changes. Favorites of archived perfumes remain stored and appear as removable, non-linked “No longer listed” rows; archived perfumes are excluded from Suggested while archived and become eligible again on republish. Only published perfumes (including unavailable ones) block global size activation; drafts and archived perfumes do not block activation but must be priced across all enabled sizes before publication/republishing. Only an existing `super` role holder who passes normal authorization checks may grant `super`. Updated decision log, product/payment/wallet/profile/catalog/admin specs, data model, state-machine documentation, and handoff.

Historical revision entries above record the state at the time and may mention questions that were open then. The current `.specs/decision-log.md` and feature specs are authoritative.

## Round 14 — cross-spec behavior decisions (2026-10-16)

- Updated discount reservation semantics, explicitly configured zero delivery-fee semantics, and published-product primary-image integrity behavior.
- Tightened review-average presentation and empty-state acceptance criteria.
- Standardized admin-table pagination to 20 rows per page, with FAQ management as a non-paginated exception.
- Made purchaser verified-phone snapshot immutable per order and the required destination for transactional SMS; updated order/contact schema guidance.
- Updated `.specs/decision-log.md`, relevant feature specs, data model, `AGENTS.md`, and handoff notes.

## Round 15 — UI, notification and checkout decisions resolved (2026-10-16)

- Specified bilingual product descriptions as plain text with preserved line breaks; no rich text/HTML for v1.
- Guest favorite intent now resumes/completes once after successful sign-in if the perfume is still published; guest review entry resumes after sign-in but never auto-submits.
- Made in-system admin notification read/unread state per admin and aligned the data model with a per-admin read table.
- Clarified a single global Iran Post tracking URL; orders store only tracking codes, and shoppers copy them into the external tracking page.
- Specified localized empty states in fixed landing product sections, with the approved FAQ hide-when-empty exception.
- Defined provider-managed SMS templates selected through code-managed event/locale mappings, with at most three tokens per send, covering OTP and required order events. Vendor/template IDs remain deferred.
- Delivery-fee, free-delivery-threshold and gift-wrap-setting edits invalidate outstanding quote tokens; order creation validates current settings and requires renewed confirmation, while existing order snapshots remain immutable.
- Updated `.specs/decision-log.md`, product/profile/review/notification/landing/order/shop-settings/auth specs, data model and its unique indexes, ADR-0022, `.env.example` with locale/event provider-template mapping placeholders, `CONTEXT.md`, `AGENTS.md`, handoff and revision notes.

## Round 16 — additional cross-feature questions discovered (2026-10-16)

- The cross-spec audit identified eight owner decisions affecting mixed-source full refunds, refunds during shipment, availability in ranking outputs, disabling a global bottle size, tracking URL allowlisting, SMS provider token mapping, concurrent wallet top-ups, and OTP format. Added them explicitly to `.specs/decision-log.md` and reflected the pending round in the handoff; do not mark affected implementation tickets ready until answered.

## Round 16 decisions applied

- Replaced the Round 16 open questions with confirmed policies.
- Ordinary refunds are prohibited after shipment/delivery; removed delivered-to-refunded transition.
- Clarified mixed-source full-refund destination, multiple concurrent top-ups, late top-up reconciliation, disabled bottle-size cart behavior, ranking availability, URL-encoded Iran Post tracking links, SMS interface flexibility, and five-digit plaintext-at-rest OTP trade-off.

## Round 16 — payment, availability, tracking, SMS and OTP decisions finalized (2026-10-16)

- Ordinary full refunds are limited to pre-shipment cancelled orders. Post-shipment/delivery damage, loss, replacement or compensation stays out of the app for v1; actual gateway receipts for terminal orders and duplicate charges are separate manually reconciled external-return exceptions.
- Mixed-source ordinary refunds use one destination for the complete order amount. Late top-up mismatches credit only the explicitly confirmed actual amount with evidence; distinct duplicate gateway charges are returned manually without resettlement.
- Published unavailable products can appear in ranking lists; archived products cannot. Disabling a size leaves existing cart lines visible but blocks checkout until removed.
- Iran Post tracking uses one URL prefix/template plus URL-encoded code; basic syntax/scheme validation only, no outbound TLS or availability checks.
- SMS remains provider-agnostic, allowing an external template adapter with up to three tokens or a future in-house rendering adapter. Multiple top-ups may be unresolved independently.
- OTP is five digits and may be plaintext only in the active server-side challenge for the brief v1 lifetime, then cleared; never log, audit, expose to clients, or put it in outbox/telemetry.
- The six additional Round 16 decisions on mixed-source refund behavior, late/duplicate receipt handling, five-minute quote expiry, archived favorites, bottle-size activation and super-role assignment are resolved as reflected in the decision log and specs.

## Round 16 final confirmations (2026-10-16)

- In v1, no ordinary refund or application refund transition is available once an order has shipped or been delivered. Broken/damaged/lost shipment and replacement/compensation cases are handled through support outside the application. Late/duplicate gateway receipts for terminal orders remain reconciliation exceptions and do not change the original order to `refunded`.
- A late top-up mismatch credits only the actual amount explicitly confirmed by an authorized admin with evidence and audit history. Distinct duplicate gateway charges are manually returned without settling the order twice.
- The global Iran Post link is a configured prefix/template plus URL-encoded tracking code; only basic HTTP(S) URL syntax is checked. No outbound TLS/availability probing occurs.
- SMS remains provider-agnostic, with external template adapters limited to three token values and future in-house localized rendering supported behind the same interface.
- OTP is five numeric digits, may be stored plaintext only in the active server-side challenge for its short v1 lifetime, and is cleared on consume/expiry/invalidation. It must never enter logs, audits, notification outbox, telemetry, or client-readable state.

## Round 17 — cross-feature decisions resolved (2026-10-17)

A grilling session worked through the seven Round 17 cross-feature questions that the prior audit had left open, plus one question the owner reopened mid-session. Six of the seven were confirmed as originally proposed: initial seed scope is immutable system/reference data only (bottle sizes, permission catalog, `super` role, default admin — no products/brands/notes/occasions/reviews/FAQs, and delivery fee/threshold/gift-wrap fee stay unconfigured); an already-created `pending_payment` order survives later product-archive/unavailable/size-disable changes and remains payable up to its own deadline; an authorized admin with `manage-order-fulfillment` may correct a paid/processing order's delivery destination/contact before shipment as an audited fulfillment-only override; order lines snapshot localized name/size/price/quantity/subtotal plus the primary-image object key, referenced media is never physically deleted, and a missing referenced image now has a defined fallback (one fixed generic bilingual placeholder); a disabled account's favorites are retained but excluded from the live Suggested count while disabled and become eligible again on re-enable; and disabling an account never hides/changes its already-verified reviews, their contribution to the average, or any Buyer badge.

The seventh question — archived taxonomy assigned to published perfumes — was **not** confirmed as proposed. The owner rejected the archive-based model outright during the session: brand, scent note, and occasion now have no archive state at all. An authorized admin may permanently delete one of these only while zero perfumes reference it; once referenced, it becomes permanent and editable only, never hard-deleted or archived. This reverses every earlier "referenced brands/notes/occasions are archived rather than hard-deleted" statement in this project's specs, decision log, glossary, and data model, all of which have been corrected to match. Gender (`women`/`men`/`both`) and temperature (`cold`/`warm`) were confirmed unaffected: they are fixed code-level enums on the perfume record, not an admin-managed or archivable entity, so there was nothing to change for them.

A background cross-spec sweep during the same session also found that `.specs/products/spec.md` had already encoded the old archive-based taxonomy behavior as binding `MUST`/`MAY` requirements while `.specs/decision-log.md` still listed it as awaiting an owner answer — a documentation-consistency defect on top of the open question itself. That inconsistency is now moot: the spec text has been rewritten to the delete-if-unused model rather than reconciled with the superseded proposal. The same sweep found no other stale "TBD"/unresolved language, no Proposed ADRs, and no dangling spec references; it's noted here only because the rewrite closes it.

Updated `.specs/decision-log.md`, `.specs/products/spec.md`, `.specs/orders/spec.md`, `.specs/catalog-browsing/spec.md`, `.specs/reviews/spec.md`, `.specs/admin-accounts/spec.md`, `.specs/audit-log/spec.md`, `CONTEXT.md`, `docs/architecture/data-model.md`, `docs/architecture/local-development-deployment.md`, and `SPECIFICATION_HANDOFF.md`. No application feature code was changed.
