# Design system and Figma implementation

## Scope

Phase: **v1**. Implementing the storefront design system, keeping the admin on the
standard shadcn-vue visual system, and completing required UI states are all v1 work.
A dedicated component showcase or Storybook is **out of scope**.

## Goal

Translate the live Figma design system into a maintainable Tailwind CSS v4 token layer
and reusable Vue components. Figma may be incomplete or occasionally inconsistent
with written specifications. Agents must preserve the design language, complete
missing visual states, and never infer product behavior from visuals alone.

## Authority and surfaces

### Behavioral authority

- `.specs/` and the constitution govern product behavior, routes, permissions,
  validation, calculations, data displayed, and acceptance criteria.
- Figma governs visual direction: tokens, typography, color, spacing, radius, borders,
  elevation, component appearance, density, layouts, iconography, imagery, responsive
  composition, and visual interaction treatment.
- Existing implementation is evidence of current behavior, not authority when it
  conflicts with an accepted spec.
- Record a material Figma/spec conflict in `.specs/decision-log.md` or the implementation
  handoff. Do not silently change written behavior to match a mockup.

### Visual surface A: admin

- The admin uses shadcn-vue's existing/default appearance and `components/ui/` primitives
  directly wherever they meet requirements.
- Figma storefront token import MUST NOT replace the default shadcn semantic token values
  or globally restyle admin pages.
- Admin-specific compositions may live in `components/admin/`, but they should be built
  from existing shadcn primitives and preserve the established admin appearance.
- Admin light/dark rendering follows the project's existing color-mode behavior and the
  corresponding default shadcn theme variables.

### Visual surface B: storefront

- The storefront follows Figma's branded design system for both light and dark modes.
- Storefront colors and other branded values use an isolated, clearly named token
  namespace rather than replacing global shadcn semantic tokens.
- New brand-specific components live in `components/design-system/`; perfume-shop/domain
  compositions live in `components/shop/`.
- Brand wrappers compose the base primitives. They MUST NOT duplicate keyboard handling,
  focus management, state transitions, or ARIA logic supplied by shadcn-vue/Reka UI.

The theme boundary must also cover portal/teleport content such as dialogs, selects,
menus, and popovers so overlays match the active surface and color mode. The exact
root-scoping mechanism is an implementation detail, but it must work during SSR and
client-side route changes without a visible theme flash or cross-surface leakage.

## Figma access and inventory

Figma MCP is configured for this project and is the primary design-inspection path.
Before implementation, agents MUST inspect the live Figma file, including relevant
variable collections/modes, text styles, components/component properties, and relevant
frames. If the MCP connection is temporarily unavailable, state that limitation and
use an owner-approved export/Dev Mode source; never claim a frame or token was inspected
when it was not.

The initial implementation task MUST populate `.specs/design-system/component-inventory.md`
from the actual Figma file. The inventory must map each relevant reusable Figma component
and meaningful variant/state to its intended surface, code location, theme coverage,
responsive requirements, and implementation/verification status. Do not fabricate token
values or component names from assumptions.

## Requirements

### Requirement: Separate token contracts

The project MUST preserve shadcn's default semantic token contract for the admin while
adding the Figma-derived storefront tokens in an isolated namespace. The canonical value
for each token MUST be defined once in CSS custom properties. Tailwind theme entries MUST
reference those properties rather than duplicate their literal values.

#### Scenario: Figma tokens are imported

- **WHEN** storefront tokens are added or updated
- **THEN** the storefront receives the Figma values while admin pages using default
  shadcn tokens retain their existing appearance

### Requirement: Use Tailwind CSS v4 CSS-first theme configuration

Use the CSS file referenced by `nuxt.config.ts` (`app/assets/css/tailwind.css` in the
repository layout) as the canonical Tailwind/theme entry. Use Tailwind v4 `@theme` or
`@theme inline` mappings as appropriate. Do not add a competing legacy `tailwind.config.*`
for the same tokens unless a concrete integration requirement makes it necessary and the
reason is recorded.

#### Scenario: A component needs a design token

- **WHEN** an agent applies a Figma-defined color, radius, typography, spacing, border,
  elevation, or other design token
- **THEN** the component uses the shared token/utility rather than repeating the raw
  value in a Vue component or a one-off stylesheet

### Requirement: Light and dark modes

Both visual surfaces MUST continue to work in light and dark modes. The admin uses its
existing/default shadcn light/dark token values; the storefront uses Figma's corresponding
mode-specific tokens. Storefront variables MUST NOT overwrite admin variables. If Figma's
dark-mode coverage is incomplete, agents must complete it from nearby design patterns,
record inferred values in the inventory/handoff, and ask for a product-owner decision if
multiple materially different visual directions are plausible.

#### Scenario: Color mode changes

- **WHEN** the configured color mode changes
- **THEN** both the active page and any teleported overlays use the correct surface-specific
  light/dark tokens without leaking brand colors into the admin

### Requirement: Compose, do not duplicate, component behavior

Use shadcn-vue/Reka UI primitives for interactive behavior where suitable. Build new
storefront visual components by composition/wrapping and reusable variants. Preserve the
base primitive's relevant props, attributes, events, slots, disabled state, keyboard
behavior, focus styles, and accessibility semantics. Use the project's existing variant
and class-merging conventions (including `class-variance-authority` where appropriate).

#### Scenario: A branded control is created

- **WHEN** a Figma component is a visual variation of an existing shadcn control
- **THEN** the implementation composes the existing primitive, expresses repeated visual
  choices through tokens/variants, and does not copy its interaction logic into another
  component

### Requirement: No avoidable hardcoded design values

Vue components MUST NOT hardcode hex colors. Agents MUST avoid arbitrary one-off style
values when a shared token or variant can express the requirement. If an actual Figma
value is unique and cannot reasonably be represented by an existing token, add it to the
canonical token layer or document a narrowly scoped exception; do not scatter the value
across components.

#### Scenario: Repeated visual value appears

- **WHEN** the same visual value or semantic role appears in multiple places
- **THEN** it is represented by one shared token or reusable variant and consumed by all
  relevant components

### Requirement: Complete missing designs without changing behavior

For any required page, component variant, or state missing in Figma, agents MUST:

1. Inspect the closest relevant Figma frame/component and existing code counterpart.
2. Reuse its design tokens, spacing, typography, component shape, and interaction style.
3. Preserve the written feature spec's behavior and validation.
4. Complete applicable loading, empty, error, validation, disabled, confirmation, success,
   responsive, and dark-mode states.
5. Record material visual assumptions or unresolved conflicts in the inventory/handoff.

#### Scenario: A required state is not designed

- **WHEN** a written spec requires a state with no dedicated Figma frame
- **THEN** the state is implemented using the nearest established pattern and verified
  against the feature spec; the missing mockup does not remove the requirement

### Requirement: Responsive and bidirectional layouts

The UI MUST be mobile-first and support configured Persian RTL and English LTR locales.
Layout, alignment, directional icons/affordances, overflow, and interaction placement
must respond appropriately to locale direction rather than merely translating strings.

#### Scenario: User switches locale

- **WHEN** a user changes between Persian and English
- **THEN** the layout and directional treatment adapt to RTL/LTR without breaking the
  established visual system

### Requirement: Review Figma updates

Changes to shared tokens, typography, component variants, or recurring visual patterns
MUST be recorded in the inventory and the relevant specification before broad roll-out.
Routine page-level implementation may reuse existing tokens without a constitution
amendment. Product-owner approval is required for behavior changes, not for every
straightforward visual completion consistent with existing patterns.

## Verification criteria

- The inventory covers the reusable Figma components/variants needed by v1; unimplemented
  and blocked items are explicit rather than silently omitted.
- Admin screens that use `components/ui/` retain the default shadcn appearance after the
  storefront token implementation.
- Storefront tokens visibly match relevant Figma references in light and dark modes.
- Dialogs, menus, selects, and popovers match their active surface and mode, including
  teleported content.
- No avoidable hardcoded hex colors or duplicated primitive interaction logic appear in
  the new branded components.
- Core flows remain usable in RTL and LTR and at narrow/mobile and desktop widths.
- Keyboard navigation, visible focus, accessible names/states, and relevant axe checks
  continue to pass.
- No showcase page or Storybook dependency is added as part of this v1 scope.

## Implementation sequence

1. Inspect Figma via MCP and populate the component/token inventory.
2. Map and implement token variables and Tailwind v4 aliases, including both color modes.
3. Build or adapt the core branded controls in `components/design-system/` from the base
   primitives; validate them in real storefront pages rather than a separate showcase.
4. Implement remaining reusable components needed by v1, as scoped feature work requires.
5. Compare implemented screens with the relevant Figma frames and verify behavior,
   responsiveness, accessibility, dark mode, and RTL/LTR.

## Related specs

- `.specs/design-system/component-architecture.md`
- `.specs/design-system/token-implementation.md`
- `.specs/design-system/component-inventory.md`
- `docs/adr/0012-ui-tailwind-shadcn-vue.md`
