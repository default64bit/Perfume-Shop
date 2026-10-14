# Design

## Context

The repo is a Nuxt 4 scaffold (`nuxt.config.ts` already lists `@nuxtjs/i18n`, `@nuxtjs/tailwindcss`, `shadcn-nuxt`, Pinia, Prisma, SEO). Almost no app UI exists yet (`app/app.vue` only). Specs and constitution describe a full shop; Figma Atrr now supplies Landing `9:2` and Components `33:12`. See `proposal.md` for why this change exists.

`CONTEXT.md` already defines **Unavailable** as an admin withdrawal from purchase (not stock), which this design aligns with products/inventory deltas.

## Goals / Non-Goals

**Goals:**

- Wire Figma tokens from Components `33:12` into Tailwind `:root` / theme and shadcn-vue defaults.
- Implement storefront composites from Components; landing composition from `9:2`.
- Lock `fa` default + `en`, full RTL/LTR, shared by admin.
- Admin panel: same tokens; stock shadcn-vue when undesigned.
- Data model for perfume `unavailable`; catalog list behavior; buyer mark; price-range filter; empty states.
- Amend constitution (MINOR 3.1.0 → 3.2.0) for i18n/RTL, Figma node SoT, admin UI, responsive-without-mobile-frames.
- Provide an implementation-ready task list covering every capability.

**Non-Goals:**

- Designing or pixel-matching a bespoke admin marketing UI.
- Waiting for full mobile page frames or Farsi Figma variants.
- Changing Zarinpal/`PaymentProvider` protocol behavior.
- Reintroducing stock tracking.
- Building a landing product slider (removed until Figma provides one).

## Decisions

### 1. Token injection path

**Choice:** Extract CSS variables from Figma Components (via Figma MCP `get_variable_defs` / design context) into a single CSS entry (e.g. `assets/css/tokens.css` or Tailwind `@theme`) and map them to shadcn-vue semantic tokens (`--background`, `--primary`, `--destructive`, `--success`, etc.).

**Alternatives:** Hand-copy hex into components (rejected — Principle VI); keep interim tokens forever (rejected).

### 2. Component strategy

**Choice:** Add shadcn-vue primitives first (Button extracted from Figma usage, Input, Checkbox, Switch, Dialog, Badge/Toggle, Accordion, Sonner). Build app composites (`AppHeader`, `ProductCard`, `ShopProduct`, `FaqItem`, …) that compose those primitives to match Figma sets on `33:12`.

**Alternatives:** Fork Figma-exported Vue (rejected — not in stack); only use stock shadcn look (rejected for storefront).

### 3. i18n bootstrap

**Choice:** `@nuxtjs/i18n` with `defaultLocale: 'fa'`, strategy that persists locale, `dir` from locale (`rtl` for `fa`, `ltr` for `en`). Ignore `Accept-Language` on first visit (`detectBrowserLanguage: false` or equivalent).

**Alternatives:** Browser detect (rejected — Q15); LTR-only with translated strings (rejected — Q7).

### 4. Unavailable flag

**Choice:** Boolean (or enum) on perfume, e.g. `unavailableAt` / `isUnavailable`. No stock tables. Catalog queries return unavailable rows; UI uses Shop product Unavailable / Compact variants; add-to-cart rejected server-side.

**Alternatives:** Hide from all lists (rejected — Q14 B); treat as soft-delete 404 (rejected).

### 5. Buyer mark

**Choice:** Computed at read time: author has ≥1 order line for that perfume on an order in `paid` or later successful path (not unpaid/`payment_failed` without pay). Badge only; reviews remain open without purchase.

**Alternatives:** Purchase required to review (rejected — Q13).

### 6. Admin panel

**Choice:** Route group under admin path; same CSS tokens; shadcn Sidebar/Table/Form patterns; undesigned controls stay default shadcn under tokens. Hidden via existing 404-for-non-admin auth rule.

**Alternatives:** Separate admin theme (rejected — Q4).

### 7. Constitution amendment (apply with tasks)

Bump to **3.2.0**. Expand Principle VI with Figma node SoTs (`33:12`, `9:2`), responsive-without-mobile-frames, and pointer to admin-panel. Add Principle (or subsection) for i18n: `fa` default, `en` supported, RTL/LTR. Add Design System Governance / Technology Stack notes for admin UI without Figma. Sync Impact Report lists all modified specs plus new `internationalization` and `admin-panel`.

### 8. Constitution Check

| Principle | Status |
| --- | --- |
| I Minimal First | OK — no new gateways/sagas; unavailable is one flag |
| II Guest browse / auth purchase | OK — unchanged |
| III Unlimited supply | OK — unavailable ≠ stock |
| IV Order state machine | OK — buyer mark reads states only |
| V Payment abstraction | OK — UI/locale only |
| VI Mobile-first token UI | Expanded — Figma SoT + derived mobile |
| VII Security | OK — no secret/PCI change |
| VIII SEO/perf | OK — About SSR kept; responsive added |
| IX Models before impl | Tasks specify perfume unavailable field before UI that depends on it |
| X TS/Nuxt architecture | OK |
| XI Vue Query / same-origin | OK — when API tasks land |

## Risks / Trade-offs

- [Derived mobile ≠ future Figma mobile] → Mitigation: accept derived layouts now; when mobile frames arrive, treat as token/component review per design-system spec.
- [RTL bugs with absolute Figma layouts] → Mitigation: prefer logical CSS (`ms`/`me`, `start`/`end`); visual QA in `fa` and `en`.
- [Buyer mark query cost] → Mitigation: compute on review list endpoint with indexed order-line lookup; defer caching until measured.
- [Large task surface] → Mitigation: tasks ordered foundation → design-system → i18n → landing → domain verticals → admin.

## Migration Plan

1. Amend constitution 3.2.0 and keep delta specs in this change until archive.
2. On apply: tokens → shadcn primitives → composites → i18n → landing → remaining sections per `tasks.md`.
3. Archive change to sync main specs after implementation (or after planning approval if team archives early — prefer after apply).
4. Rollback: revert token CSS and locale config; unavailable flag remains backward-compatible if default available.

## Open Questions

None that block specs or tasks. Minor copy for FAQ/Footer/About can be filled during implementation from Figma English strings + Farsi translations owned by the shop.
