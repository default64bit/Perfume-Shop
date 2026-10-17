# Figma inventory for the storefront and admin shell

Resolves GitHub issue #11 (child of map #10). Findings only. Nothing in `.specs/`, `app/`, or any other repo file was changed.

- Figma file: `CC2UAvtrSVZeDoH9pWni5m` ("Atrr"), inspected 2026-10-17 through the Figma MCP.
- Sources used, all read-only: `get_metadata` (pages, Components canvas `33:12`, pages `0:1` and `1:2`), `get_variable_defs` (Header `33:13`), `search_design_system`, `get_libraries`, `get_screenshot` (Header `33:62`, Brands menu `21:2`), `get_code_connect_map` (Header `33:13`), and `use_figma` with **read-only** Plugin API scripts. The scripts read variable collections (`getLocalVariableCollectionsAsync`), local text/effect/paint styles, node trees, fills, strokes, radii, layout and text segments. Nothing was written to the Figma file.
- `get_design_context` was **not** called. The ticket only needs facts, and no UI code was written. The `figma:figma-design-to-code` and `figma:figma-use` skills were loaded as prerequisites anyway.
- Values below are verbatim from Figma unless a cell says "proposed" or "inferred". Contrast ratios were computed locally from the Figma hex values.

## 1. Headline findings (read these first)

1. **There is exactly one variable collection, `Shop`, with two modes, `Light` and `Dark`.** It has 24 variables. There are **no local text styles, effect styles, or paint styles**. Shadows, type sizes, and most spacing are literal values on nodes.
2. **The variable names are NOT shadcn names.** They are `bg`, `surface`, `ink`, `muted`, `line`, `inverse`, `inverseInk`, `soft`, `popover`, `radius/card` and so on. The shadcn-style names (`--background`, `--card`, `--foreground`, `--primary`, ...) exist only as each variable's **WEB code syntax**, which is what `get_variable_defs` returns. This corrects the map note that says "the file uses shadcn-style names such as `--primary`". The code-syntax names collide with the admin's default shadcn variables, so the `--shop-*` layer (map decision 10) must **rename** them. Do not import the code syntax as is.
3. **Light/Dark is modelled by explicit mode on each top-level frame**, for example `Landing / Desktop / Dark` has the `Dark` mode set. Components on the `Components` canvas carry no explicit mode, so they follow the page mode and render as Light.
4. **Fonts: Figma uses only Inter** (Regular 400, Medium 500, Semi Bold 600). There is **no Persian text and no Vazirmatn anywhere in the file** (0 of 5,028 text nodes on the Landing canvas contain Arabic-script characters). The repo's Persian font choice (Vazirmatn) is an owner/code decision with no Figma source. See section 6.
5. **No RTL or Persian frames, no tablet frames, no hover/focus/pressed variants, and no Code Connect mappings** exist. All frames are English LTR at 1440 (desktop) or 390 (mobile).
6. Several shell pieces are drawn only partially or with inconsistent construction. See section 5 for the full list. The ones most likely to affect specs are:
   - The Header "Signed in" variants render wrongly (Home variant in dark colors on a light canvas, Shop variant's avatar is washed out).
   - The catalog menu uses hardcoded hex instead of variables.
   - The mobile top bar has only the logo.
   - There is no avatar menu, no language or theme control, and no 404 or admin frames.
7. The repo's existing `app/assets/css/theme-shop.css` (in the worktree's git HEAD) mirrors Figma by overriding global shadcn variables under `.theme-shop`. This contradicts the token-isolation rule in `.specs/design-system/token-implementation.md`. Its dark values also drift from Figma (section 3.4).

## 2. Pages and frame inventory

| Figma page | Node | Content | Relevance to the shell |
|---|---|---|---|
| Design V1.0 | `0:1` | Text-only state map (sections 00-09: Read me, Landing, Catalog, Perfume, Cart, Sign in, Checkout, Payment, Profile, Order). Each frame has only "Flow / State / What this state shows" text. | Behavior notes only. The Sign in section names six states: Phone, Code, Wrong code, Code expired, **Resend waiting**, **Checkout blocked**. Only the first four are drawn visually (see 5.2). The Read me says admin "uses the basic shadcn style" and "visual design comes later, then a mobile version". |
| Benchmark and Design Style Refrences | `1:2` | Idea boards and Dribbble reference screenshots (e.g. "Drop Menu Idea 1" `12:7`). | Inspiration only. Contents not analysed. |
| Landing | `8:2` | More than 100 top-level frames (1440 or 390 wide), mostly in Light and Dark pairs. | Section 2.2. |
| Components | `33:12` | About 40 top-level component sets or components (section 4). | Section 4. |

### 2.1 Breakpoints and layout evidenced by frames

| Fact | Value | Evidence |
|---|---|---|
| Desktop frame width | 1440 | All `* / Desktop / *` frames, header `33:15`. |
| Mobile frame width | 390 | `Shop / Mobile / *` (`56:1212`), `Perfume / Mobile / *`, `Toast / Mobile / *`. |
| Tablet frame | none | No frame between 390 and 1440. A tablet breakpoint is **not evidenced**. |
| Desktop page gutter | 64 (variable `space/page`) | Header padding `20/64/20/64`, footer `48/64/36/64`, menu slot `0/64/0/64`. Content width is 1312. |
| FAQ section gutter | 240 | `FAQ` section padding `0/240/80/240` (landing only). |
| Desktop header | height 87, padding `20/64`, logo left, pill navbar centered, actions right | `33:15`. |
| Mobile gutter | 16 (body), 20 (header) | `Shop body` padding `8/16/95/16`, mobile header `14/20/14/20`. The 95 px bottom padding clears the floating tab bar. |
| Mobile top bar | 390 x 60, **logo only** | `Shop / Mobile / Light` > `Header` (`56:1212`). |
| Mobile bottom nav | 358 wide (16 px side margins), 67 high, fully rounded, floating over content | `Mobile nav` set. |
| Language | All frames are English LTR. No Persian or RTL frames exist. | Text census. |

### 2.2 Landing-canvas frames relevant to the shell

Every frame exists as Light and Dark. Dark is expressed through the explicit frame mode.

| Frame (Light node) | Dark node | Size | Shell content |
|---|---|---|---|
| `Landing / Desktop / *` `9:2` | `10:2` | 1440x3166 | Header instance, Hero, Popular, Why pick us, Notes, FAQ, **Footer `9:233`**. |
| `Catalog menu / Brands / *` `21:2` | `25:10` | 1440x469 | Header (Shop active) + Menu slot > Catalog menu (side list + divider + Brands grid). |
| `Catalog menu / Notes / *` `21:76` | `25:84` | 1440x565 | Same, Notes grid. |
| `Catalog menu / Popular / *` `21:150` | `25:166` | 1440x629 | Same, Popular product grid. |
| `Cart dropdown / *` `29:2` | `29:91` | 1440x744 | Page backdrop, header, scrim, cart trigger, `Cart dropdown` instance (420x603). |
| `Cart dropdown / Empty / *` `171:9015` | `171:9304` | 1440x744 | Same, empty dropdown (420x254). |
| `Sign in / Phone / *` `44:846` and Code `44:848`, Wrong code `44:850`, Expired `44:852`, Too many attempts `44:854` | `44:856`, `44:858`, `44:860`, `44:862`, `44:864` | 1440x900 each | Page backdrop + `Stage` (scrim) + centered `Sign-in dialog` instance. |
| `Toast / Desktop / *` `167:8982`, `Toast / Mobile / *` `167:8983` | `167:9120`, `167:9129` | 1440x760, 390x760 | Header + a stack of six toasts (356 wide, 12 px gap). |
| `Shop / Mobile / *` `56:1212`, `Shop / Empty / Mobile / *` `171:10017` | `56:1380`, `171:10157` | 390x1165, 390x808 | Mobile top bar + floating `Mobile nav`. |

Not drawn: any mobile landing page, mobile sign-in, mobile cart, mobile mega-menu, or mobile footer.

## 3. Variables and tokens

### 3.1 Collection `Shop` (id `VariableCollectionId:8:3`), modes `Light` (default) and `Dark`

Local, not remote. All 24 variables, with scope, WEB code syntax, and values per mode. `->` means an alias to another variable in the same collection.

**Color (17)**

| Figma variable | Scopes | Figma WEB code syntax | Light | Dark | Role (inferred from usage) |
|---|---|---|---|---|---|
| `bg` | fill, shape fill, text fill, stroke | `var(--background)` | `#f3f1ee` | `#0e0e0e` | Page background. |
| `surface` | same | `var(--card)` | `#ffffff` | `#171717` | Card, footer, navbar pill, search field, toast. |
| `ink` | same | `var(--foreground)` | `#161616` | `#f6f3ee` | Primary text. |
| `muted` | same | `var(--muted-foreground)` | `#6e6964` | `#a39e96` | Secondary text, placeholders, inactive nav labels. |
| `line` | same | `var(--border)` | `#e4e0da` | `#2c2c2c` | 1 px borders and strokes. |
| `inverse` | same | `var(--primary)` | `#161616` | `#f6f3ee` | Primary button fill, active nav pill, logo mark, avatar. |
| `inverseInk` | same | `var(--primary-foreground)` | `#ffffff` | `#161616` | Text on `inverse`. |
| `soft` | same | `var(--muted)` | `#f7f5f2` | `#22201e` | Inputs, OTP digits, active mobile tab, close button, empty-state disc. |
| `popover` | frame fill, shape fill | `var(--popover)` | -> `surface` | -> `surface` | Dialog, dropdown, mega menu, mobile nav. |
| `popoverForeground` | text fill | `var(--popover-foreground)` | -> `ink` | -> `ink` | Text on popover. |
| `cardForeground` | text fill | `var(--card-foreground)` | -> `ink` | -> `ink` | Text on card. |
| `secondary` | frame fill, shape fill | `var(--secondary)` | -> `surface` | `#2a2a2a` | Brand card, menu product, note disc. Light is **white**, Dark is **raised grey**. |
| `secondaryForeground` | text fill | `var(--secondary-foreground)` | -> `ink` | -> `ink` | Text on secondary. |
| `destructive` | shape fill, text fill, stroke | `var(--destructive)` | `#9c3b32` | `#f0b4ae` | Error text, wrong-code digit border, error toast bar. |
| `success` | fill, text, stroke | `var(--success)` | `#2e9e61` | `#2e9e61` | Success toast bar. Same in both modes. |
| `warning` | same | `var(--warning)` | `#d49129` | `#d49129` | Warning toast bar. Same in both modes. |
| `info` | same | `var(--info)` | `#3b6ed9` | `#3b6ed9` | Info toast bar. Same in both modes. |

**Float (7)** (identical in both modes)

| Figma variable | Scope | Figma WEB code syntax | Value | Used for |
|---|---|---|---|---|
| `radius/card` | corner radius | `var(--radius-md)` | 16 | Cards, inputs, OTP digits, photos in cart lines. |
| `radius/panel` | corner radius | `var(--radius-lg)` | 28 | Dialog, cart dropdown, mega menu. |
| `radius/pill` | corner radius | `var(--radius-full)` | 999 | Buttons, navbar, nav items, search field, mobile nav, avatar. |
| `space/2` | gap | `var(--spacing-2)` | 8 | Bound to `itemSpacing` on 18 nodes in the Components page. |
| `space/3` | gap | `var(--spacing-3)` | 12 | Same. |
| `space/4` | gap | `var(--spacing-4)` | 16 | Same. |
| `space/page` | gap | `var(--spacing-page)` | 64 | Desktop page gutter. |

Binding census on the Components page (1,836 nodes): `fills` 837 bound, `strokes` 594, the four corner radii 199 each, `itemSpacing` 18. Padding, width and height are never bound.

**Code-syntax collisions to resolve in the token ticket (#18):**
- Every `var(--background|card|foreground|muted-foreground|border|primary|primary-foreground|muted|popover|popover-foreground|card-foreground|secondary|secondary-foreground|destructive)` is also a default shadcn variable the admin uses. Importing them verbatim would restyle the admin.
- `--radius-md`, `--radius-lg` and `--radius-full` are shadcn/Tailwind theme keys. In shadcn defaults `--radius-md` is a small calc of `--radius` (about 8 px), not 16. `--success`, `--warning`, `--info`, `--spacing-2|3|4|page` are not shadcn defaults but are unprefixed.
- `--shop-*` mapping proposal: kebab-case the Figma variable name, so `bg` -> `--shop-bg`, `inverseInk` -> `--shop-inverse-ink`, `radius/card` -> `--shop-radius-card`, `space/page` -> `--shop-space-page`. This is a **proposal**. The decision belongs to #18.

### 3.2 Token mapping table (paste-ready for `component-inventory.md`)

Literal values stay in the CSS file, per the inventory instructions. The "CSS custom property" column is a **proposal**. Status for all rows: `discovered`.

| Figma collection / variable | Figma mode | Semantic meaning | CSS custom property (proposed) | Tailwind v4 alias (proposed) | Used by | Status / notes |
|---|---|---|---|---|---|---|
| Shop / `bg` | Light, Dark | Page background | `--shop-bg` | `bg-shop-bg` | Header, page, mobile top bar | discovered |
| Shop / `surface` | Light, Dark | Card/pill/search/toast surface, footer | `--shop-surface` | `bg-shop-surface` | Navbar pill, search field, toast, footer, cart-icon button | discovered |
| Shop / `ink` | Light, Dark | Primary text | `--shop-ink` | `text-shop-ink` | All text, cart-icon button 3 px stroke | discovered |
| Shop / `muted` | Light, Dark | Secondary text | `--shop-muted` | `text-shop-muted` | Helper text, placeholders, inactive mobile-tab labels | discovered |
| Shop / `line` | Light, Dark | Border/stroke | `--shop-line` | `border-shop-line` | Navbar, inputs, dialog, popovers, footer top | discovered. Contrast vs `bg` is only 1.17:1 (Light) and 1.38:1 (Dark). See 5.4 |
| Shop / `inverse` | Light, Dark | Primary action fill | `--shop-inverse` | `bg-shop-inverse` | Login button, active nav pill, logo mark, avatar, primary CTAs | discovered. Figma's name is `inverse`, shadcn's is `primary` |
| Shop / `inverseInk` | Light, Dark | Text on `inverse` | `--shop-inverse-ink` | `text-shop-inverse-ink` | Same | discovered |
| Shop / `soft` | Light, Dark | Recessed fill | `--shop-soft` | `bg-shop-soft` | Inputs, OTP digits, close button, active mobile tab | discovered |
| Shop / `popover` | Light, Dark (alias to `surface`) | Overlay surface | `--shop-popover` | `bg-shop-popover` | Dialog, cart popover, mega menu, mobile nav | discovered |
| Shop / `popoverForeground`, `cardForeground`, `secondaryForeground` | Light, Dark (alias to `ink`) | Foreground pairs | `--shop-popover-foreground`, `--shop-card-foreground`, `--shop-secondary-foreground` | `text-shop-*-foreground` | Overlays, cards | discovered. Pure aliases of `ink`, so they may be collapsed |
| Shop / `secondary` | Light (alias `surface`), Dark `#2a2a2a` | Raised tile fill | `--shop-secondary` | `bg-shop-secondary` | Brand card, menu product, note disc | discovered |
| Shop / `destructive` | Light `#9c3b32`, Dark `#f0b4ae` | Error | `--shop-destructive` | `text-shop-destructive` | OTP error, error toast | discovered. Dark value is a tint, so text-only, not a fill |
| Shop / `success`, `warning`, `info` | Light = Dark | Status accents | `--shop-success`, `--shop-warning`, `--shop-info` | `bg-shop-success` ... | Toast side bar (5 px) | discovered. Used as a bar and icon, never as text. Contrast on white: success 3.40, warning 2.66, info 4.75 |
| Shop / `radius/card` | n/a | 16 px | `--shop-radius-card` | `rounded-shop-card` | Inputs, OTP digits, brand and product tiles | discovered |
| Shop / `radius/panel` | n/a | 28 px | `--shop-radius-panel` | `rounded-shop-panel` | Dialog, popover panels, mega menu | discovered |
| Shop / `radius/pill` | n/a | 999 px | `--shop-radius-pill` | `rounded-shop-pill` | Buttons, navbar, search | discovered |
| Shop / `space/2`, `space/3`, `space/4` | n/a | 8, 12, 16 px | `--shop-space-2/3/4` | spacing aliases | Auto-layout gaps | discovered. Rarely bound. Most gaps use unbound values |
| Shop / `space/page` | n/a | 64 px | `--shop-space-page` | `px-shop-page` | Desktop gutter | discovered |

### 3.3 Values that are **not** variables (hardcoded in Figma)

These are visually consistent but untokenised. The token ticket should decide whether to promote them to tokens or treat them as component-local.

**Effects.** There are no effect styles. Four shadow recipes cover the shell. All are `DROP_SHADOW`, spread 0, x 0, black with alpha:

| Recipe | y / blur / alpha | Used by (shell) |
|---|---|---|
| shadow-sm | 4 / 12 / 0.10 | Toast |
| shadow-md | 8 / 24 / 0.14 | Mobile nav (and other landing parts) |
| shadow-lg | 16 / 36 / 0.16 | Cart dropdown |
| shadow-xl | 18 / 40 / 0.16 | Sign-in dialog, catalog menu |

The Landing canvas also contains `0/28/12 a0.12`, `0/32/12 a0.08 and 0.12`, `0/40/18 a0.18`, `0/40/16 a0.16`, `0/24/8 a0.14` and a small `0/6/1 a0.65` recipe used 80 times. Those are not shell parts. Whether dark frames use different alphas was **not isolated** (the census was aggregated across both modes).

**Scrim.** Fill `#000000` at 18 % opacity plus `BACKGROUND_BLUR` radius 24, on the `Stage` (sign-in) and `Scrim` (cart) frames. The scrim is **identical in Light and Dark** and is not a variable.

**Other hardcoded colors.**
- Catalog menu (Brands, Notes, Popular): kicker text `#8a847c` in both modes. Active side-item fill `#f3f1ee` (Light) or `#2a2a2a` (Dark). Active and inactive item text `#161616` / `#6e6964` (Light) and `#f6f3ee` / `#a39e96` (Dark). Divider `#e4e0da` (Light) or `#2c2c2c` (Dark). All unbound, so the mega menu frames duplicate Light and Dark by hand.
- Landing hero uses `#111111`, `#1a1a1a`, `#e7e1d8`, `#c9c2b8`, `#fffff2` (not shell).

**Radii in use:** 999 (158 nodes), 16 (85), 12 (21), 28 (12), 10 (9), 8 (6), 5 (23, mostly toast side bar), 22, 24, 17, 20, 6, 42, 52. Only 16/28/999 are tokens. In the shell, the logo mark uses 10, catalog-menu side items use 12, menu photos 12, toast uses 8, quantity buttons use 16 on a 28 px square (a pill).

**Stroke weights:** 1 (242 nodes) is standard. The header cart button is the only 3 px ink stroke (4 nodes at weight 3, 14 at 2.5). OTP error digit uses 1.5. Several fractional weights come from icon vectors.

**Spacing values in shell frames** (all unbound): paddings 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 36, 48, 64. Gaps 0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 36.

**Control dimensions (shell):** header cart button 44x44, Login pill 41 high (padding 12/18), avatar 40, nav item 37 high (padding 10/16), navbar pill 47 high (padding 4, gap 2), primary CTA 46 high (padding 14), OTP digit 52x56 (gap 8), text input 52 high (padding 0/16, radius 16), search field 56 high, mobile tab 82x55, toast 356x64.

### 3.4 Drift of the repo's current token mirror vs Figma

`app/assets/css/theme-shop.css` at the worktree's git HEAD (`f26f071`) scopes overrides to `.theme-shop` and **overwrites global shadcn variable names** (`--background`, `--primary`, `--radius-md`, ...). This is the pattern `.specs/design-system/token-implementation.md` forbids. It also has no `--shop-*` names. HSL values are approximate conversions.

| Role | Figma Light | Repo light | Figma Dark | Repo dark |
|---|---|---|---|---|
| Page background | `#f3f1ee` | `36 14% 95%` (about `#f4f1ee`) | `#0e0e0e` | `0 0% 9%` = `#171717` **(differs)** |
| Card/surface/popover | `#ffffff` | `0 0% 100%` | `#171717` | `0 0% 12%` = `#1f1f1f` **(differs)** |
| Border/line | `#e4e0da` | `33 16% 87%` | `#2c2c2c` | `0 0% 20%` = `#333333` **(differs)** |
| Secondary | `surface` = `#ffffff` | `36 20% 96%` (about `#f8f6f3`) **(differs)** | `#2a2a2a` | `0 0% 16%` = `#292929` (about equal) |
| Muted (soft) | `#f7f5f2` | `36 20% 96%` (about equal) | `#22201e` | `0 0% 16%` = `#292929` **(differs)** |
| Destructive | `#9c3b32` | `5 51% 40%` (about equal) | `#f0b4ae` | `5 51% 45%` = darker red **(differs, wrong direction)** |
| Radius md/lg/full | 16 / 28 / 999 | 1rem / 1.75rem / 999px | same | same |

The repo also adds shadcn-only values that Figma does not define: `--accent`, `--input`, `--ring`, `--*-foreground` for success/warning/info/destructive, and all `--sidebar-*`. Figma has no focus ring, no input border distinct from `line`, and no sidebar. These are **gaps** to fill from the nearest pattern (section 5).

## 4. Components

Intended Vue paths follow `.specs/design-system/component-architecture.md`: `components/design-system/` for Figma-aligned reusable visuals, `components/shop/` for domain compositions. Nearest primitive refers to what exists in the worktree's `app/components/ui/` (accordion, badge, button, card, checkbox, data-table, dialog, drawer, input, label, popover, select, separator, sheet, sidebar, skeleton, sonner, switch, table, tooltip) plus Reka UI parts. The worktree also contains an older `app/components/shop/*` scaffold (`ShopHeader.vue`, `SignInDialog.vue`, `CartDropdown.vue`, ...), which was not analysed here. Map note says the existing scaffold is replaced, not extended.

Status for every row: `discovered`. No Code Connect mappings exist (`get_code_connect_map` returned `{}` for Header `33:13`). All Components-canvas components were drawn in Light mode only. Dark appears on the Landing canvas through explicit frame mode.

### 4.1 Shell set (detail)

| Figma page/component | Surface | Variants/states to cover | Responsive / RTL / dark requirements | Intended Vue path | Nearest shadcn-vue primitive | Gaps / source reference |
|---|---|---|---|---|---|---|
| **Header** frame `33:62`, 4 component variants: `Account=Guest, Active=Home` `33:13`, `Account=Signed in, Active=Home` `33:14`, `Account=Guest, Active=Shop` `35:4`, `Account=Signed in, Active=Shop` `77:197` | storefront | Variant axes: Account (Guest / Signed in), Active (Home / Shop). Content: Logo (36 px mark + wordmark), pill Navbar (Home, Shop, About, FAQ; active = `inverse` pill), actions (cart icon button + Login pill, or cart icon button + 40 px avatar). Height 87, padding `20/64`. No About/FAQ active variants. No hover, focus, pressed, badge, or scrolled/sticky state. | Desktop only (1440). Mobile uses the Mobile nav + a logo-only top bar. Direction untested (nav order must mirror in RTL). Dark: only via page mode. | `components/shop/ShopHeader.vue` composing `components/design-system/` (PillNav, Button, IconButton, Avatar, ShopLogo) | Button, Avatar (not in repo `ui/`), Popover for avatar menu (Dropdown Menu not in repo `ui/`) | **Signed-in variants are visually wrong** (5.1). Cart button has a 3 px ink stroke, not a normal border. No language/theme controls. |
| **Logo** (inside Header, `33:16`) | storefront | Mark (36x36, radius 10, `inverse`, letter "M") + wordmark "Logo" Semi Bold 16 | Both modes via variables. Persian wordmark unknown. | `components/design-system/ShopLogo.vue` | none | Placeholder name and mark per map decision 12. |
| **Header / Navbar** (`33:20`) | storefront | Pill container (`surface`, 1 px `line`, radius 999, padding 4, gap 2) with 4 items (padding 10/16, Medium 14). Active item `inverse` + `inverseInk`. | RTL: item order reverses. | `components/design-system/PillNav.vue` | none (Reka `NavigationMenu` for semantics) | Items fixed at Home/Shop/About/FAQ. FAQ and About hide rules are spec-side. |
| **Header / cart icon button** (`33:32`) | storefront | 44x44 circle, `surface` fill, 3 px `ink` stroke, bag icon 20 px. Opens the cart popover. | Both modes. | `components/design-system/IconButton.vue` | Button `size=icon` | No badge or count variant. No focus ring drawn. |
| **Header / Account** guest (`33:36`) | storefront | Login pill: `inverse`, text `inverseInk` Medium 14, padding 12/18, height 41. | | `components/design-system/Button.vue` (variant `primary`, size `md`) | Button | Height 41 differs from the 44/46 used by other buttons (5.5). |
| **Header / Account** signed in (`33:59`) | storefront | 40 px circle avatar with an initial (Semi Bold 15) on `inverse`. | Initial depends on a given name. Persian initial untested. | `components/design-system/Avatar.vue` | Avatar (to be added) | Initial only. No image, no user-icon fallback, no menu frame. |
| **Mobile nav** frame `102:393`, 8 variants: `Account=Guest, Active=Home/Shop/Cart/Profile` (`102:197`, `:222`, `:247`, `:272`), `Account=Signed in, Active=Home/Shop/Cart/Profile` (`102:297`, `:321`, `:345`, `:369`) | storefront | Floating tab bar 358x67, `popover` fill, 1 px `line`, radius 999, shadow-md, padding `6/8`, gap 4. Four 82x55 tabs: Home, Shop, Cart, and Login (Guest) or Profile (Signed in). Active tab: `soft` pill with `ink` label; others `muted`. Icon 22, label Medium 11. | Mobile only. RTL: order reverses. Dark: via page mode. | `components/shop/ShopMobileNav.vue` + `components/design-system/TabBarItem.vue` | none | Guest "Login" tab has no `Active=Login` variant (Profile is reused). No cart badge. Safe-area handling not drawn. |
| **Cart dropdown** `40:25` (full) and Landing `171:9015` (empty) | storefront | 420 wide; `popover`, 1 px `line`, radius 28, shadow-lg, padding `18/16`, gap 14. Full: title row "Cart / 3 bottles", lines (64x80 photo r16, name, size, price, quantity pill buttons), discount field with Apply, totals (Subtotal, Delivery, Total), Checkout CTA, guest hint. Includes a `Rose Water` line marked "Unavailable". Empty: 420x254 with Empty-state Cart. | Desktop popover. Mobile uses the `/cart` page (not drawn). | `components/shop/CartPopover.vue` (shell) | Popover | **Content is out of scope** (map). Only the shell and empty state matter now. No loading or error state. See 5.3. |
| **Cart trigger** (`Cart trigger` node in `29:2`) | storefront | 44x44 hit area, radius 80, over the header cart button | | (part of header) | | Dropdown position within the 64 px slot is not specified beyond slot padding. |
| **Sign-in dialog** frame `44:106`, 5 steps: `Step=Phone` `44:3`, `Step=Code` `44:17`, `Step=Wrong code` `44:39`, `Step=Expired` `44:62`, `Step=Too many attempts` `44:84` | storefront | Panel 420 wide, `popover`, 1 px `line`, radius 28, shadow-xl, padding `22/24/24/24`, gap 20. Title row (Semi Bold 22) + 32 px `soft` close button. Phone: copy, label "Mobile number", input, "Send code" primary CTA, helper "No password. We text you a code." Code: "Enter the code", "Sent to 0912 000 0000. It lasts 2 minutes.", **five** OTP digit boxes, Continue, "Send again in 18 seconds", "Use a different number". Wrong code: digits get a 1.5 px `destructive` border, error line "That code is wrong." Expired: error "This code has expired.", CTA becomes "Send a new code", **no resend countdown**, digits `muted`. Too many attempts: digits red, "This code was rejected after 10 tries.", "Send a new code". | Modal over a 18 % black blurred scrim. 420 fixed width, not drawn for mobile. LTR digits shown. Persian digits and RTL phone input untested. Dark via frame mode. | `components/shop/SignInDialog.vue` composing `components/design-system/` (Dialog shell, TextField, OtpField, Button) | Dialog, Input, Label (all in repo `ui/`) | OTP has five digits, matching the spec. The "Resend waiting" and "Checkout blocked" states from the Design V1.0 map have no visual frame. Missing: sending, rate-limited, network error, success. See 5.2. |
| **Search field** `61:2` | storefront | 480x56 pill, `surface`, 1 px `line`, icon 20, placeholder Regular 15 "Search perfumes, brands, and notes". Single state. | Landing/shop only (not shell header). | `components/design-system/SearchField.vue` | Input | No focus, filled, or clear state. Not part of the header. |
| **Catalog menu** frames Brands `21:2`, Notes `21:76`, Popular `21:150` (Light) and `25:10`, `25:84`, `25:166` (Dark) | storefront | Panel in a 64 px slot: `popover`, 1 px `line` (**no stroke in the Dark Brands frame**), radius 28, shadow-xl, padding `22/18`. Left rail 248 wide: kicker "CATALOG", three items Brands/Notes/Popular (236x42, radius 12, padding 12/12/12/14, Medium 15, chevron 14), spacer, "View the shop" link (Medium 13). Divider 1 px. Right panel: kicker + heading Semi Bold 22 ("Houses in the shop", "Start from a note", "Scents people keep opening"), then grid: **8 Brand cards** (230x105, gap 12), **8 Note tiles** (170x145, gap 8), **6 Menu products** (200x185, gap 12). Active rail item = hardcoded fill. | Desktop only. RTL: rail goes to the inline-start side and chevrons must flip. Dark frames exist but use hardcoded colors. | `components/shop/ShopMegaMenu.vue` + `components/shop/MenuBrandCard.vue`, `MenuNoteTile.vue`, `MenuProductCard.vue` | Popover or Reka `NavigationMenu` | Menu width differs per frame (1312, 1208, 1161) and panel height per content (334, 430, 494). There are no empty, loading, or error states. No mobile menu. See 5.3. |
| **Brand card** `35:397`, **Note** `35:401`, **Menu product** `35:406` | storefront | Brand: `secondary` fill, `line` stroke, r16, logo image + name Medium 14. Note: 104 disc (`secondary`, `line`, r52) with 84 plate image + name Semi Bold 22 (**22 px** for a tile label). Menu product: photo 178x112 r12, name Medium 14, price Regular 13 `muted`. | | `components/shop/` (menu tiles) | Card | Brand logos and note/product images are Figma image fills. Real data will not match. No hover or focus state. |
| **Landing Footer** `9:233` | storefront | Full-width `surface` band, 1 px `line` top, padding `48/64/36/64`, gap 36. Top row: About blurb (Logo wordmark, 420 px paragraph Regular 15 `muted`, link "About the house"), columns **Shop** (Women, Men, Popular, Brands), **Visit** (Notes, FAQ, Contact), **Account** (Sign in, Orders, Wallet). Base row: "Farsi is the house language. English appears where it has been written." (Regular 13 `muted`) + "Social profiles" (Medium 13 `ink`). | Desktop 1440 only. No mobile footer. RTL: columns mirror. Dark via frame mode. | `components/shop/ShopFooter.vue` | none | All copy is draft text. "Visit", "Contact", "Social profiles" and FAQ links must hide when data is absent (map decision 5). Footer has no icons. "Social profiles" is a single text item, not a list of links. See 5.5. |
| **Toast** `167:518`, 6 types: `Default` `167:477`, `Success` `167:481`, `Error` `167:488`, `Warning` `167:496`, `Info` `167:504`, `Loading` `167:512` | storefront | 356x64, `surface`, 1 px `line`, **radius 8**, shadow-sm, padding `14/16`, gap 10. Non-default types have a 5 px full-height side bar in `success`/`destructive`/`warning`/`info`/`muted` (loading) and an 18 px icon. Title Medium 13, description Regular 13 `muted`. Stack gap 12. Default has no bar or icon. | Desktop and mobile frames both use 356 width. On mobile the stack sits at the left (390-wide frame). Dark via frame mode. | `components/design-system/` wrapper over `components/ui/sonner` (vue-sonner) | Sonner | Toast placement in the viewport (corner, offset, RTL side) is not specified. The 5 px bar sits at the left, so it must flip in RTL. Radius 8 is not a token. No action button or dismiss. |
| **Empty state** `170:513`, 7 kinds: `Cart` `170:477`, `Products` `170:485`, `Addresses` `170:492`, `Orders` `170:499`, `Reviews` `170:507`, `Favorites` `172:477`, `Wallet` `172:483` | storefront | 320x172 stack, gap 12, padding `8/0`: 96 px disc (`soft`) with 40 px icon, title Medium 16, description Regular 14 `muted`. Cart: "The cart is empty" / "Add a perfume and a size. The quantity starts at one." No action button in any kind. | | `components/design-system/EmptyState.vue` | none | Needed for the cart popover. The other 6 kinds belong to later features. |
| **Buttons** (no component) | storefront | Pill buttons exist only as unnamed frames: primary = `inverse` fill, `inverseInk` text, radius 999, Semi Bold 15 (CTA, height 46, padding 14) or Medium 14 (Login, height 41, padding 12/18, nav items height 37). A second pill type is an outline pill (Landing hero, not inspected here). Close button 32 px `soft` circle. Quantity control 28 px circle on `inverseInk`. | | `components/design-system/Button.vue` | Button | **There is no Button component in Figma.** Dimensions are inconsistent (37, 41, 46). No disabled, loading, hover, or focus state exists. |
| **Text field** (`Checkout field` `105:197` and the sign-in input) | storefront | Label Medium 13 `muted`, input 48 (checkout, `surface` fill, r16) or 52 (sign-in, `soft` fill, r16), 1 px `line`, padding 0/16, text Regular 14 or 15. | | `components/design-system/TextField.vue` | Input, Label | Two variants with different fill and height. No error, focus, or disabled state in the field itself. Sign-in error is shown as red copy only. |
| **OTP field** (inside sign-in) | storefront | Row of five boxes 52x56, gap 8, `soft` fill, 1 px `line`, r16, digit Semi Bold 20. States drawn: empty ("·" placeholder), filled, error (1.5 px `destructive` border), expired (digits `muted`). | Digit direction in RTL untested. | `components/design-system/OtpField.vue` | Input (native OTP/one-time-code semantics are not in repo `ui/`) | No active or focus box. No paste behaviour (spec side). |
| **Avatar** | storefront | Only the header avatar (40 px, initial) | | `components/design-system/Avatar.vue` | Avatar | See above. |

### 4.2 Other components on the `Components` canvas (inventoried by name only)

Variant lists come from `get_metadata`. Internals were **not** dumped for these. They are outside the shell set (map decision 10 implements only the shell-needed ones).

| Figma component (node) | Variants | Surface | Intended Vue path | Status |
|---|---|---|---|---|
| Product card `39:258` | `Size=Card` (280x282), `Size=Featured` (420x502) | storefront | `components/shop/` | discovered, not shell |
| Note chip `39:259` | `Selected=No/Yes` | storefront | `components/shop/` | discovered, not shell |
| Why card `41:120` | single | storefront | `components/shop/` | discovered, not shell |
| FAQ item `41:136` | `Open=Yes/No` | storefront | `components/shop/` (Accordion) | discovered, not shell |
| Brand chip `61:5`, Filter chip `61:85` (`Selected=No/Yes`), Note pill `61:86` (`Note=No/Yes`) | as listed | storefront | `components/shop/` | discovered, not shell |
| Shop product `61:87` | `Size=Desktop/Compact` x `State=Available/Unavailable` | storefront | `components/shop/` | discovered, not shell |
| Ranking `74:68` | `Value=0..5` | storefront | `components/shop/` | discovered, not shell |
| Review `75:132` (`Rank=1..5`), Reviews `76:428` (`Viewer=Guest/Signed in/Waiting`), Review form `150:361`, Buyer mark `150:369` (`Buyer=Yes/No`) | as listed | storefront | `components/shop/` | discovered, not shell |
| Checkout field `105:197`, Checkbox `105:209` (`Checked=No/Yes`), Address option `110:209` (`Selected=Yes/No`) | as listed | storefront | `components/design-system/` or `components/shop/` | discovered, not shell (checkout) |
| Favorite row `116:398`, Profile nav `116:404` (`Active=Account/Addresses/Wallet/Orders/Favorites`), Wallet transaction `116:406` (`Direction=Increase/Decrease`) | as listed | storefront | `components/shop/` | discovered, not shell (profile) |
| Order product `127:197`, Order status `127:276` and Order card `127:405` (8 states each: Pending payment, Paid, Processing, Shipped, Delivered, Payment failed, Cancelled, Refunded), Order filter `143:440` (9 statuses x Selected) | as listed | storefront | `components/shop/` | discovered, not shell |
| Active filter `150:350`, Price range `150:355`, Availability switch `150:372` (`On=No/Yes`), Shop filters `152:7931` | as listed | storefront | `components/shop/` | discovered, not shell |
| About point `159:8761` | single | storefront | `components/shop/` | discovered, not shell |

Note: the Order status components contain eight states including `Refunded` for orders that were shipped or delivered. `AGENTS.md` forbids refunds after `shipped/delivered`. This is a spec-versus-Figma point for later tickets, not for the shell.

## 5. Gaps

### 5.1 Defects in the drawn components (affect how the shell is built)

| # | Gap | Evidence |
|---|---|---|
| G1 | `Header / Account=Signed in, Active=Home` (`33:14`) renders in **Dark** colors (bg `#0e0e0e`, navbar `#171717`, avatar `#f6f3ee`) on a Light canvas, although no explicit mode is set on the component. Its paint values are cached Dark values. | Screenshot `33:62`, node dump of `33:14`. |
| G2 | `Header / Account=Signed in, Active=Shop` (`77:197`): the avatar circle appears nearly invisible (washed fill) in the screenshot. | Screenshot `33:62`. |
| G3 | Both signed-in variants therefore **cannot be trusted as the signed-in design**. The signed-in header must be derived from the guest variant plus the `Header / Account` avatar spec: 40 px circle, `inverse` fill, `inverseInk` Semi Bold 15 initial. | |
| G4 | Catalog menu frames use hardcoded hex rather than variables (see 3.3), and the Dark Brands frame omits the 1 px border that the Light one has. | `21:2` vs `25:10`. |
| G5 | Catalog menu width differs by frame (1312, 1208, 1161) and panel height follows content, so no fixed menu size is specified. | Section 4.1. |

### 5.2 States and flows that the specs require but Figma lacks

| # | Required state | Spec source | Nearest Figma pattern to reuse |
|---|---|---|---|
| G6 | Sign-in "sending code" (submit loading), "network error", "rate limited" (phone or IP limits), "resend waiting" (30 s) on the phone step, and "success" (dialog closes + toast) | authentication spec, map decision 3 | Wrong-code error line (Medium 13, `destructive`) + Toast `Loading` and `Error` types |
| G7 | "Checkout blocked" gate copy (guest at checkout) | State map `0:1` ("Sign in / Checkout blocked") | Phone step with an added line of copy |
| G8 | Sign-in dialog on mobile (width, full-screen vs sheet, keyboard behaviour) | Map decision 8 | Dialog 420 fixed. Drawer/Sheet primitive exists in repo `ui/` |
| G9 | Test-mode OTP autofill indicator (local/test only) | authentication spec | Not needed in production UI |
| G10 | Signed-in **avatar menu** (Profile, Orders, Wallet, Favorites, Admin panel for admins, Sign out), user-icon fallback when there is no given name | Map decision 6 | Cart dropdown surface (`popover`, r28, shadow-lg) or the Catalog-menu rail items (r12, Medium 15) |
| G11 | **Language and theme controls** in desktop header and in the mobile top bar | Map decisions 8 and 9 | Header cart icon button or the 32 px `soft` close button for icon buttons. Repo has `LanguageSwitch`/`AppearanceSwitch` designs to restyle |
| G12 | **Mobile top bar** carries only the logo in Figma (390x60). Language and theme are required. | Map decision 8 | Same bar, extra icon buttons at the inline-end |
| G13 | **Cart popover loading** and error states. Only filled and empty are drawn. | Map (cart popover shell) | Toast `Loading` styling, `skeleton` primitive in repo |
| G14 | **Mega menu empty, loading, and error states** for Brands, Notes, Popular. | Map decision 7 | `Empty state` component (disc + title + description), `skeleton` |
| G15 | Mega menu **mobile** alternative and keyboard/focus visuals. | Map decision 7 | Mobile "Shop" tab goes to `/shop`, so possibly not needed |
| G16 | **404 page**. Not drawn. Required for non-admin `/admin` hits. | Authentication spec | `Empty state` (centered disc + title + description) with a primary pill CTA back to Home |
| G17 | **Admin shell** (sidebar, top bar, dashboard, user menu). Not in Figma by design. | Design V1.0 Read me | Default shadcn tokens and `ui/sidebar` |
| G18 | **Footer on mobile**, footer in Persian, footer **when data is absent** (Visit column, Contact, Social profiles hidden). | Map decision 5 | Footer columns reflow |
| G19 | Toast **placement**, dismiss/action, and RTL side. | Toast spec | Desktop frames show the stack under the header at the inline-start edge |
| G20 | **Focus ring**, hover, pressed, disabled, and loading states for all controls (buttons, nav items, tabs, menu items, OTP boxes, inputs, close button). Figma draws only default and selected. | Design-system spec (accessibility) | Repo uses `--ring`. Figma has no ring token |
| G21 | **Skip link**, landmark labels. | A11y | n/a |
| G22 | **RTL/Persian** versions of every shell component (nav order, chevrons, side bar, digits as Persian numerals, `Toman` vs `تومان` text, phone mask direction). | Localization spec | Mirror layouts. Digits and currency are copy/format, not drawn |
| G23 | **Dark** versions exist only through frame modes, so the header/footer/dialog dark look is evidenced, but component-level dark (for example a Dark header guest variant on the Components canvas) is not. | | Use the Landing dark frames as reference |

### 5.3 Content in Figma that is out of scope for the shell

The Cart dropdown full state (discount, totals, delivery, Checkout CTA, "Sign in before checkout" hint, quantity controls) is out of scope per the map. The empty-state copy "Add a perfume and a size. The quantity starts at one." is **draft**. The cart lines lack the trash/remove control that `AGENTS.md` requires at quantity 1 (a stale-versus-spec point for later cart work).

### 5.4 Accessibility observations from Figma values (computed, not asserted by Figma)

| Pair | Contrast | Note |
|---|---|---|
| `muted` on `bg`, Light | 4.82:1 | Passes AA for text. |
| `muted` on `surface`, Light | 5.43:1 | Passes. |
| `muted` on `soft`, Light | 4.99:1 | Passes. |
| `muted` on `bg` / `surface` / `soft`, Dark | 7.25 / 6.73 / 6.10:1 | Pass. |
| Kicker `#8a847c` on white `popover`, Light (11 px "CATALOG", "BRANDS" ...) | **3.70:1** | **Fails AA** for small text. In Dark it is 4.84:1 on `#171717`. |
| `inverseInk` on `inverse` | 18.10 (Light), 16.35 (Dark) | Pass. |
| `destructive` text, Light on white / Dark on `surface` | 6.81 / 10.11 | Pass. |
| `line` against `bg` or `surface` (field boundaries) | 1.17-1.31 (Light), 1.28-1.38 (Dark) | **Below the 3:1 target for UI component boundaries** (WCAG 1.4.11). Inputs distinguish themselves with `soft` fill and `line` border only. |
| Status accents on white (`success` 3.40, `warning` 2.66, `info` 4.75) | | Used only as bars and icons next to `ink` text, so acceptable as decoration. Do not use as text. |

### 5.5 Inconsistencies worth recording in the inventory

- Button heights 37 (nav item), 41 (Login), 46 (CTA), 44 (icon button) with no size scale.
- Input height 48 (checkout, `surface` fill) vs 52 (sign-in, `soft` fill).
- Note tile label is Semi Bold 22, the same size as dialog titles and panel headings.
- Footer lists "Orders" and "Wallet" under Account for guests (they require sign-in) and a "Contact" link whose page does not exist yet. Link visibility is a spec decision (map decision 5), not a Figma fact.

## 6. Fonts

### 6.1 Figma

| Fact | Detail |
|---|---|
| Families | **Inter only.** Components page (456 text nodes): Inter Regular 400, Medium 500, Semi Bold 600. Landing canvas (5,028 text nodes): the same three styles (1,276 Regular, 2,566 Medium, 1,186 Semi Bold). |
| Text styles | **None** (no local text styles in the file). Typography is applied per node. |
| Persian text | **None.** 0 text nodes with Arabic-script characters. No Vazirmatn or any Persian face. |
| Line height | `auto` everywhere except one 14 px / 20 px style (15 nodes). |
| Letter spacing | 0 everywhere. Kickers are typed in capitals ("CATALOG"), not styled with a text case. |
| Sizes seen on Components page | 11, 12, 13, 14, 15, 16, 18, 20, 22, 28 (px). |
| Weights seen | 400, 500, 600. **No 700.** |

Shell type roles as drawn (derived by reading the frames, not Figma styles):

| Role | Weight / size | Where |
|---|---|---|
| Kicker | Medium 11 (capitals) | Catalog menu "CATALOG", "BRANDS" |
| Tab label | Medium 11 | Mobile nav |
| Caption / meta | Regular 12 | Cart size, cart hint |
| Small body / label / helper | Regular 13, Medium 13, Semi Bold 13 | Toast text, form labels, footer base, dialog helper and errors |
| Body | Regular 14 | Dialog body, empty-state description |
| Nav / button | Medium 14 | Nav items, Login |
| Input / footer link | Regular 15 | Inputs, search, footer links and blurb |
| CTA / avatar initial / menu item | Semi Bold 15 / Medium 15 | "Send code", "Checkout", avatar "N", catalog rail items |
| Logo wordmark / empty title | Semi Bold 16 / Medium 16 | Header logo / empty state |
| OTP digit / cart title | Semi Bold 20 | OTP box, "Cart" |
| Dialog title / panel heading / note label | Semi Bold 22 | "Sign in", "Houses in the shop", "Lemon" |
| Page heading (mobile shop) | Semi Bold 28 | "All perfumes" |

### 6.2 Repo (worktree git HEAD `f26f071`, files present at that commit)

| Fact | Detail |
|---|---|
| Declared dependencies | `@fontsource/inter ^5.3.0` and `@fontsource/vazirmatn ^5.3.0` in `package.json`. |
| Imported in `app/assets/css/main.css` | Vazirmatn 400, 500, 600, 700 and Inter 400, 500, 600, 700. |
| Family wiring | `tokens-shadcn.css` sets `--font-sans: 'Vazirmatn', 'Inter', ...` globally. `main.css` then sets `font-family` per locale: `fa` -> Vazirmatn, `en` -> Inter. |

### 6.3 Conflicts and flags

1. **Figma has no Persian type.** Vazirmatn is the repo's choice and has no Figma source. Figma only evidences Inter. The sentence in `token-implementation.md` ("document the discrepancy and update dependencies intentionally") applies. The owner should confirm Vazirmatn for `fa`, since weights 400/500/600 of Vazirmatn are the natural pair to Inter 400/500/600 and no Persian sizing was designed.
2. **Weight 700 is unused by Figma.** Both `inter/700.css` and `vazirmatn/700.css` imports exceed Figma's usage and contradict the "load only weights actually needed" rule. 400/500/600 cover the design.
3. **The global `--font-sans` includes Vazirmatn and applies to the admin too.** The spec says storefront fonts must be applied via storefront tokens and must not replace the admin's default typography.
4. **Mixed-script behaviour** (Persian text with Latin brand names such as "Chanel", "Bergamot Hour" or Latin digits in `en`) was not designed or tested. Fallback order differs between `tokens-shadcn.css` (Vazirmatn, Inter) and `main.css` (Vazirmatn only for `fa`).
5. **No `@tabler/icons-vue` in the worktree's `package.json`.** The repo has `lucide-vue-next`. `token-implementation.md` says to use `@tabler/icons-vue`. Figma icons are plain vectors (cart bag, search, chevron 4x8, close 8x8, tab icons) with no icon-library names, so they cannot be matched to either library by name. This is outside the font question but surfaced during the work.

## 7. What was and was not inspected

**Inspected (Figma MCP, read-only):**
- All 4 pages' top-level structure.
- Variable collections, modes, values, aliases, scopes, and code syntax (complete).
- Local text, effect and paint styles (none exist).
- Full node dumps (layout, fills, strokes, radii, text) for: Header variants `33:13`, `33:14`, Navbar and actions of `35:4`, `77:197`, Mobile nav `102:197` and `102:369`, Cart dropdown `40:25`, Empty state Cart `170:477`, Toast `167:477`, `167:488`, `167:512`, all five Sign-in steps, Catalog menu internals (Light Brands/Notes/Popular, Dark Brands), Footer `9:233`, Search field `61:2`, Checkout field `105:197`, Brand card `35:397`, Note `35:401`, Menu product `35:406`, and the structure of the Sign-in, Cart, Toast, Shop-mobile and Landing frames.
- Typography, shadow and radius census across both canvases.
- Explicit variable modes on every Landing top-level frame and every Components symbol.
- Screenshots of Header `33:62` and the Brands menu `21:2`.

**Not inspected, or only by name:**
- Internals of the other 28-odd non-shell components (section 4.2), the Landing hero, Popular, Why, Notes, FAQ sections, Shop/Perfume/Checkout/Profile/Order/About frames. Variant names are from `get_metadata` only.
- Hover/focus/pressed/disabled states: none exist, so none were inspected.
- Prototype interactions and animations.
- The Dark version of the Notes, Popular, Cart-empty, Toast and Footer internals (modes confirmed, internals not dumped).
- Whether shadow alphas differ in Dark.
- Page `1:2` (benchmarks) contents beyond frame names.
- The text of state-map sections other than Read me, Landing and Sign in.
- Icon asset identities and the logo/photo image fills.
- `get_design_context` was not called, so no reference code or Code Connect snippets were produced. Code Connect maps are empty for `33:13`; other nodes were not queried.
- The main checkout's working tree (`/home/kasra/Projects/Perfume-Shop`) was only read for `.specs/`. The worktree's git HEAD does not contain `.specs/`, and its CSS/package files predate the specs (the `tailwind.css` file named in `AGENTS.md` does not exist at HEAD; it uses `@nuxtjs/tailwindcss` and still lists Prisma). Section 3.4 and 6.2 describe that HEAD, not necessarily the owner's local state.
