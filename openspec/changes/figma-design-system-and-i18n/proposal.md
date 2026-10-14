# Proposal

## Why

The shop is still a Nuxt scaffold with no imported Figma theme, no locked i18n/RTL rules, and landing/catalog specs that disagree with the Atrr Figma file. Before implementation, constitution and specs must align with the Figma Landing and Components pages, Farsi-first RTL, responsive UI without mobile frames, and an admin panel that reuses shadcn-vue without its own design file.

## What Changes

- Import the Figma design system from the Components page (`33:12`) into Tailwind CSS variables and shadcn-vue theme settings; build storefront UI from those components.
- Rewrite the landing requirements to match Landing / Desktop / Light (`9:2`), mapping search, categories, contact, and social onto Header/Footer/Hero where the chrome already covers intent.
- Add first-class internationalization: default locale `fa` (ignore browser on first visit), support `en`, full RTL for `fa` and LTR for `en`.
- Require mobile-first responsive layouts derived from desktop Figma plus Mobile nav / Compact variants; absence of full mobile page frames is not a blocker.
- Admin panel has no Figma design: same imported tokens + shadcn-vue; any admin-only control without a specific design uses stock shadcn-vue as-is.
- Introduce an admin **unavailable** flag on perfumes (not stock): unavailable perfumes remain visible in lists in an unavailable state and are not orderable; reviews stay readable and submittable.
- Extend catalog and reviews requirements for Figma extras: price-range filter, buyer mark on reviews, and empty states.
- Keep a dedicated About page (Footer link); contact and social live in the Footer.
- **BREAKING** (spec-level): landing section list no longer requires a product slider-first layout, separate best-sellers landing section, or landing-only about/contact blocks as currently written — those are replaced by the Figma composition and Header/Footer mapping.
- Amend constitution (MINOR) for i18n/RTL, Figma node sources of truth, admin UI without Figma, and responsive-without-mobile-frames rules.

## Capabilities

### New Capabilities

- `internationalization`: Default `fa`, supported `en`, RTL/LTR, locale bootstrap, and bilingual UI string rules.
- `admin-panel`: Admin UI without Figma — shared tokens, shadcn-vue, stock primitives when undesigned, responsive admin chrome.

### Modified Capabilities

- `design-system`: Figma Components page `33:12` and Landing `9:2` as sources of truth; token import into Tailwind/shadcn-vue; responsive derivation rule.
- `landing`: Align sections and behavior with Figma `9:2` and Header/Footer mapping.
- `products`: Unavailable flag and orderability rules.
- `inventory`: Clarify that unavailable is not stock and remains allowed.
- `catalog-browsing`: Show unavailable in lists; price-range filter; empty states.
- `reviews`: Buyer mark badge; empty states; unavailable perfume still reviewable (already partly covered — tighten with badge).
- `seo-and-performance`: About page remains SSR; public UI must meet responsive acceptance with derived mobile layouts.
- `authentication`: Sign-in UI from Figma Components (dialog variants); empty/error states.
- `cart`: Empty cart state from Figma; responsive cart UI from Components.
- `profile`: Empty states for addresses, orders, favorites, wallet; profile nav from Components.
- `orders`: Order status/card/filter UI requirements tied to Components; empty orders state.
- `payments`: No behavioral gateway change; UI copy/locale and shared checkout field components only where requirements need stating.
- `admin-accounts`: Admin panel screens use admin-panel + design-system rules (permission behavior unchanged; UI constraint added).

## Impact

- Planning: constitution MINOR amendment; delta specs under this change; full `tasks.md` covering every capability section.
- Code (on apply): greenfield Nuxt app (`nuxt.config.ts` already lists `@nuxtjs/i18n`, `@nuxtjs/tailwindcss`, `shadcn-nuxt`) — wire tokens, shadcn components, locales, landing, and subsequent shop/admin UI per tasks.
- Dependencies: shadcn-vue components as needed, Sonner (toasts in Figma), Vue Query still per constitution when data fetching lands.
- Figma: [Landing `9:2`](https://www.figma.com/design/CC2UAvtrSVZeDoH9pWni5m/Atrr?node-id=9-2), [Components `33:12`](https://www.figma.com/design/CC2UAvtrSVZeDoH9pWni5m/Atrr?node-id=33-12).
