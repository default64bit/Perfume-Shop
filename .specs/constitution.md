<!--
Sync Impact Report
Version change: 3.0.0 → 3.1.0
Modified principles:
  II (verified reviews are readable without an account; submitting a review requires a session)
Modified sections:
  none
Updated specs:
  openspec/specs/reviews/spec.md
  openspec/specs/products/spec.md
Rationale: A logged-in user can submit a ranking and a text about a perfume.
An admin verifies each review before it is shown. Shoppers see the verified
reviews and the average ranking as five stars.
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

Session handling, password hashing, and cookie flags are specified in
`openspec/specs/authentication/spec.md`, cart persistence in
`openspec/specs/cart/spec.md`, public catalog access in
`openspec/specs/catalog-browsing/spec.md`, and reviews in
`openspec/specs/reviews/spec.md`.

### III. Unlimited Supply

The system MUST NOT track stock of any kind. Perfume and bottle sizes are
unlimited. There MUST be no quantity on hand, bottle count, millilitre balance,
reservation, or stock-movement ledger.

A shopper MUST be able to order any perfume in any bottle size the shop offers.
A purchase MUST NOT be refused, a size MUST NOT be hidden, and a cart line MUST
NOT be removed because a quantity is insufficient. A purchase MUST NOT reduce
any balance.

Which bottle sizes exist, and that every perfume can be ordered in every one of
them, live in `openspec/specs/products/spec.md`. The no-stock rules live in
`openspec/specs/inventory/spec.md`. Cart and order behavior that used to depend
on stock lives in `openspec/specs/cart/spec.md` and
`openspec/specs/orders/spec.md`. Column-level models follow Principle IX.

### IV. Explicit Order State Machine

Orders MUST move through one centrally defined state machine. All transitions
MUST happen through a single server-side function — never direct database writes
from multiple call sites. An order MUST NOT reserve, commit, or release stock
in any state.

States are specified in `openspec/specs/orders/spec.md`.

### V. Payment Provider Abstraction

All gateway calls MUST go through an internal payment-provider interface. Route
handlers and components MUST NOT call a gateway API directly. v1 has one
implementation; the interface exists so later gateways can be added without
touching checkout or order code.

Verification, idempotent callbacks, currency units, secrets, and PCI scope are
specified in `openspec/specs/payments/spec.md`.

### VI. Accessible, Mobile-First, Token-Driven UI

UI MUST be built from shadcn-vue components (installed via the `shadcn-nuxt`
module, built on Reka UI primitives) rather than hand-rolled interactive
elements, so WAI-ARIA behavior is inherited by default. Layouts MUST be
mobile-first: base styles target the smallest breakpoint, and larger breakpoints
add to that layout rather than override it.

All visual customization MUST happen through Tailwind design tokens (CSS
variables for color, radius, spacing, and type scale) rather than one-off,
per-component style overrides.

Figma, reached through the Figma MCP server, is the source of truth for visual
design. The design system MUST be imported from Figma and applied so it updates
the project's default Tailwind theme and shadcn-vue settings. Components MUST
consume those tokens. They MUST NOT keep the untouched shadcn or Tailwind
defaults once the imported system exists, and they MUST NOT hardcode a parallel
palette in component code.

Import, token injection, and restyling rules are specified in
`openspec/specs/design-system/spec.md`.

### VII. Production-Grade Security by Default

Non-negotiable for v1, not deferred to later hardening:

- HTTPS-only; secure cookie flags on all session cookies.
- CSRF protection on all state-changing routes.
- Server-side input validation with Zod on every Nitro route — never trust
  client-supplied data, including prices and quantities at checkout.
- Parameterized queries only, via Prisma; no raw string concatenation into SQL.
- Rate limiting on auth and payment-adjacent endpoints.
- Secrets (database credentials, payment merchant secrets) live in server-only
  environment variables — never in client bundles or committed to version control.
- Card data MUST NOT touch our servers. The hosted payment redirect keeps PCI
  scope minimal; an embedded or iframe checkout MUST NOT be added without
  re-evaluating PCI scope.

Gateway-specific security rules stay in `openspec/specs/payments/spec.md`.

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
`openspec/specs/seo-and-performance/spec.md`.

### IX. Data Models Before Implementation

No feature that reads or writes the database MAY be implemented until its
entities, columns, relations, and TypeScript interfaces are specified.

Each database entity MUST have a model with explicitly defined columns. Relations
between entities MUST be specified before the Prisma schema or application code
for that area is written. Interfaces that cross the Nitro boundary MUST be
defined in the same spec pass and validated with Zod where they accept input.

Those model specs are the next planning step. They are not part of this
constitution.

### X. TypeScript and Nuxt Frontend Architecture

The whole project MUST be written in TypeScript. That includes Vue pages and
components, composables, Pinia stores, Prisma client usage, and every Nitro
server route, server utility, and middleware. New source files MUST NOT be
JavaScript.

The frontend MUST follow current Nuxt practices:

- Reused logic and functions MUST live in composables. Pages and components
  call those composables instead of copying the logic.
- Shared client state MUST live in Pinia stores so every part of the project
  can read it. A page-local value is only for state that no other part needs.
  Remote request data is cached by Vue Query (Principle XI), not copied into a
  store unless another part of the app needs it as client state.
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

The upstream backend base URL MUST NOT appear in browser network traffic, page
source, or client bundles. It lives only in server-side proxy configuration.
The server proxy receives the same-origin `/api/v1` request and forwards it to
the current backend.

v1 implements that API with Nitro. Replacing Nitro with a separate backend,
including a Django service, MUST keep the frontend URLs on the shop origin.
Only the proxy target changes. Frontend Vue Query calls stay on `/api/v1/...`.

## Technology Stack (locked for v1)

| Concern              | Choice                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Language             | TypeScript for the whole project, including Nitro server code                                                    |
| Framework            | Nuxt. v1 API is Nitro. The browser calls only the shop origin                                                    |
| Public API           | Same-origin `/api/v1/...`, proxied server-side to the current backend                                            |
| Data fetching        | Vue Query (`@tanstack/vue-query`)                                                                                |
| Database             | PostgreSQL via Prisma                                                                                            |
| Validation           | Zod, on Nitro inputs and on specified interfaces                                                                 |
| Internationalization | Nuxt i18n                                                                                                        |
| Auth                 | `nuxt-auth-utils`, server-side sessions                                                                          |
| UI components        | shadcn-vue via `shadcn-nuxt` (Reka UI underneath)                                                                |
| Styling              | Tailwind CSS, mobile-first, CSS-variable design tokens imported from Figma                                       |
| Design source        | Figma, through the Figma MCP server                                                                              |
| Client state         | Pinia stores for shared client state                                                                             |
| Frontend structure   | Nuxt composables for reused logic; Suspense per data region                                                      |
| Payments             | One v1 gateway behind the payment-provider interface (Principle V); details in `openspec/specs/payments/spec.md` |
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

OpenSpec spec-driven development is the only planning path: proposal, then
specs, then design, then tasks, then implementation. Every design MUST include
a Constitution Check confirming it does not conflict with the principles above.

1. Data models, relations, and interfaces are specified before implementation
   of the area they describe (Principle IX).
2. UI work references the relevant Figma frames through the Figma MCP server
   and consumes the imported design system (Principle VI).
3. Frontend and Nitro code follows Principle X: TypeScript, composables,
   shared Pinia client state, independent Suspense regions, and a failure
   state per region. Remote data uses Vue Query and same-origin `/api/v1`
   URLs (Principle XI). Rendering follows Principle VIII.
4. Any feature touching payments MUST include a test of callback and verify
   idempotency (Principle V) before merge.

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

**Version**: 3.1.0 | **Ratified**: 2026-09-23 | **Last Amended**: 2026-10-05
