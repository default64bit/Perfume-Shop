<!--
Sync Impact Report
Version change: 3.2.0 → 3.3.0
Modified principles:
  VII (Drizzle ORM replaces stale Prisma references)
  IX (Drizzle schema replaces stale Prisma references)
  X–XI (Vue Query is the mandated frontend server-state tool)
Modified technology stack:
  Database: PostgreSQL via Drizzle ORM
  Data fetching: Vue Query (`@tanstack/vue-query`)
Updated specifications and supporting documents:
  All .specs/*/spec.md (explicit v1 scope declaration)
  .specs/orders/spec.md
  .specs/payments/spec.md
  .specs/catalog-browsing/spec.md
  .specs/products/spec.md
  .specs/decision-log.md
  CONTEXT.md
  docs/adr/0004-strict-typescript.md
  docs/adr/0006-postgresql-drizzle.md
  docs/adr/0011-data-fetching-state-management.md
  docs/architecture.md
  docs/adr/0003-feature-oriented-organization.md
  docs/adr/0009-api-design-conventions.md
  .specs/landing/spec.md
Additional changes in 3.3.0:
  VI (explicit precedence between behavioral specs and evolving Figma designs)
  X–XI (clarified app state ownership and v1 same-origin Nitro API)
  Development Workflow (repository truth is .specs/; OpenSpec CLI/config is not assumed)
  Added root AGENTS.md with agent handoff rules and Figma completion guidance
  Updated .specs/design-system/spec.md and .specs/decision-log.md
Rationale: Align the agent workflow with the actual repository and clarify how to finish
incomplete or conflicting designs without inventing product behavior.
-->

# Perfume Retailer Constitution

## Core Principles

### I. Minimal First, Complexity on Demand

The system MUST launch with the smallest model that satisfies the current spec.
Speculative complexity — event-driven/saga order pipelines, additional payment
gateways — MUST NOT be built until a concrete spec calls for it. Every spec and
plan MUST declare which phase it belongs to (MVP vs. Phase 2+) so scope creep
is visible at review time. Principle III forbids stock in every phase.

**Rationale**: explicitly requested by the project owner; keeps the spec → plan →
tasks → implement loop fast, and keeps each review small enough to actually review.

### II. Guest Browsing, Authenticated Purchase

Product browsing, search, and filtering MUST work without an account. Reading a
perfume's verified reviews and its average ranking MUST work without an account.
Adding items to a cart should work for guests. Initiating checkout — selecting
an address and being redirected to payment — and submitting a review MUST require
an authenticated session.

Session handling, OTP verification, and cookie flags are specified in
`.specs/authentication/spec.md`, cart persistence in
`.specs/cart/spec.md`, public catalog access in
`.specs/catalog-browsing/spec.md`, and reviews in
`.specs/reviews/spec.md`.

### III. Unlimited Supply

V1 serves customers in Iran only. Customer-facing money values and persisted calculations MUST use integer Toman units; conversion to the payment provider's unit happens only at the provider integration boundary. Delivery fulfillment is manual in v1; no shipping-provider integration is required.

The system MUST NOT track stock of any kind. Perfume and bottle sizes are
unlimited. There MUST be no quantity on hand, bottle count, millilitre balance,
reservation, or stock-movement ledger.

A shopper MUST be able to order any available perfume in any globally enabled
bottle size the shop offers. An admin-controlled `Unavailable` purchase state MAY
withdraw a perfume from sale, but it MUST remain separate from stock and quantity
tracking. A purchase MUST NOT be refused, a size MUST NOT be hidden, and a cart
line MUST NOT be removed because a quantity is insufficient. A purchase MUST NOT
reduce any stock balance.

Which bottle sizes exist, the requirement that every perfume has a price for every
enabled size, and the separate purchase-availability state live in
`.specs/products/spec.md`. The no-stock rules live in
`.specs/inventory/spec.md`. Cart and order behavior that used to depend
on stock lives in `.specs/cart/spec.md` and
`.specs/orders/spec.md`. Column-level models follow Principle IX.

### IV. Explicit Order State Machine

Orders MUST move through one centrally defined state machine. All transitions
MUST happen through a single server-side function — never direct database writes
from multiple call sites. An order MUST NOT reserve, commit, or release stock
in any state.

States are specified in `.specs/orders/spec.md`.

### V. Payment Provider Abstraction

All gateway calls MUST go through an internal payment-provider interface. Route
handlers and components MUST NOT call a gateway API directly. v1 has one
implementation; the interface exists so later gateways can be added without
touching checkout or order code.

Verification, idempotent callbacks, currency units, secrets, and PCI scope are
specified in `.specs/payments/spec.md`.

### VI. Accessible, Mobile-First, Token-Driven UI

UI MUST be built from shadcn-vue components (installed via the `shadcn-nuxt`
module, built on Reka UI primitives) rather than hand-rolled interactive
elements, so WAI-ARIA behavior is inherited by default. Layouts MUST be
mobile-first: base styles target the smallest breakpoint, and larger breakpoints
add to that layout rather than override it.

All visual customization MUST happen through Tailwind design tokens (CSS
variables for color, radius, spacing, and type scale) rather than one-off,
per-component style overrides.

Figma, reached through the Figma MCP server when available, is the primary visual
reference for this project. Designs are actively evolving and MAY be incomplete,
missing states/pages, or visually inconsistent with the written specifications.
Written specifications govern product behavior, validation, permissions, business
rules, and acceptance criteria. Figma governs visual direction: design tokens,
typography, spacing, color, component styling, density, layout, and interaction
appearance. A Figma frame MUST NOT override a written business rule.

When a required page or state has no Figma frame, agents MUST complete it using
the existing design language and the closest relevant frames/components. Missing
design coverage MUST NOT be interpreted as permission to omit a specified feature.
When a frame conflicts with a spec, preserve the established visual style while
implementing the specified behavior, and record the discrepancy in the decision
log or implementation handoff. Agents MUST NOT silently change the product rule
to match a mockup or invent new business behavior from a visual alone.

The design system MUST be applied through the project's Tailwind theme and
shadcn-vue settings. Components MUST consume shared tokens. They MUST NOT keep
untouched framework defaults as a parallel design system after the Figma tokens
are established, and they MUST NOT hardcode a parallel palette in component code.
Import, token injection, missing-design completion, and conflict handling are
specified in `.specs/design-system/spec.md` and `AGENTS.md`.

### VII. Production-Grade Security by Default

Non-negotiable for v1, not deferred to later hardening:

- HTTPS-only; secure cookie flags on all session cookies.
- CSRF protection on all state-changing routes.
- Server-side input validation with Zod on every Nitro route — never trust
  client-supplied data, including prices and quantities at checkout.
- Parameterized queries only, via Drizzle ORM; no raw string concatenation into SQL.
- Rate limiting on auth and payment-adjacent endpoints.
- Secrets (database credentials, payment merchant secrets) live in server-only
  environment variables — never in client bundles or committed to version control.
- Card data MUST NOT touch our servers. The hosted payment redirect keeps PCI
  scope minimal; an embedded or iframe checkout MUST NOT be added without
  re-evaluating PCI scope.

Gateway-specific security rules stay in `.specs/payments/spec.md`.

### VIII. Performance and SEO as Requirements

Public pages MUST be rendered on the server with performance in mind. Product
and category pages MUST be server-rendered for both SEO and first-paint speed.
The landing page and other SEO-sensitive pages MUST use incremental static
regeneration, or another Nuxt rendering mode that keeps the HTML crawlable and
avoids rebuilding that page on every request.

Lists MUST be paginated. Columns used for filtering and search MUST be indexed.
Core Web Vitals (LCP, CLS, INP) are acceptance criteria on relevant specs, not
optional polish.

A page MUST NOT repeat a request whose result is already available and still
valid. Data fetched during server rendering MUST be reused on the client. A
second request is allowed only when the data is stale or a user action requires
fresh data.

Image, metadata, and sitemap requirements are specified in
`.specs/seo-and-performance/spec.md`.

### IX. Data Models Before Implementation

No feature that reads or writes the database MAY be implemented until its
entities, columns, relations, and TypeScript interfaces are specified.

Each database entity MUST have a model with explicitly defined columns. Relations
between entities MUST be specified before the Drizzle schema or application code
for that area is written. Interfaces that cross the Nitro boundary MUST be
defined in the same spec pass and validated with Zod where they accept input.

Those model specs are the next planning step. They are not part of this
constitution.

### X. TypeScript and Nuxt Frontend Architecture

The whole project MUST be written in TypeScript. That includes Vue pages and
components, composables, Pinia stores, Drizzle ORM usage, and every Nitro
server route, server utility, and middleware. New source files MUST NOT be
JavaScript.

The frontend MUST follow current Nuxt practices:

- Reused logic and functions MUST live in composables. Pages and components
  call those composables instead of copying the logic.
- Shared client-owned domain state MUST live in Pinia when it needs a store and
  has multiple consumers. Small SSR-safe values MAY use Nuxt `useState` when a
  Pinia store would add needless structure. A page-local value is only for state
  no other part needs. Remote request data is cached by Vue Query (Principle XI)
  and MUST NOT be mirrored into Pinia.
- Pages and components that load their own data MUST use Suspense so each
  region loads independently. One slow region MUST NOT block the rest of the
  page.
- Each of those regions MUST handle its own failure and render the failure
  state defined for that region. A failed component MUST NOT replace the whole
  page with a single error unless the page itself cannot be rendered.

### XI. Same-Origin API and Vue Query

Frontend requests MUST go through Vue Query (`@tanstack/vue-query`). Pages and
components MUST NOT call `fetch` or a raw HTTP client for application data.

The browser MUST call only the shop origin. A product list whose server route
is `GET /api/v1/products` is requested as `https://shop.com/api/v1/products`
when the public site is `shop.com`. The same path shape applies to every
`/api/v1` route.

The v1 API is implemented by Nuxt Nitro routes under `server/api/v1/` and runs
on the same origin as the shop. A separate upstream backend/proxy is NOT required
for v1. If a separate backend is introduced later, it MUST be reached server-side
without exposing its base URL or credentials to the browser. Frontend Vue Query
calls stay on same-origin `/api/v1/...` URLs in either architecture.

## Technology Stack (locked for v1)

| Concern              | Choice                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Language             | TypeScript for the whole project, including Nitro server code                                                    |
| Framework            | Nuxt. v1 API is Nitro. The browser calls only the shop origin                                                    |
| Public API           | Same-origin `/api/v1/...`, implemented by Nuxt Nitro in v1                                                     |
| Data fetching        | Vue Query (`@tanstack/vue-query`)                                                                                |
| Database             | PostgreSQL via Drizzle ORM                                                                                            |
| Validation           | Zod, on Nitro inputs and on specified interfaces                                                                 |
| Internationalization | Nuxt i18n                                                                                                        |
| Auth                 | `nuxt-auth-utils`, server-side sessions                                                                          |
| UI components        | shadcn-vue via `shadcn-nuxt` (Reka UI underneath)                                                                |
| Styling              | Tailwind CSS, mobile-first, CSS-variable design tokens imported from Figma                                       |
| Design source        | Figma, through the Figma MCP server                                                                              |
| Client state         | Pinia stores for shared client state                                                                             |
| Frontend structure   | Nuxt composables for reused logic; Suspense per data region                                                      |
| Payments             | One v1 gateway behind the payment-provider interface (Principle V); details in `.specs/payments/spec.md` |
| Hosting              | Self-hosted Docker container(s) on a VPS                                                                         |
| Testing              | Vitest (unit and server routes), Playwright (end to end)                                                         |

Changing anything in this table is a constitution amendment, not a per-feature
decision made in passing.

## Design System Governance

- The imported Figma design system is the token source of truth.
- Tokens MUST be defined once in the Tailwind theme and `:root` CSS variables,
  then referenced everywhere. Components MUST NOT hardcode hex values or pixel
  sizes.
- Importing the design system MUST update the default Tailwind theme and the
  default shadcn-vue theme settings in this project.
- shadcn-vue components MAY be visually restyled through those tokens. Behavior
  and accessibility primitives from Reka UI MUST be preserved.
- A later Figma change that alters tokens is a reviewed spec update before
  components are restyled again.

## Development Workflow

Spec-first development is the required workflow. The repository's source of truth
is `.specs/`; do not assume an OpenSpec CLI, configuration, or directory layout
exists unless it is explicitly added to the repository. For a meaningful change,
move through: understand the current spec → identify gaps/conflicts → record
product decisions → update spec/acceptance criteria → specify data contracts and
architecture → break work into tasks → implement → test against the criteria.
Every implementation plan MUST include a constitution check.

1. Data models, relations, invariants, and interfaces are specified before
   database-backed implementation of the area they describe (Principle IX).
2. UI work inspects relevant Figma frames, but follows the design/spec precedence
   in Principle VI when designs are incomplete or conflict with requirements.
3. Frontend and Nitro code follows Principle X: TypeScript, composables, deliberate
   shared-state ownership, independent Suspense regions where appropriate, and a
   failure state per region. Remote data uses Vue Query and same-origin `/api/v1`
   URLs (Principle XI). Rendering follows Principle VIII.
4. Any feature touching payments MUST test gateway callbacks, concurrent settlement,
   and idempotency before merge (Principle V).
5. Unknown or conflicting business rules MUST be added to `.specs/decision-log.md`.
   Agents MUST NOT silently decide them in code.

## Governance

This constitution supersedes ad hoc decisions made during implementation. Specs
and plans MUST be checked against the current version before implementation
begins. Amendments require a stated rationale, a semantic version bump — MAJOR
for incompatible principle changes or removals, MINOR for new principles or
materially expanded guidance, PATCH for wording or clarification — and an
updated Last Amended date below.

Feature behavior that used to sit in this file now lives in the specs listed in
the sync report. Those specs keep the original requirements. They do not replace
this constitution.

**Version**: 3.3.0 | **Ratified**: 2026-09-23 | **Last Amended**: 2026-10-15
