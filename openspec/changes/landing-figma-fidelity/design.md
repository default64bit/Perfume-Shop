# Design

## Context

See proposal.md — Why. Current landing (`app/pages/index.vue`) is a simplified hero + popular row + why + notes + FAQ; Header still uses a native `<select>` for locale and a custom cart panel. Figma MCP auth was unavailable during planning; composition is grounded in the provided Landing / Desktop / Light frame export for node `9:2` plus existing `figma-map.ts` node IDs and tokens in `app/assets/css/tokens.css`. Constitution Principle VI requires shadcn-vue for interactive UI.

## Goals / Non-Goals

**Goals:**

- Match Figma `9:2` section order and key visual structure using existing shop components.
- Complete the shadcn set with Card, Select, Popover, Drawer; route Header/cart/locale/forms through them.
- Keep catalog APIs and i18n strategy unchanged.

**Non-Goals:**

- Admin CMS for hero carousel curation (deferred).
- Pixel-perfect recreation of every Figma asset photo (use NuxtImg + placeholders / product images).
- Rebuilding admin panel UI in this change.
- New backend entities.

## Decisions

### 1. Composition owned by `index.vue`, chrome by layout

**Choice:** Keep `default` layout responsible for Header / Footer / Mobile nav / SignIn Dialog / Toaster. Landing page owns Hero → Search → Popular → Why → Notes → FAQ only.

**Alternatives:** Embed Header inside the page (rejected — breaks shop routes sharing chrome).

### 2. Hero carousel as a small shop component

**Choice:** Add `HeroCarousel.vue` (or `LandingHero.vue`) fed by `/api/v1/products` (popular or newest). Prev/next are shadcn **Button** (ghost/icon). Price chips use **Badge**.

**Alternatives:** Third-party carousel lib (rejected for MVP — CSS scroll-snap + buttons is enough).

### 3. shadcn primitives via shadcn-nuxt CLI / hand-roll matching existing ui style

**Choice:** Add `card`, `select`, `popover`, `drawer` under `app/components/ui` in the same Reka-UI style as existing Button/Dialog/Input. Prefer `npx shadcn-vue@latest add` when registry works; otherwise hand-roll parity with existing files.

**Alternatives:** Keep native select + absolute cart (rejected — conflicts with Principle VI and user requirement).

### 4. Cart: Popover desktop / Drawer mobile

**Choice:** Refactor `CartDropdown` to wrap Popover on `md+` and Drawer below `md`, sharing cart line content.

**Alternatives:** Dialog-only cart (heavier); single Popover everywhere (poor mobile).

### 5. Popular filters are client tabs over the same popular endpoint

**Choice:** Filter chips (Women/Men/Cold/Warm) call existing category query params or client-filter returned popular list. Prefer `useFetch` with reactive `category` query.

**Alternatives:** Separate best-sellers block (out of Figma scope).

### 6. Visual tokens

**Choice:** Stretch radius tokens if needed (`--radius-full` already exists). Hero dark surface uses `bg-primary text-primary-foreground` (already mapped to near-black / white) rather than new hex. Soft page background already `#f3f1ee` via `--background`.

**Alternatives:** Parallel landing-only CSS (rejected).

## Risks / Trade-offs

- [Figma MCP unavailable] → Mitigation: implement from provided frame + `figma-map.ts`; optional token pass when MCP works.
- [shadcn registry 403] → Mitigation: hand-roll Card/Select/Popover/Drawer like existing ui components.
- [Hero images missing] → Mitigation: product `imageUrl` or muted placeholder arches; no fake div “screenshots”.
- [Overlap with open change `figma-design-system-and-i18n`] → Mitigation: this change supersedes landing composition deltas; archive/sync carefully so landing requirements do not double-apply conflicting REMOVED/ADDED pairs.

## Migration Plan

1. Install UI primitives; refactor Header cart/locale without changing routes.
2. Rebuild landing sections behind the same URLs (`/`).
3. Update fa/en copy keys for hero eyebrow, Popular filters, footer columns.
4. Visual smoke on `/` fa+en, mobile width, cart Popover/Drawer, SignIn Dialog.

## Open Questions

- Exact social profile URLs and contact phone/email — use env or i18n placeholders until content is provided.
- Whether Header pill includes only Home/Shop/About/FAQ (Figma) or also retains category shortcuts — default to Figma pill set; categories live in Popular filters + Footer Shop column.
