# Proposal

## Why

The landing page exists but does not match Figma Landing / Desktop / Light (`9:2`): black hero with arched product carousel, pill header nav, standalone search, filter tabs on Popular, note cloud, FAQ accordion, and four-column footer. Interactive chrome also still mixes raw HTML (`select`, ad-hoc buttons) with partial shadcn usage, which conflicts with constitution Principle VI.

## What Changes

- Rebuild the public landing composition to match Figma `9:2` section order and visual structure (Header → Hero carousel → Search → Popular with category filters → Why this house → Choose a note → FAQ → Footer), using existing shop components where they map to Figma nodes.
- Restyle Header / Footer / ProductCard / SearchField / NoteChip / WhyCard / FaqItem to the Figma light frame (large radii, pill nav, black hero surface) via tokens — not forked one-off palettes.
- Require and install missing shadcn-vue primitives used on landing and shared chrome: **Card**, **Select**, **Popover**, **Drawer** (mobile cart / filters), keeping **Button**, **Input**, **Dialog**, **Accordion**, **Label** as the only interactive building blocks for those patterns.
- Wire locale switching and cart affordances through Select / Popover / Drawer instead of native `<select>` or hand-rolled panels.
- Keep i18n (fa default RTL, en LTR), SSR/SEO, and catalog search/filter behavior unchanged at the API level.

## Capabilities

### New Capabilities

_(none)_

### Modified Capabilities

- `landing`: Tighten composition to Figma `9:2` (hero carousel, search band, Popular filters, notes cloud, FAQ, footer columns) and require shadcn primitives for landing interactive controls.
- `design-system`: Require Card, Select, Popover, and Drawer in the storefront shadcn set; forbid native form controls and hand-rolled overlays where those primitives cover the pattern.

## Impact

- Pages: `app/pages/index.vue`, possibly About link targets already present.
- Layout/chrome: `app/layouts/default.vue`, `ShopHeader`, `ShopFooter`, `ShopMobileNav`, `CartDropdown`, `SignInDialog`, `SearchField`.
- Shop components under `app/components/shop/*` aligned to `figma-map.ts`.
- New UI under `app/components/ui/{card,select,popover,drawer}/`.
- Locales copy for hero eyebrow, filter tabs, footer columns.
- No Prisma / API schema changes expected; product list endpoints already used for Popular.
