# Design system and Figma implementation

## Scope

Phase: **v1**. The design system and completion of required UI states/pages are part of the first release.

## Purpose

Use the evolving Figma file as the visual reference for the perfume shop. The design work may be incomplete or inconsistent with written specifications. Agents must preserve the established style while completing all specified flows and must not infer product rules from mockups.

## Source-of-truth rules

- **Written specs define behavior.** Business rules, permissions, validation, calculations, data displayed, and acceptance criteria are governed by `.specs/` and the constitution.
- **Figma defines visual direction.** Use it for visual tokens and patterns: typography, colors, spacing, radius, borders, elevation, component density, layout, navigation, icons, image treatment, responsive composition, and interaction appearance.
- **Existing design frames are examples, not a complete feature inventory.** An absent screen, missing state, or unconnected prototype flow does not remove a feature required by a spec.
- If a Figma frame conflicts with a written behavioral requirement, implement the written behavior and preserve the visual style. Record the conflict and the resolution in `.specs/decision-log.md` or the change handoff. Do not silently rewrite requirements to match a mockup.
- Do not invent a new visual system when a nearby pattern already exists. Reuse established patterns where suitable; extend them consistently for missing states.
- Do not invent product behavior from visuals alone. For behavior not specified in either the relevant spec or a confirmed decision, record an open question instead of guessing.

## Requirements

### Requirement: Import the Figma design system into Tailwind and shadcn-vue

Design tokens MUST be extracted from the Figma source via Figma MCP when available, or via Dev Mode/export/a token tool if MCP access is unavailable. The canonical tokens MUST be represented once in Tailwind theme configuration and CSS variables and then consumed by components. When a complete token set is imported, update the default Tailwind theme and shadcn-vue theme settings rather than maintaining a parallel default theme.

#### Scenario: Design tokens are available

- **WHEN** an agent implements or restyles a component
- **THEN** it uses the shared token system for color, typography, spacing, radii, and other available design tokens instead of introducing ad hoc values

### Requirement: Preserve accessible component behavior

Use shadcn-vue components and their Reka UI primitives for interactive patterns where suitable. Visual restyling MUST preserve keyboard interaction, focus visibility, semantic labels, and accessible state announcements. Any custom component MUST provide equivalent behavior.

#### Scenario: A component is restyled

- **WHEN** a shadcn-vue component is restyled to match the design
- **THEN** its expected keyboard and accessibility behavior remains intact

### Requirement: Complete missing pages and states using the existing style

Every UI state required by the feature spec MUST be implemented even when Figma has no dedicated frame for it. Before creating a new pattern, agents MUST inspect the nearest existing frames and reusable components, including the equivalent page or state in another feature. Missing states commonly include loading, empty, error, disabled, validation, confirmation, success, and responsive/mobile states where relevant.

For a missing design, agents MUST:

1. Find the closest existing Figma frame or implemented component with similar structure and purpose.
2. Reuse its tokens, spacing, typography, component style, and interaction conventions.
3. Keep the specified workflow and business behavior unchanged.
4. Make reasonable layout decisions needed to complete the page, using the existing system.
5. Record any material assumption or unresolvable conflict in the decision log/handoff.

#### Scenario: A required page has no Figma frame

- **WHEN** a feature spec requires a page that is absent from the current Figma file
- **THEN** the page is still implemented using existing design patterns and all behavior in the spec is preserved

#### Scenario: Figma conflicts with a business requirement

- **WHEN** a design suggests a behavior that contradicts an explicit feature requirement
- **THEN** the explicit requirement governs behavior, the existing Figma visual language is retained where possible, and the discrepancy is recorded rather than silently changing the requirement

#### Scenario: A required state has no mockup

- **WHEN** a required loading, empty, error, validation, success, or disabled state has no dedicated frame
- **THEN** the agent designs the state from established visual patterns and tests its behavior against the feature spec

### Requirement: Responsive and bidirectional layouts

UI MUST be mobile-first and MUST support the locales configured by the project, including Persian RTL and English LTR. Text direction MUST affect layout and alignment where appropriate; it MUST not be implemented by simply translating strings while leaving directional layout incorrect. Pages MUST remain usable at narrow mobile widths and at desktop widths.

#### Scenario: User changes language

- **WHEN** a user switches between Persian and English
- **THEN** text, document direction, alignment, and directional affordances follow the selected locale without breaking the established design

### Requirement: Figma changes are reviewed

When tokens or recurring visual patterns change, agents MUST record the relevant Figma source/frame and summarize the meaningful difference. A change that materially alters the shared design system MUST update this spec or the corresponding design decision before applying the new system broadly. Routine page-level completion may reuse current tokens without requiring a constitution amendment.

#### Scenario: Design tokens change

- **WHEN** a new Figma token set differs from the current set
- **THEN** the difference is reviewed and the canonical token system is updated before components are restyled to match it

## Implementation checklist

- Inspect Figma before implementing a new user-facing surface when access is available.
- Follow specs for behavior, permissions, validation, and business outcomes.
- Follow Figma/current components for styling and visual rhythm.
- Implement empty/loading/error/disabled/success states required by the context, even without mocks.
- Reuse tokens and accessible primitives.
- Log material design/spec conflicts and unresolved behavior questions.
