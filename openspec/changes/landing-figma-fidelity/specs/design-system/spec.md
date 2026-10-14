# Spec Delta

## ADDED Requirements

### Requirement: Storefront shadcn set includes Card Select Popover Drawer

The storefront MUST provide shadcn-vue (Reka UI) primitives for at least: **Button**, **Input**, **Label**, **Select**, **Checkbox**, **Dialog**, **Popover**, **Drawer**, **Card**, **Accordion**, and **Badge**. Forms and field patterns on public pages MUST compose **Input**, **Label**, **Select**, and **Checkbox** rather than native uncontrolled controls when an equivalent primitive exists.

#### Scenario: Missing primitive is needed for a Figma pattern

- **WHEN** a Figma storefront pattern requires Card, Select, Popover, or Drawer
- **THEN** that primitive is installed under `app/components/ui` and consumed by shop components

### Requirement: Interactive overlays use Dialog Popover or Drawer

Modal flows MUST use **Dialog**. Anchored menus and desktop cart / locale / overflow panels MUST use **Popover**. Mobile sheet patterns (cart, filters, compact nav extras) MUST use **Drawer**. Hand-rolled fixed overlays that reimplement focus trap, dismiss, or portal behavior MUST NOT be introduced where these primitives cover the pattern.

#### Scenario: Guest opens cart from Header on desktop

- **WHEN** a guest opens the cart control on a desktop viewport
- **THEN** cart contents appear in a Popover (or Dialog if the design treats it as modal), not a custom absolute panel without Reka primitives

#### Scenario: Guest opens cart from Header on mobile

- **WHEN** a guest opens the cart control on a mobile viewport
- **THEN** cart contents appear in a Drawer

### Requirement: Cards wrap product and feature surfaces

Landing product tiles and Why-this-house feature tiles MUST use shadcn **Card** (directly or inside ProductCard / WhyCard) so surface, radius, and elevation come from design tokens.

#### Scenario: Visitor views Popular product tiles

- **WHEN** a visitor views the Popular section with at least one perfume
- **THEN** each tile is rendered with a Card-based surface reading theme tokens

## MODIFIED Requirements

### Requirement: Restyle shadcn through tokens

shadcn-vue components MAY be visually restyled (via tokens, not forked logic) to diverge from their default look; behavior/accessibility primitives from Reka UI MUST be preserved. Restyles for landing fidelity (pill radii, primary black/white surfaces) MUST use CSS variables from the imported Figma token set — not hardcoded hex in component templates.

#### Scenario: A component look changes

- **WHEN** a shadcn-vue component is restyled to match Figma Landing `9:2` or Components `33:12`
- **THEN** the change is token-driven and Reka UI behavior and accessibility primitives stay intact
