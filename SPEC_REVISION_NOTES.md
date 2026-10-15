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
