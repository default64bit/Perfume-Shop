# Figma-to-code component and token inventory

## Purpose and status

Phase: **v1**. This is a living coverage register, not a replacement for the Figma file
or the design-system specifications. The initial inventory must be populated by an agent
with access to the configured Figma MCP. The ZIP used to prepare these specifications did
not contain Figma variable values or frame exports; therefore this file intentionally does
not fabricate a list of actual Figma components/tokens.

**Initial status: Not yet inventoried from live Figma.** Do not mark design-system setup
complete until the live file has been inspected and the tables below populated.

## Inspection procedure

1. Inspect Figma pages/sections, variables and collections, light/dark modes, typography,
   reusable components, component properties/variants, key prototypes, and representative
   mobile/desktop frames via Figma MCP.
2. Capture the stable Figma page/component/variable name or link where possible. Avoid
   relying on a screenshot without identifying its owning frame/component.
3. Identify the intended surface: `admin-default`, `storefront`, or `shared-behavior-only`.
   By default, the branded Figma system applies to the storefront; admin styling remains
   the default shadcn-vue system.
4. Map each reusable Figma component to an existing or planned code component. Components
   do not need a 1:1 Vue wrapper if an existing primitive/variant already matches.
5. Record each materially distinct visual variant and required state, including dark mode,
   RTL/LTR, mobile/desktop, disabled/loading/error/empty states where applicable.
6. Mark a row `verified` only after implementation is checked against the source and the
   acceptance criteria; merely creating a component is not verification.

## Component inventory

Add one row per reusable component or materially distinct component family. Use stable
Figma names from the live file. Split rows if variants have different behavior, theme
coverage, or code mapping.

| Figma page/component      | Surface | Variants/states to cover | Responsive / RTL / dark requirements | Intended Vue path | Status          | Gaps / source reference                     |
| ------------------------- | ------- | ------------------------ | ------------------------------------ | ----------------- | --------------- | ------------------------------------------- |
| _Populate from Figma MCP_ | —       | —                        | —                                    | —                 | not-inventoried | Do not replace with guessed component names |

Suggested status values: `discovered`, `mapped`, `in-progress`, `verified`, `blocked`,
`not-applicable`. Record the reason when a row is blocked or not applicable.

## Token mapping inventory

Add one row for each actual Figma token or semantic token family used by v1. Preserve Figma
names and mode context; do not write a copied value in this table when the CSS source is
already linked. The canonical literal values belong in the CSS token file.

| Figma collection / variable | Figma mode | Semantic meaning | CSS custom property | Tailwind v4 utility/alias | Used by | Status / notes  |
| --------------------------- | ---------- | ---------------- | ------------------- | ------------------------- | ------- | --------------- |
| _Populate from Figma MCP_   | —          | —                | —                   | —                         | —       | not-inventoried |

## Explicit comparison checklist

The inventory is complete for a first pass only after these topics have been inspected and
marked `verified`, `not-applicable` with a reason, or `blocked` with an owner/action:

- [ ] Figma pages and the frames representing the v1 storefront surfaces.
- [ ] Variable collections, semantic aliases, and available light/dark modes.
- [ ] Color roles, foreground/background contrast pairs, status colors, and focus treatment.
- [ ] Typography families, styles, weights, line heights, and language/direction needs.
- [ ] Spacing, layout widths, control dimensions, breakpoints, border/radius and elevation.
- [ ] Reusable Figma components, properties, variants, and interactive states.
- [ ] Navigation, forms, buttons, inputs, selects, dialogs, popovers, tables where relevant.
- [ ] Storefront-specific perfume/catalog/cart/checkout components present in v1 designs.
- [ ] Required UI states that have no corresponding Figma frame.
- [ ] Mobile and desktop behavior, Persian RTL and English LTR.
- [ ] Admin components are mapped to default shadcn-vue primitives, not the storefront theme.
- [ ] Light/dark coverage is checked separately for storefront and admin surfaces.
- [ ] Portal/teleport-rendered content is considered for theme scoping.

## Resolving missing or conflicting designs

- Written behavioral specs outrank Figma for behavior and acceptance criteria.
- Existing Figma tokens/patterns outrank personal styling preferences for visual choices.
- A missing frame is not a reason to omit a required feature or state.
- Where the visual choice is straightforward, infer from the closest established pattern and
  record the source reference. Where multiple materially different directions are plausible,
  ask the product owner instead of presenting one option as an approved design.
- Any inferred dark-mode token must be clearly marked as inferred until confirmed against
  Figma or approved. Never state that a value came from Figma unless it did.
