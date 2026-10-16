<!--
Sync Impact Report
Version change: 3.4.0 → 3.5.0
Modified principles:
  VI (separate shadcn-vue admin presentation from Figma storefront design system;
      define composition, token, dark-mode, Figma-governance, and no-hardcoded-style rules)
  XII (constrained bilingual public content; notifications are not business state;
       Telegram admin alerts require verified phone ownership)
Modified technology/design governance:
  ADR-0012 is accepted with isolated admin/storefront theme contracts
Updated specifications and supporting documents:
  .specs/design-system/spec.md
  .specs/design-system/component-architecture.md
  .specs/design-system/token-implementation.md
  .specs/design-system/component-inventory.md
  .specs/decision-log.md
  AGENTS.md
  CONTEXT.md
  docs/adr/0012-ui-tailwind-shadcn-vue.md
  docs/adr/README.md
  docs/architecture.md
  docs/adr/0022-notification-delivery-and-telegram-admin-alerts.md
  .specs/shop-content/spec.md
  .specs/notifications/spec.md
  .specs/landing/spec.md
  .specs/profile/spec.md
  .specs/orders/spec.md
  .specs/shop-settings/spec.md
  SPECIFICATION_HANDOFF.md
  SPEC_REVISION_NOTES.md
Rationale: The product owner selected isolated default shadcn-vue styling for the admin
and a separate Figma-derived design system for the storefront. The change prevents
Figma token import from unintentionally restyling admin screens, defines the Vue
component composition boundary, and makes light/dark modes and token ownership explicit.
Version 3.5.0 adds approved v1 governance for constrained bilingual public content and
customer/admin notification delivery without turning either into an unrestricted CMS or
allowing notification-transport failures to change business state.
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

### VI. Accessible, Mobile-First, Surface-Aware, Token-Driven UI

Interactive UI MUST use shadcn-vue components and their Reka UI primitives where
suitable rather than duplicating accessible interaction logic. Layouts MUST be
mobile-first. Custom components MUST preserve keyboard behavior, focus visibility,
semantic labels, accessible state announcements, and relevant ARIA semantics.

The application has two deliberately isolated visual surfaces:

- **Admin surface:** use the existing/default shadcn-vue appearance and components
  directly wherever possible. Importing Figma storefront tokens MUST NOT overwrite
  the shadcn semantic token values used by admin screens.
- **Storefront surface:** implement the Figma-derived design system through shared
  tokens and reusable components composed from the shadcn-vue primitives. Storefront
  wrappers may change presentation; they MUST NOT copy or reimplement the base
  primitive's interaction/accessibility logic.

The two surfaces MUST have isolated token contracts. Keep the default shadcn semantic
variables (for example, background, foreground, primary, border, input, ring, and
radius) as the admin theme contract. Map storefront tokens through a distinct,
clearly named token namespace. Do not make Figma brand values global overrides of
shadcn variables when that would restyle the admin.

The project uses Tailwind CSS v4 with CSS-first theme configuration in the stylesheet
referenced by `nuxt.config.ts` (`app/assets/css/tailwind.css` in the repository layout).
Use `@theme` / `@theme inline` and CSS custom properties for Tailwind theme mapping.
Do not add a competing legacy `tailwind.config.*` token source unless an actual
required integration cannot be configured in CSS and the reason is documented.
Actual token values MUST be defined once; Tailwind theme declarations should map
utilities to the canonical CSS variables rather than duplicate token values.

Use Figma MCP as the primary source for variables, modes, components, component
properties, typography, and frames. Figma is the visual source of truth, but it may
be incomplete or inconsistent with written specifications. Written specs govern
behavior, business rules, validation, permissions, and acceptance criteria. Figma
governs visual direction only. A Figma frame MUST NOT override a written requirement.

The storefront MUST support light and dark modes using Figma's mode-specific tokens
where available. The admin MUST retain the default shadcn theme contract, including
its own light/dark token values. Mode changes MUST NOT leak storefront colors into
admin screens or vice versa. The implementation MUST account for overlays/popovers
rendered through portals so their tokens and mode match the active surface.

New branded components MUST compose existing `components/ui/` primitives, use
reusable variants (for example, the repository's existing class-variance-authority
pattern) when appropriate, and live under `components/design-system/`. Domain-level
storefront compositions belong under `components/shop/`; admin-specific compositions
belong under `components/admin/`. The `components/ui/` directory remains the shared
shadcn-vue primitive layer and the admin's default component source. Do not copy
primitive logic into wrapper components or change shared base visuals just to style
the storefront.

Components MUST consume shared tokens and variants instead of hardcoded hex colors
or arbitrary one-off styles where a shared token or variant expresses the design.
A unique, genuinely required Figma value may be added to the token map rather than
repeated ad hoc across components. Accessibility fixes to a base primitive are allowed
when needed, with tests and a clear explanation of the change.

Figma may omit pages, variants, empty/loading/error/validation/disabled/success states,
responsive states, or one of the color modes. Agents MUST inspect the closest existing
frame/component, reuse its design language, and complete required states without
changing product behavior. Materially inferred visual decisions or conflicts MUST be
recorded in the design inventory, `.specs/decision-log.md`, or implementation handoff.
A component showcase page and Storybook are explicitly out of v1 scope.

Detailed requirements live in `.specs/design-system/spec.md`; component boundaries in
`.specs/design-system/component-architecture.md`; Tailwind/token details in
`.specs/design-system/token-implementation.md`; and Figma-to-code coverage in
`.specs/design-system/component-inventory.md`.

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

### XII. Constrained Public Content and Reliable Notifications

Public content MUST be managed only through explicitly specified, typed admin forms. V1 MUST NOT introduce a general-purpose page builder. User-visible content must be localized where its spec requires Persian and English, and rich-text content must be sanitized before public rendering. Missing optional contact/configuration values MUST be omitted rather than invented.

Notifications are supporting delivery mechanisms, not the source of business truth. An SMS, Telegram, or in-system notification failure MUST NOT roll back a paid order, approved cancellation, refund, or other committed domain transition. Notification events must be idempotent and must not leak secrets, full refund destinations, or unnecessary personal information. Admin Telegram subscription requires verified phone ownership and active admin authorization; the bot itself MUST NOT grant admin-panel access.

Detailed requirements live in `.specs/shop-content/spec.md` and `.specs/notifications/spec.md`.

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

- Figma is the source of truth for storefront visual tokens and component intent. Its
  current variables, modes, and component definitions MUST be inspected through Figma
  MCP before the token/component inventory is treated as complete.
- The admin keeps the default shadcn-vue visual token contract. Figma storefront tokens
  MUST be namespaced/mapped separately and MUST NOT globally restyle admin screens.
- Storefront light/dark tokens and admin light/dark tokens are separate. Portal-rendered
  content MUST inherit the active surface and mode.
- Tailwind CSS v4 uses CSS-first theme configuration in `app/assets/css/tailwind.css`.
  Canonical CSS variable values live once; `@theme inline` mappings expose them as
  utilities without duplicating values. A legacy Tailwind config is not a second source
  of truth.
- `components/ui/` contains the shared shadcn-vue primitives. Storefront design-system
  components compose them under `components/design-system/`; domain compositions live
  under `components/shop/`; admin compositions live under `components/admin/`.
- Agents MUST NOT copy primitive interaction logic. Avoid hardcoded hex colors and
  one-off style values whenever an existing shared token or variant expresses the need.
- Dark mode is part of v1. Use Figma mode variants for storefront when available and
  retain shadcn defaults for admin. The implementation must not invent different
  product behavior to fill an absent design.
- Figma coverage is tracked in `.specs/design-system/component-inventory.md`. The
  initial inventory must be populated from the live Figma file during implementation.
- A component showcase or Storybook is not required or authorized for v1 unless a later
  explicit scope decision adds one.
- A later Figma token or recurring-pattern change is reviewed and recorded before broad
  restyling. See `.specs/design-system/spec.md` and `AGENTS.md`.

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
2. UI work inspects relevant Figma frames through MCP and follows the separate admin/storefront
   theme boundary and design/spec precedence in Principle VI. Populate the design inventory
   before claiming the shared design system is complete.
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

**Version**: 3.5.0 | **Ratified**: 2026-09-23 | **Last Amended**: 2026-10-16


## Additional v1 domain contracts

- `.specs/cart/spec.md` is authoritative for browser-local cart semantics; `.specs/wallet/spec.md` defines wallet balances, holds, adjustments, and top-ups; `.specs/discounts/spec.md` defines discount calculations and reservations; `.specs/payments/spec.md` and ADR-0021 define provider abstraction and payment verification. Orders must call these contracts rather than duplicate business rules.
- The cart is one browser-local basket independent of authentication, not owned by an account. It remains unchanged across login/logout and account changes, expires seven days after last save, and is not synchronized across devices. Each unique perfume-size line has integer quantity 1–5; repeated adds increment to 5, and at quantity 1 the decrement action removes the line. The resulting order is owned by the authenticated checkout account.
- V1 refunds are full-only. Wallet refunds are idempotent ledger credits; external bank card/IBAN transfers are performed manually by an authorized admin, and the order reaches `refunded` only once the transfer is recorded as complete.
- Every payment-provider outcome is normalized. Only verified success matched to the persisted payment attempt, amount, and order/user may settle. Unknown or late results are reconciled manually; do not automatically fulfill expired/cancelled orders or add automatic provider polling/retries. The shopper may initiate up to three redirects per order; every newly initiated redirect extends the deadline by 10 minutes, while automatic verification retries remain forbidden.


## Public content and notification contracts

- `.specs/shop-content/spec.md` owns the limited bilingual About, FAQ, policy, contact, and social configuration behavior. The homepage layout/order is fixed; do not implement a general page builder.
- `.specs/notifications/spec.md` owns customer order SMS, admin in-system notification queues, and Telegram Bot subscriptions. OTP stays in `.specs/authentication/spec.md`. Notification transport must not control or roll back domain state.
- All new Telegram subscriptions must verify the sender owns the shared phone contact and that the canonical phone maps to an active admin account. A typed phone alone cannot authorize subscription.


## Runtime operations addendum (v1)

- The v1 Linux VPS deployment uses Docker Compose for Nuxt, notification worker, PostgreSQL, RustFS, GlitchTip and Caddy. Caddy is the only public ingress and uses Let's Encrypt certificates with persistent automatic-renewal state.
- Self-hosted GlitchTip is selected for exception monitoring. Application behavior, readiness and CI must remain functional when GlitchTip or DSN configuration is absent; error reporting is best effort and must be privacy-scrubbed.
- External backups are a required future operational capability but the destination is intentionally configurable later. Missing backup destination configuration is a non-blocking warning and must not fail CI, local operation, app startup, or deploy. Do not assert target RPO/RTO is met before the destination is configured and a restore is verified.
- The initial FAQ dataset is empty; FAQ content is admin-managed and MUST NOT be introduced through database seeds.
