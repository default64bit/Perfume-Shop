# Spec Delta

## ADDED Requirements

### Requirement: Figma Components page is the component source of truth

The Figma file Atrr Components page (node `33:12`) MUST be the source of truth for storefront components and design tokens. The Landing / Desktop / Light frame (node `9:2`) MUST be the source of truth for the landing page composition. Designs are reached through the Figma MCP server.

#### Scenario: Design system is imported from Components

- **WHEN** the design system is imported
- **THEN** tokens and component visuals are taken from Figma node `33:12` and applied to Tailwind and shadcn-vue defaults

#### Scenario: Landing composition is implemented

- **WHEN** the landing page is implemented
- **THEN** its section order and composition match Figma node `9:2`

### Requirement: Responsive UI without full mobile page frames

Public UI MUST be mobile-first and responsive. When Figma provides only desktop frames, layouts MUST be derived by stacking and simplifying those compositions, using Mobile nav and Compact product variants when present. Absence of a full mobile page frame MUST NOT block acceptance of a responsive implementation.

#### Scenario: Narrow viewport opens a public page

- **WHEN** a visitor opens a public page designed only at desktop width in Figma
- **THEN** the page remains usable at mobile width using derived layout and available Compact / Mobile nav components

### Requirement: Storefront composites match Figma Components

Storefront composites that exist on the Components page (Header, Mobile nav, Product card, Shop product, FAQ, Sign-in dialog, Toast, empty states, and related sets) MUST match those Figma components visually through tokens and structure. Missing standalone primitives (such as Button) MUST be extracted from Figma usage patterns and implemented as shadcn-vue components under the imported tokens.

#### Scenario: Header is rendered

- **WHEN** a public page shows the Header
- **THEN** the Header matches the Figma Header component variants for guest or signed-in state

## MODIFIED Requirements

### Requirement: Import the Figma design system into Tailwind and shadcn

Designs come from Figma through the Figma MCP server. The design system MUST be imported from the Atrr Components page (node `33:12`) and injected so it updates the project's default Tailwind theme and default shadcn-vue settings. Until that import exists, tokens still have to live in one theme rather than in components. The pre-Figma interim rule was: interim tokens MUST be defined once, in the Tailwind theme / `:root` CSS variables, and referenced everywhere — never hardcoded hex values or pixel sizes in components. After import, those defaults are replaced by the Figma tokens. The imported tokens become the source of truth; the interim set does not stay authoritative beside them. Token values include at least the Figma CSS variables for background, foreground, primary, muted, border, destructive, success, warning, info, and radius scales present on the Components page.

#### Scenario: Design system is imported

- **WHEN** the Figma design system is imported
- **THEN** Tailwind theme tokens and shadcn-vue default settings are updated from Components page `33:12`, and components read those tokens instead of hardcoded colors or sizes
