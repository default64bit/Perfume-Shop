# Spec Delta

## Purpose

Defines how the admin panel is built without its own Figma file: shared design tokens, shadcn-vue, and stock primitives when undesigned.

## ADDED Requirements

### Requirement: Admin panel uses the imported design tokens

The admin panel MUST use the same Tailwind and shadcn-vue tokens imported from the Figma design system as the public shop. Admin screens MUST NOT introduce a separate color or radius palette.

#### Scenario: Admin screen is rendered

- **WHEN** an admin opens any admin panel page
- **THEN** colors, radii, and type tokens come from the imported design-system tokens

### Requirement: Admin UI is built with shadcn-vue

Admin interactive controls MUST use shadcn-vue components. Layout MAY be functional (tables, forms, side navigation) without matching a Figma admin frame.

#### Scenario: Admin uses a form control

- **WHEN** an admin interacts with a form control in the admin panel
- **THEN** that control is a shadcn-vue component (or a composition of shadcn-vue components)

### Requirement: Undesigned admin-only controls use stock shadcn-vue

When an admin panel control is not used on the public shop and has no specific Figma design, the control MUST use the stock shadcn-vue appearance under the imported tokens, without inventing a custom visual design.

#### Scenario: Admin-only control has no Figma design

- **WHEN** the admin panel needs a control that does not appear on the public shop and has no Figma component
- **THEN** the stock shadcn-vue component is used as-is under the shared tokens

### Requirement: Admin panel is responsive

Admin panel layouts MUST work on narrow viewports. Base styles MUST target the smallest breakpoint first.

#### Scenario: Admin opens the panel on a narrow viewport

- **WHEN** an admin opens the admin panel on a mobile-width viewport
- **THEN** the panel remains usable without horizontal clipping of primary actions
