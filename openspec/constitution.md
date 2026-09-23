<!--
Sync Impact Report
Version change: N/A → 1.0.0 (initial ratification)
Modified principles: N/A (new document)
Added sections: Core Principles (I–VIII), Technology Stack, Design System Governance,
  Development Workflow, Governance
Removed sections: none
Deferred/TODO placeholders: none — all values below were confirmed in conversation.
Follow-up: when the Figma design system arrives, Principle VI requires re-deriving
  tokens from it and recording that as an amendment (MINOR bump).
-->

# Perfume Retailer Constitution

## Core Principles

### I. Minimal First, Complexity on Demand

The system MUST launch with the smallest model that satisfies the current spec.
Speculative complexity — bulk-to-decant inventory conversion, multi-warehouse
support, event-driven/saga order pipelines, additional payment gateways — MUST NOT
be built until a concrete spec calls for it. Every spec and plan MUST declare which
phase it belongs to (MVP vs. Phase 2+) so scope creep is visible at review time.

**Rationale**: explicitly requested by the project owner; keeps the spec → plan →
tasks → implement loop fast, and keeps each review small enough to actually review.

### II. Guest Browsing, Authenticated Purchase

Product browsing, search, and filtering MUST work without an account. Adding items
to a cart MAY work for guests (cart persisted client-side or to an anonymous
session). Initiating checkout — selecting an address and being redirected to
payment — MUST require an authenticated session.

Auth MUST use `nuxt-auth-utils` with server-side session cookies
(`httpOnly`, `secure`, `sameSite=lax` at minimum). Passwords MUST be hashed with a
memory-hard algorithm (argon2id).

### III. Variant-Level Inventory Integrity

Every perfume `Product` MUST decompose into independently stocked `Variant` rows:
one `full_bottle` variant (size fixed per product, as sold by the brand) plus five
`decant` variants at 10 / 20 / 30 / 50 / 100 ml. Stock for one variant selling out
MUST NOT affect the availability of any other variant of the same product.

Stock MUST be mutated only through atomic, conditional operations — a single
`UPDATE ... SET stock_qty = stock_qty - :qty WHERE stock_qty >= :qty` inside a
transaction — never a read-then-write pair in application code. Every mutation
MUST be recorded in an append-only `stock_movements` ledger with a reason code
(`reservation`, `commit`, `release`, `admin_adjustment`).

Bulk-to-decant conversion (deriving decant stock from a shared pool of raw ml) is
explicitly **out of scope for v1** per Principle I, and MUST be introduced only as
a dedicated, separately reviewed spec.

### IV. Explicit Order State Machine

Orders MUST move through one centrally defined state machine:

```
pending_payment → paid → processing → shipped → delivered
       ↓
 payment_failed    (branches: cancelled, refunded)
```

All transitions MUST happen through a single server-side function — never direct
database writes from multiple call sites. Stock MUST be **reserved** (not
committed) when an order enters `pending_payment`, and automatically released on
`payment_failed`, checkout timeout, or `cancelled`. Reservations MUST carry a TTL
(default 15 minutes) and be cleaned up by a scheduled job.

### V. Payment Provider Abstraction

All gateway calls MUST go through an internal `PaymentProvider` interface
(`createPayment`, `verifyPayment`, `handleCallback`) — route handlers and
components MUST NOT call Zarinpal's API directly. Zarinpal is the only
implementation in v1; this interface exists specifically so additional gateways
can be added later (per the project owner's stated intent) without touching
checkout or order code.

Non-negotiable, based on how Zarinpal's flow actually works:

- Payment MUST be verified server-to-server via the `verify` call; the client-side
  redirect (`Status=OK`) is never trusted on its own.
- The callback handler MUST be idempotent — Zarinpal returns code `101` for a
  transaction that was already verified; this MUST be treated as a normal
  duplicate-callback case, not an error, and MUST NOT re-fulfill the order.
- The amount sent to `request` and later to `verify` MUST reference one
  consistently stored currency unit end-to-end (Zarinpal distinguishes Rial and
  Toman; mixing them silently fails verification).
- The merchant ID/secret MUST live server-side only, never in client code.

### VI. Accessible, Mobile-First, Token-Driven UI

UI MUST be built from shadcn-vue components (installed via the `shadcn-nuxt`
module, built on Reka UI primitives) rather than hand-rolled interactive elements,
to inherit WAI-ARIA-compliant behavior by default. Layouts MUST be designed
mobile-first: base styles target the smallest breakpoint, and larger breakpoints
add to that layout rather than override it.

All visual customization MUST happen through Tailwind design tokens (CSS
variables for color, radius, spacing, and type scale) rather than one-off,
per-component style overrides, so that updating tokens updates the whole app
consistently.

Figma designs do not exist yet. Until they do, **this constitution's token values
(see Design System Governance) are the source of truth**. When Figma designs
arrive, tokens MUST be re-derived from them and that change recorded as a
constitution amendment (MINOR version bump) — not silently drifted into.

### VII. Production-Grade Security by Default

Non-negotiable for v1, not deferred to "later hardening":

- HTTPS-only; secure cookie flags on all session cookies.
- CSRF protection on all state-changing routes.
- Server-side input validation (zod schemas) on every Nitro route — never trust
  client-supplied data, including prices/quantities at checkout.
- Parameterized queries only, via Drizzle; no raw string concatenation into SQL.
- Rate limiting on auth and payment-adjacent endpoints.
- Secrets (DB credentials, Zarinpal merchant ID) live in server-only env vars —
  never in client bundles or committed to version control.
- No card data ever touches our servers — Zarinpal's hosted redirect flow keeps
  PCI scope minimal by construction; this MUST NOT be undermined by later adding
  an embedded/iframe checkout without re-evaluating PCI scope.

### VIII. Performance & SEO as Requirements

Product and category pages MUST be server-rendered (Nuxt SSR) for both SEO and
first-paint speed. Images MUST go through `@nuxt/image` with responsive sizing.
Lists MUST be paginated, and columns used for filtering/search MUST be indexed at
the database level. Product pages MUST emit Product/Offer structured data
(schema.org) and per-page meta via `useSeoMeta`; a sitemap and `robots.txt` MUST
be generated. Core Web Vitals (LCP, CLS, INP) are acceptance criteria on relevant
specs, not optional polish.

## Technology Stack (locked for v1)

| Concern       | Choice                                                                |
| ------------- | --------------------------------------------------------------------- |
| Framework     | Nuxt 3, Nitro server routes as the only backend (no separate service) |
| Database      | PostgreSQL via Drizzle ORM                                            |
| Auth          | `nuxt-auth-utils`, server-side sessions                               |
| UI components | shadcn-vue via `shadcn-nuxt` (Reka UI underneath)                     |
| Styling       | Tailwind CSS, mobile-first, CSS-variable design tokens                |
| Client state  | Pinia                                                                 |
| Payments      | Zarinpal, behind the `PaymentProvider` interface (Principle V)        |
| Hosting       | Self-hosted Docker container(s) on a VPS                              |
| Testing       | Vitest (unit/server routes), Playwright (e2e)                         |

Changing anything in this table is a constitution amendment, not a per-feature
decision made in passing.

## Design System Governance

- Interim tokens (pre-Figma) MUST be defined once, in the Tailwind theme /
  `:root` CSS variables, and referenced everywhere — never hardcoded hex values
  or pixel sizes in components.
- shadcn-vue components MAY be visually restyled (via tokens, not forked logic)
  to diverge from their default look; behavior/accessibility primitives from
  Reka UI MUST be preserved.
- When Figma designs are ready: tokens are re-extracted from Figma (e.g. via Dev
  Mode / a tokens plugin), diffed against the interim token set, and the
  resulting change is proposed as a constitution amendment before components are
  restyled.

## Development Workflow

1. **Figma → Spec**: once a design exists for a feature, `/specify` references the
   relevant Figma frame(s). Until then, the spec describes layout and behavior in
   words, governed by Principle VI's token system.
2. **Spec → Plan → Tasks → Implement**, per spec-kit conventions. Every plan MUST
   include a "Constitution Check" section confirming it doesn't conflict with the
   principles above.
3. Any feature touching inventory MUST include a test exercising the
   concurrency-safe stock update path (Principle III) before merge.
4. Any feature touching payments MUST include a test for the callback/verify
   idempotency case (Principle V) before merge.

## Governance

This constitution supersedes ad hoc decisions made during implementation. Specs
and plans MUST be checked against the current version before implementation
begins. Amendments require: a stated rationale, a semantic version bump — MAJOR
for incompatible principle changes or removals, MINOR for new principles or
materially expanded guidance, PATCH for wording/clarification — and an updated
"Last Amended" date below.

**Version**: 1.0.0 | **Ratified**: 2026-09-23 | **Last Amended**: 2026-09-23
