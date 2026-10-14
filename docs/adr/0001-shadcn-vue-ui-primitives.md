---
status: accepted
---

# shadcn-vue is the only UI primitive layer

Interactive UI must come from shadcn-vue under `app/components/ui` (via `shadcn-nuxt` / Reka UI), restyled through design tokens—not one-off custom controls. Prefer installing or adapting a registry component, then modify tokens and slots to match Figma. If the needed control is not in the shadcn list, compose it from existing shadcn primitives (Button, Card, Dialog, Drawer, Input, Select, Popover, etc.) instead of inventing a parallel component system. Aligns with constitution Principles VI and XIII.

## Consequences

- New interactive widgets land under `app/components/ui` or as shop composites that wrap those primitives.
- Hand-rolled `<button>`, `<select>`, or custom modal/drawer shells are rejected in review unless no shadcn path exists and composition is documented.
