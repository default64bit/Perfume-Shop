# design-system

## Purpose

How Figma becomes the Tailwind and shadcn-vue theme for this shop, including the earlier interim-token rule that the constitution no longer treats as the source of truth. Relocated from constitution 1.0.0 Principle VI and Design System Governance, then aligned with constitution 1.1.0 Principle VI.

## Requirements

### Requirement: Import the Figma design system into Tailwind and shadcn

Designs come from Figma through the Figma MCP server. The design system MUST be imported from Figma and injected so it updates the project's default Tailwind theme and default shadcn-vue settings. Until that import exists, tokens still have to live in one theme rather than in components. The pre-Figma interim rule was: interim tokens MUST be defined once, in the Tailwind theme / `:root` CSS variables, and referenced everywhere — never hardcoded hex values or pixel sizes in components. After import, those defaults are replaced by the Figma tokens. The imported tokens become the source of truth; the interim set does not stay authoritative beside them.

#### Scenario: Design system is imported

- **WHEN** the Figma design system is imported
- **THEN** Tailwind theme tokens and shadcn-vue default settings are updated from that import, and components read those tokens instead of hardcoded colors or sizes

### Requirement: Restyle shadcn through tokens

shadcn-vue components MAY be visually restyled (via tokens, not forked logic) to diverge from their default look; behavior/accessibility primitives from Reka UI MUST be preserved.

#### Scenario: A component look changes

- **WHEN** a shadcn-vue component is restyled to match Figma
- **THEN** the change is token-driven and Reka UI behavior and accessibility primitives stay intact

### Requirement: Token changes are reviewed before restyle

When Figma designs change, tokens MUST be re-extracted from Figma (via the Figma MCP server, or Dev Mode / a tokens plugin if the MCP path is unavailable), diffed against the current token set, and the resulting change MUST be proposed as a reviewed spec update before components are restyled. Constitution 1.0.0 required that change to be recorded as a constitution amendment (MINOR version bump). Constitution 1.1.0 keeps token governance in the constitution and puts the token diff itself in this spec, so a token update does not require a constitution amendment unless it changes Principle VI.

#### Scenario: Figma tokens change

- **WHEN** a new Figma token set differs from the tokens already injected
- **THEN** the diff is captured in a reviewed spec update before components are restyled to match it
