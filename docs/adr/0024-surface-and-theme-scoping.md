# ADR-0024: Surface and theme scoping

- **Status:** Accepted
- **Date:** 2026-10-18
- **Deciders:** Product owner (wayfinder surface/theme ticket)
- **Supplements:** ADR-0012 (does not supersede it)

## Context

ADR-0012 separates admin (shadcn defaults) from storefront (Figma tokens). Shared-cached SEO pages (ADR-0023) mean the `<html>` class cannot depend on a per-request cookie, portals must follow the surface, and the Figma `Shop` collection needs a namespace that does not overwrite shadcn variables.

## Decision

- **Light/dark:** `@nuxtjs/color-mode` is the only mechanism: a static inline pre-paint script reads `localStorage` and sets `dark` on `<html>` (`classSuffix: ''`, no cookie, default preference `system`, one preference for both surfaces, two-state switch). The `screen-preferences` appearance fields are removed.
- **Surface selector:** `data-surface="storefront|admin"` on `<html>`, computed by one pure `surfaceForPath(path)` (strip locale prefix; first segment `admin` means admin). Moving between surfaces is a full page load. `error.vue` always renders `storefront`. Without the attribute, CSS falls back to the admin shadcn contract.
- **Tokens:** `--shop-*` variables (21 tokens from the Figma `Shop` collection, four shadows, `--shop-scrim`, `--shop-ring`) defined under `html[data-surface="storefront"]`; admin values stay at `:root`/`.dark`. One selector-scoped bridge under the storefront surface re-points shadcn semantic variables at the shop tokens so primitives, portals and the Toaster follow the surface. Radius and fonts are not bridged. This scoped override bends the literal wording of Constitution VI and is recorded in `token-implementation.md`.
- **Fonts:** self-hosted Inter and Vazirmatn 400/500/600; no Google Fonts; `--shop-font-sans` follows `:lang`.
- **Inert shadcn-vue variants:** copy the nine upstream `data-*` `@custom-variant` blocks into `tailwind.css`; set `components.json` `rtl: true` before adding primitives.

## Alternatives considered

- Cookie-driven theme class: breaks shared caching.
- Globally replacing shadcn tokens: violates the admin/storefront boundary of ADR-0012.

## Consequences

- Positive: correct first paint on cached HTML, one theme source, no portal leaks.
- Negative: the bridge is a scoped exception to a literal constitution sentence; Figma `line` contrast is below 3:1 for input boundaries (kept as drawn, flagged to the owner).
