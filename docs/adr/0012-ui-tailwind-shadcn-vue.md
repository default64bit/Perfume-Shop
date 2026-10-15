# ADR-0012: UI architecture with Tailwind CSS v4 and shadcn-vue

- **Status:** Accepted
- **Date:** 2026-10-15
- **Decision owner:** Product owner

## Context

The Nuxt 4 application uses Tailwind CSS v4 through `@tailwindcss/vite`, shadcn-vue via
`shadcn-nuxt`, and Reka UI primitives. The product owner wants to keep the admin panel's
default shadcn-vue appearance while implementing the evolving Figma design system for the
customer-facing storefront. Figma access is available through the configured MCP. Figma
includes light and dark mode, but the design may still be incomplete in some places.

A single global replacement of shadcn semantic tokens would unintentionally restyle admin
screens. Copying shadcn component logic into custom components would duplicate keyboard,
focus, and accessibility behavior and make upgrades harder.

## Decision

### Styling and token ownership

- Tailwind CSS v4 remains the styling framework and continues to use the Vite integration
  configured in `nuxt.config.ts`.
- The canonical stylesheet is `app/assets/css/tailwind.css` (imported through the existing
  Nuxt alias `~/assets/css/tailwind.css`).
- Use CSS-first Tailwind v4 configuration (`@theme` / `@theme inline`) and CSS custom
  properties. Do not introduce a parallel legacy `tailwind.config.*` token source unless a
  concrete integration requirement makes it necessary and is documented.
- The default shadcn semantic token contract remains the admin visual theme. Figma-derived
  storefront tokens use a separate, clearly named CSS-variable namespace and Tailwind
  aliases. Storefront token import MUST NOT globally replace default shadcn variables.
- Both surfaces support light/dark modes. The admin keeps the default shadcn light/dark
  token values; the storefront uses Figma-derived light/dark tokens. Surface/mode scope must
  also cover dialogs, dropdowns, selects, popovers, and other portal/teleport content.
- Actual token values have one canonical CSS definition. Tailwind aliases reference those
  variables instead of duplicating literal values. Avoid hardcoded hex colors and arbitrary
  one-off styling where a shared token/variant can express the design.

### Component ownership and composition

- `components/ui/` contains shadcn-vue primitives managed by `shadcn-nuxt`. The admin uses
  these primitives directly wherever possible.
- `components/design-system/` contains Figma-aligned reusable storefront wrappers/controls.
  New controls compose existing primitives and MUST NOT copy their interaction logic.
- `components/shop/` contains storefront/domain compositions.
- `components/admin/` contains admin-specific compositions built from default shadcn-vue
  primitives; these do not receive storefront branding by default.
- Use existing class-variance-authority and class-merging patterns for repeated variants.
  A base primitive may change for a genuine accessibility/correctness issue, with an
  explanation and regression verification. Storefront-only styling belongs in wrappers.
- A component showcase page and Storybook are not part of v1. Validate the components on
  real application pages and with the existing test/accessibility workflow.

### Figma workflow

- Figma MCP is the primary source for variables, modes, typography, components and frames.
- Populate `.specs/design-system/component-inventory.md` from live Figma before marking
  the token/component design-system work complete.
- If a required frame/state is missing, use the nearest existing pattern and preserve the
  written spec's behavior. Record material inferred visual choices. Ask when a business
  rule is unclear; do not derive product behavior from pixels.
- Persian RTL and English LTR must be supported throughout storefront controls and layouts.

### Fonts and icons

- Use declared Fontsource dependencies (`@fontsource/inter` and `@fontsource/vazirmatn`)
  only where they match the inspected Figma type styles. Do not assume a font match without
  checking Figma; add/replace font dependencies deliberately if needed.
- Use the project's existing `@tabler/icons-vue` dependency by default. Do not add a
  competing icon package solely because a design references icons; use suitable existing
  icons or Figma-provided assets where appropriate.

## Consequences

### Positive

- Figma token changes do not unexpectedly restyle admin pages.
- Shared primitive behavior is reused instead of duplicated.
- Storefront components can be brand-specific while still benefiting from accessibility
  semantics and upgrades to the base components.
- CSS theme values and Tailwind utilities have a clear ownership model.

### Trade-offs

- Two separate semantic token contracts must be maintained and visually tested.
- Wrapper components require care to forward props, slots, events, focus behavior, and
  attributes correctly.
- Dark-mode and teleported overlay behavior must be tested on both visual surfaces.
- The inventory requires ongoing maintenance as Figma evolves.

## Verification

The decision is considered implemented when:

1. Storefront Figma tokens can be changed without altering the default admin appearance.
2. Storefront and admin both work in light and dark modes, including teleported overlays.
3. New branded controls compose `components/ui/` primitives without copying interaction logic.
4. The component/token inventory maps actual Figma source to code and identifies gaps.
5. Token-based styling and RTL/LTR behavior are covered by appropriate tests and visual review.
6. No standalone showcase/Storybook is added to v1.

## Related documents

- `.specs/constitution.md`, Principle VI and Design System Governance
- `.specs/design-system/spec.md`
- `.specs/design-system/component-architecture.md`
- `.specs/design-system/token-implementation.md`
- `.specs/design-system/component-inventory.md`
- `AGENTS.md`
