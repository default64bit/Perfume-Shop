# Figma token implementation: Tailwind CSS v4

## Scope

Phase: **v1**. This specification defines how the Figma design variables are represented
in the Nuxt/Tailwind codebase. The Figma `Shop` collection was inspected on 2026-10-17; the
resulting names and mapping are recorded in `.specs/design-system/component-inventory.md`
and the "Storefront shell implementation decisions" section below. Do not invent tokens
beyond those recorded.

## Current project facts

- `nuxt.config.ts` imports `~/assets/css/tailwind.css` and registers `@tailwindcss/vite`.
- The dependency manifest uses Tailwind CSS v4. Use CSS-first theme configuration.
- `@fontsource/inter` and `@fontsource/vazirmatn` are declared dependencies and are used
  self-hosted (see Fonts); no third-party font host is used.
- `@nuxtjs/color-mode` is already configured and is the **only** light/dark mechanism for both
  surfaces. Do not add a second mode-switching system (the `screen-preferences` cookie
  appearance path, `data-appearance` and the `useHead` class in `app.vue` are removed).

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

## Storefront shell implementation decisions

These record the surface/theme decisions of the storefront-shell effort (to be restated in
ADR-0024, which supplements ADR-0012).

### Light/dark

`@nuxtjs/color-mode` injects one static inline script in `<head>` that reads `localStorage` and
sets the `dark` class on `<html>` before first paint. Config: `classSuffix: ''`, storage
`localStorage` (no cookie), first-visit preference `system`. The output never varies per visitor,
so it is correct on shared-cached HTML; the CSP allows it by hash. The preference is shared by
both surfaces and the switch is two-state (an explicit light/dark choice; `system` is only the
unset default). `html { color-scheme }` follows the mode.

### Surface selector

`<html data-surface="storefront|admin">` is derived from the URL by one pure function
`surfaceForPath(path)` (strip the locale prefix; first segment `admin` is admin, otherwise
storefront) and emitted through `useHead` in `app.vue`. Without the attribute the CSS falls back
to the admin shadcn contract. Moving between surfaces is a full page load. `error.vue` always
forces `data-surface="storefront"`.

### `--shop-*` layer

- Defined once: light values under `html[data-surface="storefront"]`, dark under
  `html[data-surface="storefront"].dark`. Admin values stay at `:root` and `.dark`, untouched.
- 17 colors as `--shop-<kebab-name>` with Figma's hex literals; the four pure aliases
  (`popover`, `popover-foreground`, `card-foreground`, `secondary-foreground`) are `var()`
  references. Tailwind maps `--color-shop-*` through `@theme inline`.
- Radii `--shop-radius-card/panel/pill` (16/28/999) mapped as `--radius-shop-*`; spacing
  `--spacing-shop-page` (64). `space/2|3|4` are intentionally not imported.
- Promoted hard-coded values: shadows `--shop-shadow-sm/md/lg/xl` and `--shop-scrim`.
- Inferred: `--shop-ring` = `ink` in both modes (2 px ring, 2 px offset in `bg`). Hover and
  pressed use the nearest existing token without a new hue.

### Scoped bridge (amends "Surface isolation")

One block under `html[data-surface="storefront"]` re-points a short list of shadcn semantic color
variables (`--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--muted`,
`--border`, `--ring`, and the paired foregrounds) at the `--shop-*` tokens, so unwrapped `ui/`
primitives, every body portal and the Toaster render in storefront colors without wrapper work.
This is a scoped override, not a global one: the admin values at `:root` and `.dark` are
unchanged and `--radius` and fonts are not bridged. The rule "do not put storefront token values
into the global shadcn semantic token selectors" still holds; the bridge is selector-scoped to
`data-surface="storefront"`. Wrappers still use `shop-*` utilities for Figma-specific roles
(`inverse`, `soft`, `line`).

### Fonts

Remove the Google Fonts `@import`; self-host Fontsource packages. Inter 400/500/600 (Latin
subset) and Vazirmatn 400/500/600 (Arabic subset); no 700 (Figma uses none). Vazirmatn for `fa`
is owner-confirmed. `--shop-font-sans` follows the document language (`:lang(fa)` Vazirmatn then
Inter; `:lang(en)` Inter), `font-display: swap`, and a `<link rel="preload">` for the active
language's regular weight. The admin keeps the default shadcn/Tailwind sans stack for Latin and
falls back to Vazirmatn for Persian; the current global `--font-sans` leak into the admin is
removed. The existing `app/assets/css/theme-shop.css` approach (overriding global shadcn names under
`.theme-shop`, with dark values that drift from Figma) is replaced by this layer.

### Inert shadcn-vue variants

Copy the nine upstream `@custom-variant` blocks (`data-open`, `data-closed`, `data-checked`,
`data-unchecked`, `data-selected`, `data-disabled`, `data-active`, `data-horizontal`,
`data-vertical`, from `shadcn-vue` `dist/tailwind.css`) into `app/assets/css/tailwind.css` with a
comment naming the upstream file, so primitive animation variants work. Set `components.json`
`"rtl": true` before adding any primitive.

### Toaster

One `<Toaster>` in `app.vue` for both surfaces, `theme` from the resolved color-mode value,
`dir` as today, `rich-colors` removed. Surface looks are scoped by `[data-surface]`: the
storefront gets the Figma toast (surface fill, 5 px side bar in `success`/`warning`/`info`/
`destructive`), the admin keeps stock Sonner.

### Additional scenarios

#### Scenario: Cached HTML and dark mode

- **WHEN** a visitor with a stored dark preference loads a shared-cached storefront page
- **THEN** the page paints dark before first paint using the static inline script, and the HTML bytes are the same as for any other visitor

#### Scenario: Portal on the storefront

- **WHEN** a dialog, dropdown or toast opens on a storefront route
- **THEN** it renders in storefront colors in the active mode without a wrapper, and the same primitive on `/admin` renders in default shadcn colors

#### Scenario: Navigation across surfaces

- **WHEN** a user follows "Admin panel" or "Back to shop"
- **THEN** a full page load occurs and no frame mixes tokens from both surfaces

### Open design item (not changed)

Figma's `line` border measures 1.17:1 (light) and 1.38:1 (dark) against `bg`, below WCAG 1.4.11
for input boundaries. It is kept as drawn and listed in the component inventory for the
owner's decision.

## Admin status tokens (Orders effort, wayfinder map GitHub #213)

Default shadcn has no status palette, so the admin order and payment badges
(`.specs/admin-orders/spec.md`, "Status badges") add one, admin-scoped:

- Defined once as CSS variables on the admin surface, with light values at `:root` and dark
  values at `.dark` next to the stock shadcn tokens, and mapped through `@theme inline`
  (for example `--status-paid`, `--status-paid-foreground`). They never reuse or override
  storefront `--shop-*` tokens and never change a stock shadcn variable (ADR-0012, ADR-0024).
- Roles: `pending` (amber), `paid` (blue), `processing` (violet), `shipped` (sky),
  `delivered` (green), `cancelled` (red), `expired` (grey), `refunded` (teal); attempt badges
  reuse `delivered` (succeeded), `cancelled` (failed), `pending` (redirected/waiting) and the
  stock muted tokens (superseded).
- Each badge pairs the colour with a lucide icon, so state never depends on colour alone.
- Exact values are tuned in implementation to WCAG AA text contrast in both modes and recorded
  here when chosen.

### Chosen values (Orders effort slice 10)

Each role is a tinted background `--status-<role>` and its text `--status-<role>-foreground`, mapped to
`bg-status-<role>` / `text-status-<role>-foreground` in `app/assets/css/tailwind.css` (`:root` for light,
`.dark` for dark). Light: background `oklch(0.95 0.04 H)`, text `oklch(0.4 0.13 H)`; dark: background
`oklch(0.3 0.06 H)`, text `oklch(0.88 0.09 H)`; `expired` is the same lightness pair at chroma 0.
Contrast of every pair is 6.9:1 to 9.6:1 (computed from the OKLCH values; axe checks the rendered badges).

| Role | Hue H | Badge icon (lucide) |
| --- | --- | --- |
| `pending` (amber) | 80 | `clock` |
| `paid` (blue) | 255 | `circle-check` |
| `processing` (violet) | 300 | `package` |
| `shipped` (sky) | 225 | `truck` |
| `delivered` (green) | 150 | `package-check` |
| `cancelled` (red) | 25 | `circle-x` |
| `expired` (grey) | n/a (chroma 0) | `hourglass` |
| `refunded` (teal) | 190 | `undo-2` |

Payment attempt badges (succeeded, failed, redirected, superseded) reuse these roles as listed above; the
order list and detail build on the shared `AdminOrderStateBadge`.
