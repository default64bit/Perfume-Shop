# ADR-0012: UI with Tailwind CSS and shadcn-vue

- **Status:** Proposed
- **Date:** 2026-10-15

## Decision

- Styling: Tailwind CSS (current major) configured through Nuxt's Vite integration. Design tokens (colors, radius, spacing) are CSS variables in `app/assets/css/main.css`.
- Components: shadcn-vue primitives generated into `app/components/ui/`. We own that code; treat it as vendored, modify deliberately, and do not hand-edit without a note.
- Feature components compose primitives; no styling logic duplicated across features. Use `cva` variants for repeated patterns, `cn()` for class merging.
- Accessibility: use the primitives' keyboard and ARIA behavior; every interactive element reachable by keyboard; images have alt text; visible focus styles. Check pages with axe in E2E (ADR-0017).
- Icons: one icon set via Nuxt Icon (Iconify) to keep the bundle lean.
- Dark mode via `@nuxtjs/color-mode`.
- Fonts: use the declared Fontsource packages (`@fontsource/inter` and `@fontsource/vazirmatn`) unless a separate decision adds `@nuxt/fonts`.
- Images: use `@nuxt/image` for responsive image delivery; add it to `package.json` and the lockfile before importing it because it is not in the current manifest.

## Alternatives considered

- Nuxt UI: excellent and batteries-included. Choose it instead if less design control is acceptable; supersede this ADR if switching.

## Consequences

- Positive: full control over components, small runtime, good accessibility base.
- Negative: we maintain the generated components; upgrades are manual via the CLI diff.
