# Revision notes

Revision date: 2026-10-15

This revision incorporates the product owner's answers on Iran-only launch, unlimited supply without stock tracking, globally managed bottle sizes, paid admin-configured gift wrapping, manual fulfillment, Drizzle ORM, Vue Query, v1 scope, order deadlines and retries, wallet-first combined payment, active wallet holds after failed gateway attempts, admin-controlled refunds, and cancellation of paid orders before shipping.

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
