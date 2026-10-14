# Tasks

## 1. shadcn primitives

- [x] 1.1 Add shadcn-vue **Card** (and CardHeader/CardTitle/CardContent as needed) under `app/components/ui/card` — verify components import without error
- [x] 1.2 Add shadcn-vue **Select** under `app/components/ui/select` — verify a Select renders options and emits value changes
- [x] 1.3 Add shadcn-vue **Popover** under `app/components/ui/popover` — verify open/close and outside dismiss
- [x] 1.4 Add shadcn-vue **Drawer** under `app/components/ui/drawer` — verify open/close on a narrow viewport
- [x] 1.5 Confirm existing **Button**, **Input**, **Label**, **Dialog**, **Accordion**, **Badge** remain the only interactive building blocks for those patterns on landing chrome — verify no new native `<select>` / hand-rolled modal is introduced in touched files

## 2. Header, cart, locale

- [x] 2.1 Restyle `ShopHeader` to Figma pill nav (Home, Shop, About, FAQ), brand mark, Login **Button**, cart control — verify layout matches Figma header structure on desktop
- [x] 2.2 Replace Header locale native `<select>` with shadcn **Select** — verify switching fa/en updates `locale` and `dir`
- [x] 2.3 Refactor cart panel to **Popover** on `md+` and **Drawer** below `md` (shared cart content) — verify cart opens correctly at both breakpoints
- [x] 2.4 Keep SignIn flow on shadcn **Dialog** (`SignInDialog`) — verify Login opens the dialog

## 3. Landing composition (`9:2`)

- [x] 3.1 Add `LandingHero` / `HeroCarousel` with dark rounded surface, eyebrow, headline, body, CTA **Button**, prev/next controls, and product arches — verify Hero is the first content region after Header on `/`
- [x] 3.2 Place landing **SearchField** (Input-based) band below Hero — verify submit navigates to catalog search
- [x] 3.3 Rebuild Popular section with eyebrow/title, Women/Men/Cold/Warm filter pills, and Card-based `ProductCard` grid (featured + cards as feasible) — verify filter changes the listed products and empty state works
- [x] 3.4 Restyle Why this house with three Card-based `WhyCard`s — verify three cards render with i18n copy
- [x] 3.5 Rebuild Choose a note as a NoteChip/NotePill cloud linking to note filters — verify activating a note reaches catalog filtered by that note
- [x] 3.6 Keep FAQ on Accordion/`FaqItem` with the four required topics — verify all four Q&As exist in fa and en
- [x] 3.7 Rebuild `ShopFooter` to four columns (brand, Shop, Visit, Account) plus contact/social — verify About and social links work

## 4. Copy, tokens, map

- [x] 4.1 Update `fa.json` / `en.json` keys for hero eyebrow, Popular filters, footer columns, and any new strings — verify no missing-key warnings on `/` in both locales
- [x] 4.2 Adjust tokens only if Figma radii/surfaces need it; do not hardcode hex in components — verify landing classes use CSS variables / Tailwind theme tokens
- [x] 4.3 Update `figma-map.ts` if new landing subcomponent node IDs are used — verify map still references `9:2` and Header/product/note/faq nodes

## 5. Verification

- [x] 5.1 Smoke `/` in fa (RTL) and en (LTR) at desktop and ~375px width — verify section order and mobile nav do not overlap content
- [x] 5.2 Smoke Header cart Popover/Drawer, locale Select, Login Dialog, landing search, Popular filters — verify each interaction works without console errors
- [x] 5.3 Run `openspec validate landing-figma-fidelity --strict` — verify exit 0
