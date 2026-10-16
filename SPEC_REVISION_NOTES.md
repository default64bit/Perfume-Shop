# Revision notes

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
