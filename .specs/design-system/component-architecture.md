# Design-system component architecture

## Scope

Phase: **v1**. This specification defines component boundaries and reuse policy for the
admin and storefront visual surfaces. It does not define individual product behavior;
feature specs remain authoritative for that.

## Target directory layout

Use the following organization under Nuxt's `app/components/` directory:

```text
app/components/
├── ui/                 # shadcn-vue primitives; default appearance used by admin
├── design-system/      # Figma-aligned storefront design-system components/wrappers
├── admin/              # admin-specific compositions built from ui/ primitives
└── shop/               # storefront/domain compositions built from design-system/ + ui/
```

Feature subdirectories may be used inside `admin/` and `shop/` when that improves
organization. Do not create empty abstractions just to fill the directory tree.

## Layer responsibilities

### `components/ui/` — primitive layer

- Contains shadcn-vue components generated/managed by `shadcn-nuxt` and backed by Reka UI
  where applicable.
- Preserve the existing shadcn default visual contract for admin use.
- Use these components directly in admin screens unless an admin-specific composition
  materially improves reuse or meets a documented requirement.
- Do not create copies of a primitive under another name to obtain a different style.
- A shared base primitive may be changed for a real accessibility/correctness/API issue,
  but a change must include a reason, regression tests where possible, and a review of
  impact on both surfaces. Storefront-only appearance changes do not belong in the base.

### `components/design-system/` — Figma-aligned reusable visual layer

- Holds storefront visual wrappers and reusable controls that map to Figma components.
- Compose `components/ui/` primitives instead of reproducing their internals.
- Expose a deliberate, typed Vue props/slots API; forward the base component behavior,
  accessibility attributes, relevant events, disabled/busy state, and keyboard semantics.
- Prefer variants for repeated visual dimensions, using the repository's existing
  `class-variance-authority` and class-merging conventions where appropriate.
- Consume shared storefront tokens from `.specs/design-system/token-implementation.md`.
- Keep domain rules out of purely visual components. Domain interactions are owned by
  feature composables/services and `components/shop/` compositions as appropriate.

### `components/shop/` — storefront/domain compositions

- Contains user-facing compositions such as perfume cards, size/price presentations,
  catalog filters, and purchase flows.
- Compose the design-system components and suitable shadcn primitives.
- Follow the specific feature spec for behavior; do not put business rules into generic
  design-system controls.

### Shared switches

`LanguageSwitch.vue` and `AppearanceSwitch.vue` are single shared components built from
`components/ui/` primitives and styled only with bridged semantic tokens. They take a `variant`
(`header`, `mobile-bar`, `admin`) that changes only size and spacing, and are used by the
storefront header, the mobile top bar and the admin top bar. They are not copied into
`design-system/` or `admin/`. Their logic lives in `useLocaleSwitch()` and `useAppearance()`.

### `components/admin/` — admin compositions

- Contains admin-specific compositions such as product editing forms, admin table
  wrappers, and order-status controls.
- Compose default shadcn-vue primitives from `components/ui/`.
- Do not apply the storefront Figma palette or storefront-only branded wrappers by default.
- An admin-specific visual change must be supported by an admin requirement or explicit
  design decision, not caused indirectly by changing global storefront tokens.

## API and styling conventions

- Wrapper components should remain thin. Their reason to exist should be a repeated
  visual variant, additional composition, or stable product-level API—not just renaming a
  primitive for a single use.
- Preserve relevant primitive props, slots, emits/events, refs/focus behavior, attributes,
  and form semantics. Use Vue's composition/forwarding mechanisms intentionally; do not
  assume inheriting a component in the class-based sense is supported.
- Use semantic variant names such as `primary`, `secondary`, `subtle`, `destructive`,
  `size`, and state names only when they match the actual Figma/design intent. Do not
  multiply variants for one-off screens.
- Use tokens and variants instead of hardcoded hex colors or repeated arbitrary values.
  Do not add a new utility/library for class merging or variants without checking the
  dependencies and existing helper first.
- Prefer component props/variants over `!important`, deeply targeted selectors, or global
  overrides of `components/ui/` classes.
- Keep design-system components presentation-focused and test them through real v1 pages
  and component tests. A standalone showcase or Storybook is not in scope for v1.

## Accessibility and behavior

- Keep Reka UI/shadcn keyboard interactions, focus trapping/restoration, form labels,
  disabled states, semantic roles, and accessible announcements.
- Any custom interaction not covered by a base primitive requires explicit behavior and
  accessibility tests in its feature spec.
- For controls rendered through portals, ensure visual tokens and light/dark mode match
  the active surface.
- Test both RTL and LTR where direction affects component placement or behavior.

## Acceptance scenarios

### Scenario: Admin uses a standard control

- **GIVEN** an admin page needs a button, input, select, dialog, table, or other supported
  control
- **WHEN** the control is implemented
- **THEN** it uses the default `components/ui/` primitive unless a documented requirement
  calls for an admin-specific composition
- **AND** the control retains the default shadcn theme regardless of storefront tokens

### Scenario: Storefront needs a branded version of a base control

- **GIVEN** a Figma component is a visual variation of a shadcn-vue primitive
- **WHEN** it is implemented
- **THEN** a component in `components/design-system/` composes the base primitive and
  uses shared tokens/variants without copying the primitive's interaction logic

### Scenario: A domain feature uses a branded control

- **GIVEN** a storefront feature requires a branded control
- **WHEN** the page is implemented
- **THEN** the feature composition belongs in `components/shop/` and behavior remains
  governed by the relevant feature spec

### Scenario: A base primitive needs a global fix

- **GIVEN** a real accessibility or correctness defect affects the base primitive
- **WHEN** an agent proposes changing `components/ui/`
- **THEN** it documents the reason, tests the fix, and checks that the admin default and
  storefront wrappers are not unintentionally regressed
