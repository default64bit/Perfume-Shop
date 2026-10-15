# Figma token implementation: Tailwind CSS v4

## Scope

Phase: **v1**. This specification defines how the Figma design variables are represented
in the Nuxt/Tailwind codebase. It deliberately does not invent token names or values
before the configured Figma MCP source is inspected.

## Current project facts

- `nuxt.config.ts` imports `~/assets/css/tailwind.css` and registers `@tailwindcss/vite`.
- The dependency manifest uses Tailwind CSS v4. Use CSS-first theme configuration.
- `@fontsource/inter` and `@fontsource/vazirmatn` are currently declared dependencies.
  Inspect Figma typography before deciding which weights/styles to import or whether an
  additional font dependency is genuinely required.
- `@nuxtjs/color-mode` is already configured. Preserve and integrate with the existing
  mode mechanism; do not add a second mode-switching system.

## Token source and ownership

1. Inspect the actual Figma variable collections, variable aliases, modes, typography
   styles, effect styles, layout values, and component properties through Figma MCP.
2. Record source names/paths and code mappings in
   `.specs/design-system/component-inventory.md` (or a concise token section in that
   inventory if useful). Do not fabricate values or claim complete extraction until the
   relevant Figma collections are inspected.
3. Store runtime token values as CSS custom properties in the canonical stylesheet or a
   clearly imported CSS token file. Keep the import graph simple and document any split.
4. Expose those variables as Tailwind utilities through `@theme inline` or the supported
   CSS-first mapping appropriate to Tailwind v4. Theme mappings reference CSS variables;
   they do not copy literal token values.
5. Components consume semantic tokens, not raw Figma variable names or copied literals.
6. If Figma updates a token, review the change, update the CSS mirror and inventory, then
   update affected components. Figma remains the source of truth for visual intent; the
   CSS is the reviewed implementation mirror.

## Surface isolation

- Keep the existing/default shadcn semantic token values for the admin. Do not change
  global `--background`, `--foreground`, `--primary`, `--primary-foreground`, `--border`,
  `--input`, `--ring`, `--radius`, and related shadcn tokens to the storefront palette if
  this would change admin appearance.
- Storefront tokens MUST use a distinct namespace (for example, `--shop-*` CSS variables
  mapped to matching `--color-shop-*` Tailwind aliases). Exact names should reflect the
  actual Figma semantic roles and be recorded in the inventory.
- Scope storefront light/dark values to a root-level surface identifier or an equivalent
  mechanism that works for the full rendered surface. Do not scope them only to a layout
  element if Reka UI dialogs/menus/select popovers are teleported outside that element.
- Do not put storefront token values into the global shadcn semantic token selectors.
- Both modes must be supported. Prefer Figma's actual light/dark variable modes. If a
  token is missing for one mode, infer only a visually consistent value, record it as
  inferred, and seek a product-owner decision if multiple material alternatives exist.
- Keep the root-level active surface and mode consistent between SSR and client routing
  to avoid flashes or a wrongly themed overlay during navigation.

## Token categories to inspect

Populate only categories that exist or are needed by v1. Do not invent an elaborate scale
when Figma does not define one.

- **Color:** semantic page/surface backgrounds, foregrounds, text emphasis, brand/action,
  secondary/muted surfaces, borders, separators, focus/ring, status colors, overlays.
- **Typography:** font family, size scale, weight, line height, letter spacing, and any
  role-specific text styles.
- **Spacing and sizing:** spacing scale, component heights, control padding, content width,
  layout gaps, and relevant max-widths.
- **Shape and elevation:** radius, border widths, shadows/effects, and elevation hierarchy.
- **Breakpoints/layout:** only those evidenced by Figma or needed for its responsive rules.
- **Motion:** duration/easing only where design defines it and accessibility prefers reduced
  motion where relevant.
- **Iconography:** use the repo's existing `@tabler/icons-vue` dependency by default;
  use Figma assets or an approved existing icon only when it fits the visual requirement.
  Do not introduce a competing icon library without an explicit dependency decision.

## Naming rules

- Prefer semantic tokens such as `shop-background`, `shop-surface`, `shop-text`,
  `shop-text-muted`, `shop-action`, `shop-action-foreground`, and `shop-border` where they
  accurately describe Figma roles. These are naming examples, not claims that those exact
  Figma variables exist.
- Use paired foreground tokens for colored surfaces when the design requires them.
- Separate palette/raw scales from semantic tokens only if Figma actually provides both
  layers or multiple components need a meaningful alias layer.
- Avoid names tied to one specific component when the value serves a cross-component role.
- The CSS variable is the sole literal value source. Tailwind aliases map to it; Vue files
  and component CSS reference the alias/token instead of repeating the value.

## Fonts

- Map Figma text styles to the appropriate declared font files and weights.
- Load only font families/weights actually needed; avoid downloading the entire font family
  when the design uses a subset.
- Apply storefront fonts through storefront tokens/classes so they do not accidentally
  replace the admin's default typography.
- Apply Persian and English typography consistently with RTL/LTR. Verify mixed-script
  content, numbers, punctuation, form inputs, and long titles.
- If Figma typography conflicts with the currently declared Inter/Vazirmatn fonts, document
  the discrepancy and update dependencies intentionally rather than silently substituting.

## Tailwind v4 configuration rules

- Use `@import "tailwindcss"` and the currently configured Vite plugin as the project setup
  expects, maintaining the existing CSS entry unless implementation inspection proves a
  change is required.
- Define utilities through Tailwind v4 `@theme` / `@theme inline` namespaces. For dynamic
  surface/mode values, theme aliases should reference semantic CSS variables so the same
  utility resolves based on the active scope.
- Do not add a legacy `tailwind.config.ts/js` merely to store the same design tokens. If a
  plugin or feature genuinely requires a JS config, document why and keep token ownership in
  one place.
- Prefer semantic utilities over arbitrary values. A rare one-off value is acceptable
  only where Figma really specifies it and no reasonable shared token/variant applies; if
  that value becomes reusable, promote it to the token system.
- Do not use hardcoded hex colors in Vue templates, script logic, or component-local CSS.

## Verification scenarios

### Scenario: Storefront color token is updated

- **WHEN** a color changes in Figma and the token update is approved/reviewed
- **THEN** the mapped storefront variable updates and all components using that token
  change consistently, while the admin's default shadcn appearance remains unchanged

### Scenario: Runtime mode changes

- **WHEN** light/dark mode changes on a storefront or admin route
- **THEN** the corresponding surface's token values change and teleported overlay content
  follows that surface without leaking variables into the other surface

### Scenario: Typography token is used

- **WHEN** a component needs a Figma typography role
- **THEN** it uses the mapped font/token utility rather than repeating font name, size,
  weight, and line-height declarations inline

### Scenario: No exact component frame exists

- **WHEN** an implementation needs a token or state not explicitly drawn in Figma
- **THEN** the agent follows a nearby documented pattern, records material inferred values,
  and does not block specified product behavior
