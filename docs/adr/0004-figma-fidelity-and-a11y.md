---
status: accepted
---

# Implemented UI must match Figma and meet a11y bar

Storefront visuals are accepted against Figma (Components `33:12`, Landing `9:2`, and later frames as they are adopted). Layout, spacing, type, and interactive states should match the design within normal responsive derivation—not a loose reinterpretation. Accessibility is a ship requirement: use shadcn/Reka semantics, meaningful labels, keyboard reachability, focus visibility, and `@nuxt/a11y` / axe-level checks on new sections. Aligns with constitution Principles VI and VIII.

## Consequences

- Review compares UI to the relevant Figma node, not only to “looks fine.”
- a11y regressions (missing names, trapped focus, non-contrast text) block merge the same way visual mismatches do.
