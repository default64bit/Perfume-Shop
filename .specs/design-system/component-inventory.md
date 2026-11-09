# Figma-to-code component and token inventory

## Purpose and status

Phase: **v1**. This is a living coverage register, not a replacement for the Figma file
or the design-system specifications. The shell inventory below was populated from the live Figma file
(`CC2UAvtrSVZeDoH9pWni5m`, "Atrr") through the Figma MCP on 2026-10-17 (research ticket
default64bit/Perfume-Shop#11, findings in `docs/research/figma-shell-inventory.md` on branch
`research/figma-shell-inventory`), then reconciled with the shell decisions of the
storefront-shell effort.

**Status: shell inventory complete (`discovered`/`mapped`); non-shell components inventoried
by name only.** Rows for catalog, product, checkout, profile and order components stay
`discovered` and are expanded by the feature that implements them. The design system is not
complete until the checklist below is `verified`. Rows reach `verified` only after
implementation checks, never from this specification pass.

## Inspection procedure

1. Inspect Figma pages/sections, variables and collections, light/dark modes, typography,
   reusable components, component properties/variants, key prototypes, and representative
   mobile/desktop frames via Figma MCP.
2. Capture the stable Figma page/component/variable name or link where possible. Avoid
   relying on a screenshot without identifying its owning frame/component.
3. Identify the intended surface: `admin-default`, `storefront`, or `shared-behavior-only`.
   By default, the branded Figma system applies to the storefront; admin styling remains
   the default shadcn-vue system.
4. Map each reusable Figma component to an existing or planned code component. Components
   do not need a 1:1 Vue wrapper if an existing primitive/variant already matches.
5. Record each materially distinct visual variant and required state, including dark mode,
   RTL/LTR, mobile/desktop, disabled/loading/error/empty states where applicable.
6. Mark a row `verified` only after implementation is checked against the source and the
   acceptance criteria; merely creating a component is not verification.

## Component inventory

Surface values: `storefront`, `admin-default`, `shared-behavior-only`. All rows below are
`storefront`; the admin has no Figma and uses default shadcn primitives. No Code Connect
mappings exist. Components on the Figma `Components` canvas were drawn in Light only; Dark is
evidenced through explicit frame modes on the Landing canvas. Behavior comes from
`.specs/storefront-shell/spec.md` and `.specs/authentication/spec.md`.

### Shell components (implemented in the storefront-shell effort)

| Figma page/component | Surface | Variants/states to cover | Responsive / RTL / dark requirements | Intended Vue path | Status | Gaps / source reference |
|---|---|---|---|---|---|---|
| Header `33:62` (guest/signed-in x Home/Shop: `33:13`, `33:14`, `35:4`, `77:197`) | storefront | guest, signed in, active item; skeleton auth slot (added); sticky | `lg`+ only; nav and cluster mirror in RTL; dark via mode | `components/shop/SiteHeader.vue` | mapped | Signed-in variants mis-drawn (G1-G3): derive from guest + 40 px avatar. Language/theme controls are not in the header (they are in the footer; G11). No hover/focus (G20) |
| Logo `33:16` | storefront | mark 36 px r10 `inverse` + wordmark | Persian wordmark unknown | `components/design-system/ShopLogo.vue` | mapped | Placeholder name and mark; one translation key |
| Navbar `33:20` | storefront | pill, 4 items, active `inverse` | order mirrors in RTL | `components/design-system/PillNav.vue` | mapped | FAQ hide rule is spec-side |
| Cart icon button `33:32` | storefront | 44 px, bag icon, count badge slot (added), open state | both modes | `components/design-system/IconButton.vue` | mapped | 3 px ink stroke is unique to this button; no badge/focus drawn |
| Account guest `33:36` (Login pill) | storefront | default, busy | height 41 | `components/design-system/Button.vue` (primary, md) | mapped | Button scale inconsistent (G: 37/41/44/46); no disabled/loading |
| Account signed in `33:59` (Avatar) | storefront | initial, user-icon fallback (added), open | Persian initial untested | `components/design-system/Avatar.vue` over `ui/avatar` | mapped | No image variant needed; avatar menu undrawn (G10) |
| Avatar menu (undrawn) | storefront | Profile, Orders, Wallet, Favorites, Admin panel (admins), Sign out | popover surface, `rounded-shop-panel`, logical alignment | `components/shop/UserMenu.vue` over `ui/dropdown-menu` | mapped | Inferred from cart dropdown surface + catalog rail item style |
| Mobile nav `102:393` (8 variants) | storefront | guest/signed-in x Home/Shop/Cart/Profile; Login tab (added); skeleton tab | mobile only; order mirrors in RTL; safe-area | `components/shop/MobileTabBar.vue`, `components/design-system/TabBarItem.vue` | mapped | No `Active=Login`; no badge; safe-area undrawn |
| Mobile top bar `56:1212` | storefront | logo only | 390 x 60 | `components/shop/MobileTopBar.vue` | mapped | Matches Figma; switches moved to the footer (G12). Logo below `lg` is 44 px mark + 40 px wordmark (owner: the 64 px desktop size was too big on phones; inferred) |
| Cart dropdown `40:25` / empty `171:9015` | storefront | shell: trigger, panel, loading (added), empty; filled content out of scope | desktop only; scrim 18 % + blur 24 | `components/shop/CartPopover.vue` | mapped | Filled content belongs to the cart effort; loading/error undrawn (G13) |
| Empty state `170:513` (7 kinds) | storefront | Cart now; Products, Addresses, Orders, Reviews, Favorites, Wallet later | 320 x 172 stack | `components/design-system/EmptyState.vue` | mapped | Only Cart needed by the shell; also reused for menu empty panels and 404 |
| Sign-in dialog `44:106` (5 steps) | storefront | phone, code, wrong code, expired, too many attempts; undrawn states per authentication spec | 420 px desktop; centered modal on mobile | `components/shop/SignInDialog.vue` over design-system Dialog shell, TextField, OtpField | mapped | G6-G9: sending, rate-limited, network error, success, intent line, test-mode notice undrawn |
| Text field (sign-in input / `Checkout field` `105:197`) | storefront | default, error, disabled, readonly | 48 vs 52 px variants | `components/design-system/TextField.vue` over `ui/input`, `ui/label` | mapped | Pick the 52 px `soft` variant for the shell; checkout may add the other |
| OTP field | storefront | empty, filled, error, expired, focus (added) | `dir="ltr"`, Persian digit display | `components/design-system/OtpField.vue` | mapped | No focus/active box drawn; paste behavior is spec-side |
| Catalog menu `21:2`, `21:76`, `21:150` (+ dark `25:*`) | storefront | Brands, Notes, Popular; loading, empty, error (added) | desktop only; rail at inline-start; chevrons flip | `components/shop/ShopMegaMenu.vue` on Reka `NavigationMenu` | mapped | Hard-coded hex (G4), per-frame widths (G5), no empty/loading/error (G14) |
| Brand card `35:397`, Note `35:401`, Menu product `35:406` | storefront | with image, name-only (added), skeleton (added), unavailable label (added) | fixed width/height images | `components/shop/MenuBrandCard.vue`, `MenuNoteTile.vue`, `MenuProductCard.vue` | mapped | Price line reads "From ... Toman" (deviation); note label 22 px is large |
| Landing footer `9:233` | storefront | full, collapsed (data absent), guest/signed-in Account, mobile stacked (undrawn) | mirrors in RTL; base row hosts language + theme switches | `components/shop/SiteFooter.vue`, `FooterContactDialog.vue`, `FooterSocialPopover.vue` | mapped | Contact dialog, Social popover, hide rules and mobile layout undrawn (G18) |
| Toast `167:518` (6 types) | storefront | Default, Success, Error, Warning, Info, Loading | 356 px; 5 px side bar flips in RTL; desktop top inline-start, mobile top-center | `components/design-system/` Toaster wrapper over `ui/sonner` | in-progress | Placement/RTL/dismiss undrawn (G19); radius 8 is component-local |
| Language switch (existing `LanguageSwitch.vue`) | storefront and admin | trigger, menu with native names + flags; variants `footer`, `admin` | `aria-current`; real links | single `components/LanguageSwitch.vue` (shared, from `ui/`) | in-progress | One shared component, not copied into design-system or admin |
| Theme switch (existing `AppearanceSwitch.vue`) | storefront and admin | `role="switch"`, light/dark, reduced motion | CSS-driven thumb from `.dark` | single `components/AppearanceSwitch.vue` (shared, from `ui/`) | in-progress | Sidebar-only classes removed; localized accessible name |
| Skip link, 404 page (undrawn) | storefront | skip link; 404 with Empty-state art + Home CTA | RTL/LTR, both modes | `components/shop/` / `app/error.vue` | mapped | G16, G21 |

### Components inventoried by name only (not shell; implemented with their features)

| Figma component (node) | Variants | Surface | Intended Vue path | Status |
|---|---|---|---|---|
| Product card `39:258` | Card, Featured | storefront | `components/shop/` | discovered |
| Note chip `39:259`, Brand chip `61:5`, Filter chip `61:85`, Note pill `61:86` | Selected / Note yes-no | storefront | `components/shop/` | discovered |
| Why card `41:120`, About point `159:8761` | single | storefront | `components/shop/` | discovered |
| Hero arch carousel (Hero `9:26`) | arch slide, From pill, Pause/Play, Prev/Next; unavailable | storefront | `components/shop/` (built on `ui/carousel`) | decided (landing spec); not drawn: Pause/Play, unavailable, empty, reduced motion |
| Landing search combobox (Search `9:77`) | suggestion panel: perfume row, brand/note entry, See-all row; loading/empty/error | storefront | `design-system/SearchField.vue` + `components/shop/` | decided (landing spec); panel not drawn in Figma. Below `lg` it expands full screen (inferred): `bg/60` + `backdrop-blur-md` scrim, field pinned top with a text Cancel, panel below sized to the visual viewport |
| Why us arch panel (replaces Why card `41:120` on the landing) | single; numbered badge | storefront | `components/shop/` | decided: variant "Arches"; prototype on branch `prototype/why-us` |
| FAQ item `41:136` | Open yes/no | storefront | `components/design-system/ShopAccordion.vue` over `ui/accordion` | implemented (landing FAQ); closed answers stay in the DOM |
| Landing tabs (Popular category tabs) | pill tab, selected/unselected | storefront | `components/design-system/ShopTabs.vue` | implemented (landing Popular); own SSR-safe tablist, see gap L4 |
| Shop product `61:87` | Desktop (`61:6`, 416 x 373, radius 24, photo 392 x 248) / Compact (`61:8`, radius 16, photo 149 x 132, no notes line) x Available / Unavailable (dimmed photo and name, `destructive` price line) | storefront | `components/shop/ShopProductCard.vue` (one component, compact below `lg`, desktop from `lg`; the name is the stretched link), `ShopProductCardSkeleton.vue` | implemented (shop-page slice 5); heart (outline and filled; the filled state is inferred from the desktop `Save` button) added in shop-page slice 9; hover/focus inferred (focus ring `--shop-ring`). **Deviates from Figma by owner request (2026-11-08):** square photo at both sizes, name clamped to two reserved lines, note chips (`soft` fill, `line` border, pill) at both sizes, rating row (ink star, as `Ranking` 74:68), bold price under a muted lead, decorative `inverse` arrow chip (`aria-hidden` span) at the price row's end, fixed row heights so cards are equal; price size follows the card width via container queries. Not redrawn in Figma |
| Mobile filter drawer `153:8248`, sort sheet and active chips `153:7969` (Figma not inspected: MCP unauthorized; built from the spec text and storefront tokens) | Drawer 608 px with handle, title, close, scrolling body, sticky footer (Clear all, Show results); sort sheet as a radiogroup; chip row with trailing Clear all | storefront | `components/shop/ShopFilterDrawer.vue`, `ShopSortSheet.vue`, `ShopActiveFilters.vue` over `ui/sheet` (Reka dialog); the drawer body reuses `ShopFilterRail.vue` (`variant="drawer"`) | implemented (shop-page slice 8); handle, chip and sheet row styling inferred from the rail chips and the sort menu |
| Search field `61:2` (shop frames) | single | storefront | `components/shop/ShopSearchBox.vue` (plain search form, pill, `line` border; not the landing combobox) | implemented (shop-page slice 5); clear button and focus ring inferred (not drawn) |
| Shop grid states | first-load skeleton (6 cards), loading-more row, failed-batch row, end row, Load more, empty, first-load error | storefront | `components/shop/ShopProductGrid.vue`, `design-system/EmptyState.vue` (Products kind, Tabler search icon as art) | inferred from the Empty state and toast Error/Loading patterns (shop-page spec); not drawn in Figma |
| Ranking `74:68` | five 16 px stars, filled `ink`, empty `muted`; the header's `Average stars` fills the fifth star in part | storefront | `components/design-system/RankingStars.vue` (Tabler stars; each star filled in proportion, from the inline-start) | implemented (shop-page slice 13) |
| Review `75:132`, Reviews `76:428` (heading, average, rows), Buyer mark `150:369`, Empty state `170:513` (reviews kind) | as drawn; Buyer pill `soft` with a 12 px icon; the not-a-buyer variant draws nothing | storefront | `components/shop/PerfumeReviews.vue` (the card's content: it sits in the host's surface), `usePerfumeReviews` | implemented (slice 13); not drawn: loading skeleton, error and failed-page rows, "Show more reviews" button (pill with `line` border), neutral avatar (Tabler user icon on the `soft` disc); the Buyer icon is a Tabler shopping bag (the drawn glyph is not an exported asset) |
| Product popup `171:11098` (820 px, Product card `171:11099` + Reviews card), Close `171:11104` | scrim `--shop-scrim` with blur; Product card radius 28 on `popover`; Close 32 px `soft` circle at the inline-end of the brand row | storefront | `components/shop/PerfumeDialogHost.vue` (one host in the default layout, over `ui/dialog`), `PerfumeDialogContent.vue`, `PerfumeDetailView.vue` (`close` slot, heading prop accepts the dialog title) | implemented (shop-page slice 12); the dialog frame itself is transparent so the view's own two cards show as drawn; the loading skeleton, error and Retry reuse the page's; the close control's label and an `sr-only` title while loading are inferred |
| Review form `150:361`; viewer rows (Guest bar, Write a review pill, Waiting line) of `76:428` | as drawn | storefront | `components/shop/` (the card's `footer` slot) | discovered (slice 14) |
| Order product `127:197`, Order status `127:276`, Order card `127:405`, Order filter `143:440` | 8 states / 9 statuses | storefront | `components/shop/` | discovered; resolved by the Orders effort (map #213): the Order status and card variants are the 8 real states (drop "Payment failed", add **Expired**); filter pills All + the 8 states; card adds the order number, date, payable total and payment label, no brand; Refunded only after a cancellation before shipment (`.specs/profile/spec.md`, "Orders list"); implemented (orders effort slice 9): `components/shop/OrderStatusBadge.vue`, `OrderStatePills.vue`, `OrderCard.vue`, `OrdersSkeleton.vue`, `OrderDialog.vue` (over `design-system/ResponsiveDialog.vue`), `OrderDetailSections.vue`, `pages/profile/orders/[[orderId]].vue`; dialog follows `Profile / Order` `130:6249` (widened to 560 px), empty state is the `orders` kind of `EmptyState`; not drawn: loading, error, no-match and the drawer (wallet/favorites patterns reused) |
| Checkout cards `106:4383`, `107:4712`, `107:4836`, `112:4727` (+ dark twins) | as drawn | storefront | `components/shop/` | discovered; conflicts F1–F15 resolved in `.specs/checkout/spec.md` ("Design"); cart page and result status card have no frame and follow the checkout cards and the prototype on `prototype/checkout-flow` |
| Cart page (no frame) | storefront | Cart card, Summary card, sticky bottom bar below `lg`, empty state `170:513`, header dropdown footer | `components/shop/` (`CartLineRow`, `CartSummaryCard`, `CartCheckoutAction`, `CartDropdownFooter`, `CartTab`), `pages/cart.vue` | inferred | Completed from the checkout cards and the dropdown rows (panel radius, `shop-line` border, pill buttons); the sticky bar sits above the floating tab bar; the summary card's own Checkout is hidden below `lg` so the page has one Checkout |
| Checkout page `106:4383`, `107:4712`, `107:4836` | storefront | Your details, Recipient (checkbox in Your details), Delivery address, Delivery and gift wrap, Summary "Order" with discount field, split block, sticky bar below `lg` | `components/shop/Checkout*.vue`, `components/design-system/ShopCheckbox.vue`, `AnimatedAmount.vue`, `pages/checkout/index.vue` | mapped | Figma's Phone field is the read-only verified phone (F1); the Summary adds the wallet/bank split block and the price-changed list (no frames); chip, shake and roll motion from the spec and `shared/utils/checkout-motion.ts`; address dialog is the shared one |
| Order dialog: cancellation request (no frame) | storefront | The second step of the order dialog: a radio list of reasons, an optional or required note with counter, the "can't be withdrawn" notice, Back and Send request | `components/shop/OrderCancellationForm.vue`, `components/design-system/ShopRadio.vue` | inferred | No frame draws this step; it reuses the checkout `TextField`, `ShopButton` and the `ShopCheckbox` look (20 px round marker, inverse fill) with the dialog's soft notice block |
| Order dialog: return details (no frame) | storefront | The same second step as the refund details, reached from the note "The shop confirmed your bank payment of {amount} Toman for this order and will return it." on an ended order; its own title, intro and submit label | `components/shop/OrderRefundDetailsForm.vue` (prop `purpose`), `OrderDetailSections.vue` | inferred (orders effort slice 15) | No frame draws it; the refund-details step is reused as is |
| Checkout result card (no frame) | storefront | centred status card: icon, order tag, title, body, actions, "Items · total" disclosure; "Pop + draw" check mark for `paid` | `components/shop/CheckoutStatusCard.vue`, `pages/checkout/result/[orderId].vue` | inferred | Follows the checkout cards and the prototype's description; 72 px success circle (white tick, 3:1 against `shop-success`); the pending and ended variants use a soft circle with a clock or cross |
| Shop filters `152:7931` (300 px, radius 28, padding 16 x 20, gap 16), Filter chip `61:85`, Note pill `61:86`, Brand chip `61:5` | chips: resting `card` + `line` border / selected `primary` (inverse) fill; note pill 28 px disc; brand card 96 x 36 logo + 12 px name, radius 16 | storefront | `components/shop/ShopFilterRail.vue` (presentational; hidden below `lg`), `ShopPriceRange.vue` | implemented (shop-page slice 7); Category gains Unisex, Occasion chips and the text-only brand card are added (not drawn); selected brand card, the note without an image (initial on a `soft` disc) and the clear-all link are inferred. Owner request 2026-11-09 (inferred styling): Notes and Brands are carousels with prev/next arrows (`ShopFilterCarousel.vue`, as the bottle-size picker) instead of scrolling rows; long names truncate (brand text: two lines); each title has a Tabler icon and takes its group's accent colour while the group has a selection |
| Price range `150:355` | track `soft` 4 px, fill `primary`, 16 px ring knobs, ends row 13 px | storefront | `components/design-system/ShopSlider.vue` over Reka UI `Slider` (two knobs, `dir` mirrors, aria-label and aria-valuetext per knob) | implemented (slice 7); the end labels show the current low and high amounts with the unit, not the fixed bounds |
| Availability switch `150:372` | 40 x 26 track; Off `soft` + `line` border, On `primary` | storefront | `components/design-system/ShopSwitch.vue` over `ui/switch` | implemented (slice 7); the thumb is resized to 18 px through a child selector, its dark-mode colors stay the primitive's |
| Sort control `153:7861`, Sort menu `153:7865` | pill with chevron; menu radius 16, row 14 px with `soft` selected row in semibold | storefront | `components/shop/ShopSortControl.vue` over `ui/dropdown-menu` (radio group, non-modal) | implemented (slice 7, desktop only; the phone sheet is slice 8); the menu adds Popular and calls Most seller "Best seller" (spec), default Newest (spec) instead of Figma's Suggested |
| Active filter `150:350` | as drawn | storefront | `components/shop/` | discovered (phone chips, slice 8) |

### Profile components (wayfinder map "User profile"; source `docs/research/figma-profile-inventory.md` on branch `research/figma-profile-inventory`)

Statuses stay `discovered` or `mapped`; nothing here is `verified`. The Figma file is `CC2UAvtrSVZeDoH9pWni5m`, page "Landing", desktop frames only (light and dark). Orders frames are out of scope.

| Figma page/component | Surface | Variants/states to cover | Responsive / RTL / dark requirements | Intended Vue path | Status | Gaps / source reference |
|---|---|---|---|---|---|---|
| Profile nav `116:404` (`Active=Account/Addresses/Wallet/Orders/Favorites`) | storefront | active, resting, hover, focus (added); Orders row links to the normal 404 | desktop 260 px card at inline-start; **below `lg` a sticky touch-draggable pill carousel** (shadcn carousel, decided; no Figma frame); mirrors in RTL | `components/shop/ProfileNav.vue` (links, `aria-current`), `components/shop/ProfileSection.vue` (the section's `h1`, helper and inline Retry) | implemented (profile slice 3); not drawn: the pill row (40 px pills, 8 px gap, `surface` + `line` border, active `inverse`, sticky at `top-15` under the logo bar), focus ring, the inline error block (`surface` card, outline Retry); helper copy is taken from the prototype, `unapproved` | P1, P11 |
| Account `120:4857` (`Profile / Account`: Name row `120:4862`, Save `120:4864`) | desktop frame only; Figma's optional Telephone field is dropped | storefront | loading (skeleton), loaded, unset names (empty), field error, saving, saved toast, read failure (inline Retry), 401 | surface card, `rounded-shop-panel`, 24 px padding, names in two columns from `md`, phone full width with the Change action, Save pill below the card; digits LTR and right-aligned on RTL pages | `components/shop/AccountForm.vue`, `components/shop/AccountSkeleton.vue`, `app/pages/profile/index.vue` | implemented (profile slice 6); not drawn: skeleton, errors, disabled/busy Save, Change focus ring, mobile stacking | P5 |
| Checkout field `105:197` | storefront | default, filled, focus, error + message, disabled, read-only (phone), amount, numeric LTR (added) | `dir="ltr"` for digits in RTL; 48 px input | `components/design-system/TextField.vue` | mapped | P3, P5, P7 |
| Outlined pill button (Add address) | storefront | default, hover, focus, disabled, loading; leading icon (checkout) | both modes | `components/design-system/ShopButton.vue` variant `outline` (new) | discovered | P3 |
| Responsive dialog shell (New address `121:5240`, Add balance `121:5231`) | storefront | dialog at `lg` and up, bottom drawer below (the filter-drawer pattern) | 480 px wide as drawn (documented exception to 420); shared scrim (blur 6), `--shop-shadow-xl` | `components/design-system/ResponsiveDialog.vue` | discovered | P9 |
| Address option `110:209` (`Selected=Yes/No`) | storefront | default/selected, **Default badge** (added), Edit, Remove, focus, long text (two-line clamp) | mark swaps side in RTL; native radio group (arrow keys from the platform) | `components/shop/AddressRow.vue`, `components/shop/AddressesSkeleton.vue`, `components/shop/AddressRemoveDialog.vue`, `app/pages/profile/addresses.vue` | implemented (profile slice 10); Edit and Remove are text buttons beside the option, the Remove confirmation and the skeleton are inferred (not drawn) | P7 |
| Address form (frame layers `121:5240`, `112:4797`; `Profile / Add address` `121:5200`) | storefront | create, edit (added), validation, saving, error, cap reached; recipient phone, label (added) | one component for profile and checkout (it reports `saved`; checkout selects the address); dialog at `lg`+, drawer below; `TextField` gained a `multiline` mode for the 3-row address | `components/shop/AddressFormDialog.vue`, `composables/useAddresses.ts` | implemented (profile slice 10); not drawn: the label and phone fields, errors, the cap line, the edit title | P7; C6 |
| Favorite row `116:398` | storefront | published, **unavailable** (added), **"No longer listed"** (added), removing | photo and name are one link; Remove 44 px target; photo swatch fallback; mirrored | `components/shop/FavoriteRow.vue`, `components/shop/FavoritesSkeleton.vue`, `composables/useFavoriteItems.ts` | implemented (profile slice 20); 64 x 72 photo, stretched link over the photo-and-text block, Remove as a text pill; an archived row dims the photo (opacity) and uses the muted text colour instead of an opacity over text, which failed the contrast minimum | P8 |
| Wallet balance card and strip (frame layers `120:4879`, `120:4882`) | storefront | Spendable hero plus Balance and On hold strip, zero balance, hold line | Persian digits and `تومان`; desktop card, mobile stacked | `components/shop/WalletBalanceCard.vue`, `components/shop/WalletBalanceSkeleton.vue`, `app/pages/profile/wallet.vue` | implemented (profile slice 12); the two-cell strip (Balance, On hold) replaces the drawn single hold line, which becomes the muted note shown only while funds are held; Add balance opens the top-up dialog (profile slice 18) | P6; C3 |
| Pending payment row (undrawn) | storefront | waiting (deadline), under review, several at once, Continue payment | inferred from the strip and toast side-bar colours | `components/shop/WalletPendingPayments.vue` | implemented (profile slice 12; profile slice 18 adds the outline Continue payment button on a row the server allows, with its own inline start-failed or no-longer-continuable line); a `soft` pill for waiting and an `inverse` pill for under review are inferred | P6 |
| Wallet transaction `116:406` | storefront | top-up, top-up credited after review, order payment, order refund, shop adjustment; date and reference | sign and unit in RTL; Jalali dates | `components/shop/WalletTransactionRow.vue`, `components/shop/WalletHistorySkeleton.vue`, `components/shop/InlineRetry.vue` | implemented (profile slice 12); the unit is shown beside each amount and a date line is added to the drawn two lines | P6; C4 |
| Add balance dialog (`121:5231`, `Profile / Add balance` `121:5212`) | storefront | idle, invalid amount (inline, after the first blur or submit), submitting (read-only field, loading button), limit, too-many-open, rate-limit, start-failed and network errors | uses the responsive dialog shell; one Amount field with a limits helper (no preset chips, as drawn), live thousands grouping in the locale's digits | `components/shop/WalletTopupDialog.vue`, `composables/useTopups.ts`, `shared/utils/topup-amount.ts` | implemented (profile slice 18); the helper line and the error copy are inferred (not drawn) | C5 |
| Top-up result notice (undrawn) | storefront | paid, not completed, under review, received after the time limit, link replaced, still waiting, could not check; dismissible | a `soft` card with an outline icon and a close button, the toast side-bar tones reduced to one neutral surface | `components/shop/WalletTopupNotice.vue`, `composables/useTopups.ts` | implemented (profile slice 18); inferred from the pending row and the shell's inline messages | P6 |
| Phone-change dialog (undrawn) | storefront | new number, current-number refusal (while typing), code (test mode, resend countdown, wrong, expired by timer or server, locked, number in use), success toast; admin Telegram notice | reuses `OtpField`, `TextField` and `ResponsiveDialog` (dialog at `lg`+, drawer below); the code, expired, locked and transport copy is the sign-in dialog's | `components/shop/PhoneChangeDialog.vue`, `composables/usePhoneChange.ts` | implemented (profile slice 8); the in-use state and the other-devices line are inferred (not drawn) | P5 |
| Empty state `170:513` kinds Addresses `170:492`, Favorites `172:477`, Wallet `172:483` | storefront | the three kinds plus an action slot (added) | 320 x 172 stack, centered | `components/design-system/EmptyState.vue` | mapped | action slot undrawn |

Token notes: only existing `Shop` variables are used (no new variable); text sizes 32 (page title), 40 (balance amount) and 18 (dialog and card titles) are recorded as inferred from Figma; the dialog shadow `0 12 32 / 0.12` is not promoted (use `--shop-shadow-xl`) and the profile scrims use the shared blur 6.

### Shell-implementation set

Implement only these in the shell effort: button, icon button, pill nav, text field, OTP field,
dialog, dropdown menu/popover, navigation menu, avatar, toast, cart empty state, logo mark,
tab-bar item, skeleton usage, the two switches. Primitives to add under `components/ui/` first
(after setting `components.json` `rtl: true`): `dropdown-menu`, `avatar`, `navigation-menu`.

Suggested status values: `discovered`, `mapped`, `in-progress`, `verified`, `blocked`,
`not-applicable`. Record the reason when a row is blocked or not applicable.

### Admin catalog slice (map #71; surface `admin-default`, no Figma frame)

These admin compositions are built from `components/ui/` primitives on stock shadcn tokens (ADR-0012). There is no Figma for the admin; visual decisions come from the prototype (branch `prototype/product-form`) and the specs named below.

| Component | Surface | Intended Vue path | Source / spec | Status |
|---|---|---|---|---|
| Server-driven data table (`manualPagination`, `rowCount`) and Previous/Next-only pagination | admin-default | `components/ui/data-table` (patched; reason in a code comment) | `admin-products` | decided |
| Empty-state illustration for Products (inline SVG on admin tokens; owner may supply an asset) | admin-default | `components/admin/` | `admin-products` | decided; inferred visual, placeholder |
| `AdminSetupChecklist` | admin-default | `components/admin/` | `admin-setup-checklist` | decided |
| `AdminEmptyState` (Card: section menu icon, title, text, optional requirements, create button; replaces the table when a list has no records) | admin-default | `components/admin/` | `admin-taxonomy`, `admin-products` | built |
| `AdminPlaceholderPage` (title-only) | admin-default | `components/admin/` | `admin-shell` | decided |
| `AdminImageField` | admin-default | `components/admin/` | `admin-media` | decided |
| `BrandFormDialog`, `ScentNoteFormDialog`, `OccasionFormDialog` | admin-default | `components/admin/` | `admin-taxonomy` | decided |
| Payment reconciliation page (queue with the needs-review table and a collapsed low-risk group, filters, search, bulk selection and dialog) | admin-default | `pages/admin/payment-reconciliation.vue`, `AdminReconciliationBulkDialog`, `AdminReconciliationTypeBadge` over `ui/data-table`, `ui/tabs`, `ui/select`, `ui/dialog`; native checkboxes with `accent-primary` (no shadcn checkbox is installed) | `admin-payment-reconciliation` | built (orders effort slice 15); not drawn |
| Payment case Sheet (explanation, attempt facts, subject, resolution form, recorded resolution, audited reveal) | admin-default | `AdminReconciliationSheet`, `AdminReconciliationResolveForm`, `AdminReconciliationDestination` over `ui/sheet`, `ui/alert-dialog`, `AdminDayInput`; native radios | `admin-payment-reconciliation` | built (orders effort slice 15); not drawn |
| Admin notification settings page (one card per external channel with a switch, the bot link or the unavailable/degraded note, and the message-language select) | admin-default | `pages/admin/account/notifications.vue` over `ui/card`, `ui/switch`, `ui/select`, `ui/badge`; user-menu item in `AdminUserMenu` | `admin-notifications` | built (orders effort slice 16); not drawn |
| Admin inbox (top-bar bell with unread badge and a frosted-glass Popover with Unread/Read tabs of the 10 newest items and a settings cog; `/admin/notifications` with Unread/All tabs, Type select, a scrolling list of cards) | admin-default | `AdminInboxBell`, `AdminInboxItem`, `pages/admin/notifications.vue` over `ui/popover`, `ui/tabs`, `ui/select`, `ui/dropdown-menu`, `ui/tooltip`, `ui/badge`; per-type icon tints from `inbox-icons.ts`; a done item is dimmed by a muted title and icon, not opacity, to keep AA contrast | `admin-notifications` | built (orders effort slice 17); not drawn |
| Order detail Reconciliation panel | admin-default | `AdminOrderReconciliationPanel` over `ui/card` | `admin-orders` | built (orders effort slice 15) |
| Product form (tabs, cards, Classification cards with icons, detail rows, prices input group, image rows) | admin-default | `components/admin/` | `admin-products` | decided (Variant B prototype) |
| Table \| Cards switch (labelled single-choice toggle group at the end of the toolbar, chosen item in primary) | admin-default | `components/admin/AdminViewSwitch.vue` over `ui/toggle-group` (added with the shadcn-vue CLI; `cn` import fixed, CLI's Google Fonts import removed) | `admin-shell` "Table and card views", ADR-0033 | built; variant B of `prototype/admin-card-view` |
| Table \| Board switch (Orders) | admin-default | `AdminViewSwitch` with `alternate="board"` (tabler `layout-kanban` icon) | `admin-orders` "Board view" | built; owner-approved round 3 of `prototype/admin-orders-board` |
| Orders Board (8 state columns in a carousel, Show more per column, edge/arrow slide while dragging) | admin-default | `components/admin/orders-board/AdminOrdersBoard.vue`, `AdminOrdersBoardColumn.vue` over `ui/carousel` (Embla) and `@atlaskit/pragmatic-drag-and-drop`; `board-drag.ts` guards Embla's `dragstart` `preventDefault` | `admin-orders` "Board view" | built; no Figma frame (admin surface). Column header = the state badge's icon in its status colour (`order-state-look.ts`, shared with `AdminOrderStateBadge`) |
| Orders Board card (top-bar drag handle with grip, state-specific body, tilted drag preview, dashed slot) | admin-default | `components/admin/orders-board/AdminOrdersBoardCard.vue` over `ui/button`, status tokens for chips and notes | `admin-orders` "Board view" | built; inferred sizes 15/13/12/11 px, `rounded-xl` card, `rounded-2xl` lane on `bg-muted/30` (from the owner's references, not Figma) |
| Card list (grid per layout, the page's no-results content, the table's Previous/Next footer, section hue) | admin-default | `components/admin/AdminCardList.vue` over `ui/data-table` `DataTablePagination` | same | built |
| FAQ list (table or one-column row cards, drag grip, Move menu, actions menu, add/edit dialog, delete confirmation) | admin-default | `ShopContentFaqTab`, `FaqSortableItem`, `FaqRowActions`, `FaqFormDialog` over `ui/table`, `ui/dropdown-menu`, `ui/dialog`, `ui/alert-dialog`; `AdminCardList` (`list`, `unpaged`) and `AdminRowCard` | `admin-shop-content` "FAQ tab" | built; not drawn (admin has no Figma frames); drop line on the row's cells inferred |
| Row card (optional leading slot, media tile, name, badges, optional body, inline facts, actions) | admin-default | `components/admin/AdminRowCard.vue`, `AdminCardFacts.vue` | same; Brands, Bottle sizes, Discount codes, FAQ | built; variant B; not drawn |
| Stat card (picture, two names, headline number, facts grid, muted footer, optional whole-card link) | admin-default | `components/admin/AdminStatCard.vue` | same; Scent notes, Occasions, Roles | built; variant C; not drawn |
| Tile card (record image behind the headline with a dark overlay, section tint without one, corner actions) | admin-default | `components/admin/AdminTileCard.vue` | same; Promotions | built; variant A; not drawn; overlay inferred |

### Shop content components (wayfinder map GitHub #273: About page, Contact page and admin Shop content)

Statuses stay `discovered` or `decided`; nothing here is `verified`. The Figma file is `CC2UAvtrSVZeDoH9pWni5m`, page "Landing": `About / Light` `159:8764`, `About / Dark` `159:8839` and `About point` `159:8761` (desktop only; About and Contact drawn on one page). Visual decisions come from the throwaway prototypes on branches `prototype/about-page` (variant D) and `prototype/contact-page` (variant D), used as reference only. Specs: `.specs/about-page/spec.md`, `.specs/contact-page/spec.md`.

| Figma page/component | Surface | Variants/states to cover | Responsive / RTL / dark requirements | Intended Vue path | Status | Gaps / source reference |
|---|---|---|---|---|---|---|
| About header (`159:8764`: eyebrow "The house", H1, two paragraphs, grey image) | storefront | with image, without image; excerpt as lead; motion-safe entrance (fade and rise 20 px, 700 ms) | two columns from `lg`, text then image below; mirrors in RTL; dark via tokens | `components/shop/AboutHeader.vue` | decided | A1, A2, A3 |
| Arch hero image (not drawn) | storefront | 3:4 portrait arch (fully rounded top, 2 rem bottom radius, 1 px `line` border), centred cover crop, clip wipe bottom to top 1100 ms ease-out, static under reduced motion and before hydration; eager with high fetch priority and a reserved box | at most about 24 rem wide below `lg`; dark: image placeholder is not drawn | `components/shop/AboutHeroImage.vue` | decided | A2, A6 |
| About point cards (`159:8761`) | storefront | replaced by the numbered ruled list: 1 px top rule, muted two-digit locale index, title, muted line; 0 to 3 items; rise and fade 700 ms staggered 90 ms | columns equal the item count from `lg`, one column below | `components/shop/AboutHighlights.vue` | decided | A1 |
| About body (not drawn) | storefront | sticky muted label (4 columns) and rich body (8 columns, up to `2xl`); larger first paragraph; H2, H3, lists, underlined links | stacks below `lg`; sanitized HTML is rendered as stored | `components/shop/AboutBody.vue` | decided | A4 |
| About closing row (not drawn) | storefront | top border, fixed lead question and a "Contact the shop" link | mirrors in RTL | within `app/pages/about.vue` | decided | A5 |
| About "not available yet" (not drawn) | storefront | shared empty state, one line and "Back to home"; HTTP 404 and `noindex` | centred | `components/design-system/EmptyState.vue` (existing) | decided | A5 |
| Contact details stack (`159:8764` "Reach the shop" card, replaced) | storefront | email and phone large with hours line, address with maps link, messaging pills with arrow disc, "Follow" social links; each group omitted when empty | two columns 6 + 6 from `lg`; arrow flips in RTL; email and phone always left-to-right | `components/shop/ContactDetails.vue` | decided | K1, K2 |
| Contact form card (`159:8764` form, moved to inline-end) | storefront | idle, field errors, sending, success, rate limited, too fast, failed; signed-in pre-fill; counter turning destructive past 1,000 | surface card, 1 px `line`, panel radius; fields use `TextField`; mirrors in RTL | `components/shop/ContactForm.vue`, `composables/useContactMessage.ts` | decided | K3, K4 |
| Status block (not drawn) | storefront | success disc with a short pop, title, line, outline "Send another message"; warning and destructive alert variants | `motion-safe` pop | `components/shop/ContactStatus.vue` | decided | K3 |
| Inverse pill with arrow disc (not drawn as a component) | storefront | pill link and submit button, hover, focus, disabled, loading | arrow disc flips in RTL | `components/design-system/ShopButton.vue` variant (new) or `ArrowPill.vue` | discovered | K2 |
| Footer Contact link and order-dialog message link | storefront | plain footer link; "Send a message" link at the end of the contact dialog | existing footer and dialog patterns | `components/shop/SiteFooter.vue`, `FooterContactDialog.vue` | decided | storefront-shell |
| Admin Shop content page (tabs About, Contact, Messages; dirty dot; stale notice) | admin-default | per-tab Save, skeleton, error with Retry, "Last changed by", status badges, View page links | one column on phones with a scrolling tab list; explicit `dir` on bilingual fields | `pages/admin/shop-content.vue` over `ui/tabs`, `ui/card`, `ui/badge`, `ui/alert`, `ui/button` | decided | `.specs/admin-shop-content/spec.md` |
| Admin rich-text editor (toolbar H2, H3, lists, link, undo, redo) | admin-default | focus, disabled, link dialog with inline error, per-language | client-only, own CSS, accessible toolbar names | `components/admin/AdminRichTextEditor.vue` over `ui/toggle`, `ui/dialog` | decided | ADR-0028 |
| Admin About fields (excerpt counter, hero field with arch preview, highlight rows) | admin-default | add, remove, up/down, limits; both alts required once an image exists | Persian first, English beside it | `components/admin/AdminAboutForm.vue`, `AdminImageField` (existing) | decided | `.specs/admin-shop-content/spec.md` |
| Admin Contact fields and link lists | admin-default | optional fields, duplicate label error, up/down and Remove, 6 and 8 row caps | same | `components/admin/AdminContactForm.vue`, `AdminLinkListField.vue` | decided | same |
| Admin Messages table and Sheet | admin-default | New and Handled tabs, search, filtered-empty, skeleton, error, purged row, Mark as handled confirmation, "no longer exists" | Sheet full width on phones | `components/admin/AdminContactMessages.vue`, `AdminContactMessageSheet.vue` over `ui/data-table`, `ui/sheet`, `ui/alert-dialog` | decided | like Reviews |
| Inbox type `contact.message_waiting` | admin-default | message-circle icon, teal tint (`bg-teal-500/15 text-teal-600 dark:bg-teal-400/20 dark:text-teal-400`) | per `inbox-icons.ts` | `app/components/admin/inbox-icons.ts` | decided | admin-notifications |

Token notes: only existing `Shop` variables are used (no new variable). The About H1 size (a very large display size with tight leading), the highlight index size and the Contact large-value size are recorded as inferred from the prototypes, not read from Figma, and are mapped to the existing text-size and `--shop-*` scale at build.

## Token mapping inventory

Source: Figma collection `Shop` (id `VariableCollectionId:8:3`), modes `Light` (default) and
`Dark`, 24 variables. Literal values live only in the CSS token file. Figma's shadcn-style
names exist only as WEB code syntax and are NOT imported (they would restyle the admin).

| Figma collection / variable | Figma mode | Semantic meaning | CSS custom property | Tailwind v4 utility/alias | Used by | Status / notes |
|---|---|---|---|---|---|---|
| Shop / `bg` | Light, Dark | Page background | `--shop-bg` | `bg-shop-bg` | header, page, top bar | verified |
| Shop / `surface` | Light, Dark | Card, pill, toast, footer | `--shop-surface` | `bg-shop-surface` | navbar, toast, footer, cart button | verified |
| Shop / `ink` | Light, Dark | Primary text | `--shop-ink` | `text-shop-ink` | all text; `--shop-ring` | verified |
| Shop / `muted` | Light, Dark | Secondary text | `--shop-muted` | `text-shop-muted` | helper text, inactive nav | verified |
| Shop / `line` | Light, Dark | Borders | `--shop-line` | `border-shop-line` | navbar, inputs, dialog, footer | verified; contrast below 3:1, see open items  |
| Shop / `inverse` | Light, Dark | Primary action fill | `--shop-inverse` | `bg-shop-inverse` | Login, active nav, logo mark, avatar | verified |
| Shop / `inverseInk` | Light, Dark | Text on `inverse` | `--shop-inverse-ink` | `text-shop-inverse-ink` | same | verified |
| Shop / `soft` | Light, Dark | Recessed fill | `--shop-soft` | `bg-shop-soft` | inputs, OTP, close button, active tab, hover, menu active item | verified |
| Shop / `popover` | Light, Dark (alias `surface`) | Overlay surface | `--shop-popover` (`var(--shop-surface)`) | `bg-shop-popover` | dialog, menus, tab bar | verified; alias  |
| Shop / `popoverForeground`, `cardForeground`, `secondaryForeground` | Light, Dark (alias `ink`) | Foreground pairs | `--shop-popover-foreground`, `--shop-card-foreground`, `--shop-secondary-foreground` (`var(--shop-ink)`) | `text-shop-*-foreground` | overlays, cards | verified; aliases  |
| Shop / `secondary` | Light (alias `surface`), Dark | Raised tile | `--shop-secondary` | `bg-shop-secondary` | brand/product tiles, note disc | verified |
| Shop / `destructive` | Light, Dark | Error | `--shop-destructive` | `text-shop-destructive` | OTP error, error toast | verified; Dark is a tint: text only  |
| Shop / `success`, `warning`, `info` | Light = Dark | Status accents | `--shop-success`, `--shop-warning`, `--shop-info` | `bg-shop-success` ... | toast side bar | verified; bars/icons only, never text  |
| Shop / `radius/card` | n/a | 16 px | `--shop-radius-card` | `rounded-shop-card` (`--radius-shop-card`) | inputs, OTP, tiles | verified |
| Shop / `radius/panel` | n/a | 28 px | `--shop-radius-panel` | `rounded-shop-panel` | dialog, popovers, menu | verified |
| Shop / `radius/pill` | n/a | 999 px | `--shop-radius-pill` | `rounded-shop-pill` | buttons, navbar, tab bar | verified |
| Shop / `space/page` | n/a | 64 px gutter | `--shop-space-page` (alias `--spacing-shop-page`) | `px-shop-page` | desktop gutter | verified |
| Shop / `space/2`, `space/3`, `space/4` | n/a | 8, 12, 16 px | none | Tailwind default `2`, `3`, `4` | gaps | **intentionally not imported**: equal to Tailwind defaults and barely bound |
| (hardcoded) shadow recipes | n/a | y/blur/alpha 4/12/.10, 8/24/.14, 16/36/.16, 18/40/.16 | `--shop-shadow-sm/md/lg/xl` | `shadow-shop-sm/md/lg/xl` | toast, tab bar, cart popover, dialog/menu | verified; promoted (4 of the 10+ recipes; others are landing) |
| (hardcoded) scrim | n/a | black 18 %, blur 6 (Figma 24, reduced by owner request), same in both modes | `--shop-scrim`, `--shop-scrim-blur` | `bg-shop-scrim` | dialog stage, cart scrim | verified; promoted |
| Menu kicker `#8a847c`, divider, active rail item `#f3f1ee` / `#2a2a2a` | Light, Dark | hard-coded in Figma | uses `muted`, `line`, `soft` | existing utilities | mega menu | **inferred deviation**: kicker 3.70:1 fails AA; mapped to `muted` |
| (inferred) focus ring | n/a | 2 px ring, 2 px offset in `bg`, color `ink` | `--shop-ring` | `ring-shop-ring` | all shell controls | verified (defined); **inferred**, not in Figma (G20) |
| (inferred) pastel tints | Light, Dark | not in Figma | `--shop-tint-rose/sage/lavender` | `bg-shop-tint-*` | landing Why-us number badges | **inferred**; light `#f5d9d6/#d9e8d8/#e3dff3`, dark deep tones `#3d2826/#24332a/#2c2940`; `ink` text on each is AA |
| (inferred) filter accents | Light, Dark | not in Figma | `--shop-accent-lavender/rose/sage/amber/sky/mint/peach` | `text-shop-accent-*` | shop filter titles (text and icon) while the group has a selection: Category lavender, Temperature rose, Occasion sage, Notes amber, Brands sky, Price mint, Available only peach | **inferred** (owner request 2026-11-09); light `#6b4fbb/#b4415a/#3a7247/#8a5b00/#2f6aa8/#1c7064/#a54a18`, dark `#b9a8f0/#f2a0b0/#9ccfa6/#e6c06a/#9cc3ef/#86d3c4/#f2b08a`; each is AA (>= 4.5:1) on `surface`, `soft` and `bg` in its mode |

Implementation note (tickets #28, #29, #30): the `--shop-*` layer, `@theme inline` aliases and
scoped bridge live in `app/assets/css/tailwind.css`. Light/dark values were checked in the
browser on `/en` (storefront surface, `--shop-bg` `#f3f1ee` / `#0e0e0e`); the Figma MCP was not
reachable from this environment, so values come from the 2026-10-17 research inventory, not a
fresh inspection. `tests/unit/architecture/tokens.test.ts` guards the structure. Fonts are
self-hosted (Inter and Vazirmatn, 400/500/600). The switches and the base Toaster are built;
the storefront toast wrapper in `design-system/` is not (the toast is styled by surface-scoped CSS
only), hence `in-progress`.

## Typography, fonts and layout facts

- Figma uses **Inter only**, Regular 400, Medium 500, Semi Bold 600; no local text styles; no
  Persian type. **Vazirmatn 400/500/600 for `fa` is owner-confirmed** (no Figma source). No 700.
- Shell sizes: kicker/tab label 11, caption 12, small body/labels/helper/toast 13, body 14,
  nav/button 14, input/footer link 15, CTA/avatar initial/menu item 15, logo/empty title 16,
  OTP digit/cart title 20, dialog title/panel heading 22.
- Layout: desktop 1440 (content 1312, gutter 64), mobile 390; no tablet frame; header 87 px;
  mobile top bar 390 x 60; tab bar 358 x 67; cart popover 420; dialog 420; mega-menu rail 248;
  control heights 44 (icon), 41 (Login), 46 (CTA), 37 (nav item), 52 (input), 52 x 56 (OTP digit),
  40 (avatar), 32 (close button).

## Gaps and conflicts register

Figma defects or omissions the shell resolves by inference; ids refer to the Figma research.

| Id | Gap | Resolution |
|---|---|---|
| G1-G3 | Signed-in header variants mis-drawn | Derive from guest header + 40 px avatar spec |
| G4-G5 | Mega menu hard-coded hex, dark border missing, per-frame widths | Use tokens; one panel width inside the 64 px slot |
| G6-G9 | Sign-in sending, rate-limited, network error, success, intent line, mobile, test-mode notice | Inline presentation per authentication spec; centered modal on mobile |
| G10 | Avatar menu | Dropdown on cart-dropdown surface |
| G11-G12 | Language/theme controls (undrawn), mobile top-bar controls | Shared switches with `variant` placed in the footer base row (owner decision 2026-10-18); mobile top bar is logo only as drawn |
| G13-G15 | Cart popover loading/error; mega-menu empty/loading/error | Skeleton + EmptyState + Retry |
| G16 | 404 page | EmptyState + primary CTA to Home |
| G18 | Mobile footer, Persian footer, footer without data | Stacked two-column grid; collapse rules |
| G19 | Toast placement, RTL | Top inline-start desktop, top-center mobile |
| G20 | Focus, hover, pressed, disabled, loading states | `--shop-ring`, `soft` hover, opacity dim |
| G21-G23 | Skip link, RTL/Persian versions, component-level dark | Specified in storefront-shell; verified by tests |
| Price | Menu product price bare in Figma | "From ... Toman" per catalog spec |
| Refunded | Order status `Refunded` after shipping contradicts order spec | Orders effort |
| L1 | Landing: Figma lacks Pause/Play, carousel/empty/error/unavailable/reduced-motion states, suggestion panel, Popular "View all" | Completed from the closest shop patterns and tokens; behavior per `.specs/landing/spec.md` |
| L2 | Landing: Figma "Why pick us" is three plain numbered cards | Replaced by the owner-chosen "Arches" panels |
| L3 | Landing: Figma shows the hero "From" pill on one arch only | Always visible on every slide |
| L4 | Reka Tabs generated ids differed between server and client, leaving aria-labelledby/aria-controls dangling | Landing uses `ShopTabs` with fixed ids. Root cause (server-only `onServerPrefetch` registration) is fixed in the shell, so Reka Tabs are usable again if wanted |
| S1 | Shop filters: the brand logo can be dark on a dark card (selected brand card, dark mode) | The logo sits on a white 96 x 36 plate; invisible on a light resting card, legible everywhere else (inferred) |
| S2 | Shop filters: Figma's slider ends are fixed bounds (100,000 to 400,000) | Bounds come from published prices rounded outward to the 10,000 step; the end labels show the current knob amounts with the unit |
| L5 | Unavailable dimming (opacity on the whole row/card) failed WCAG contrast in the search panel | Dim only the picture; text keeps full contrast (hero, Popular, search) |

Open design items for the owner (recorded, not blocking): Figma `line` borders give 1.17:1
(light) and 1.38:1 (dark) against `bg`, below WCAG 1.4.11 for input boundaries; kept as drawn.
Kicker `#8a847c` fails AA at 11 px; replaced by `muted`.

**Profile gaps (map "User profile")**

| Id | Gap | Resolution |
|---|---|---|
| P1 | No mobile profile frames or section switcher | Sticky pill row as a touch-draggable carousel below `lg` (decided after a prototype, branch `prototype/profile-shell`) |
| P2 | No fa/RTL frame | Logical properties; `dir="ltr"` for digits; Persian copy `unapproved` |
| P3 | No error, loading, disabled, focus or validation states | `--shop-ring`, `--shop-destructive`, `ui/skeleton`, `ShopButton` loading |
| P4 | Telephone field on Account | Dropped (decision log, C1) |
| P5 | Phone drawn as an editable field | Read-only with Change; OTP dialog reusing `OtpField` |
| P6 | Wallet shows one figure, no pending cards, thin history | Three values, Pending payments section, richer rows (decision log) |
| P7 | Address rows lack actions; the dialog lacks recipient phone and label | Edit and Remove, Default badge, the shared form |
| P8 | No archived or unavailable favorite row | Dimmed row with "No longer listed"; red "Unavailable" label |
| P9 | Two dialog chrome styles and a 12/32/.12 shadow | One shell, `--shop-shadow-xl`, shared scrim |
| P10 | Dark Addresses-Empty twin misplaces the Add address pill | Follow the Light frame |
| P11 | Sign out unreachable on phones (no avatar menu) | Footer Account column Sign out (shell spec) |

**Shop content gaps (map GitHub #273: About page, Contact page)**

| Id | Gap | Resolution |
|---|---|---|
| A1 | Figma draws a boxed row of three "About point" cards and no 0, 1 or 2 variants | Replaced by a numbered ruled list (0 to 3 items) chosen after the prototype |
| A2 | The hero is a grey rectangle of about 4:3 | A 3:4 portrait arch with a clip wipe (prototype variant B's image on variant A's layout); no variants stored, CSS cover crop |
| A3 | About and Contact are drawn on one page | Separate pages (owner decision); the Contact section moves to `/contact` |
| A4 | No body styling beyond two paragraphs; H3 style not drawn | Sticky-label reading layout, larger lead paragraph, H2 styled, **H3 style still open: complete from the H2 style at build** |
| A5 | No unavailable state, closing row, mobile, no-image or RTL frames | Completed from the empty state, the storefront tokens and logical properties; Persian copy unapproved |
| A6 | No dark-mode image treatment and no hero placeholder | The image shows as uploaded in both modes; with no image nothing is reserved; a real photo's dark treatment stays an open item |
| K1 | No Contact-only frame; the form is at the left | Form at the inline-end in a surface card; details stack at the inline-start following the owner's reference |
| K2 | Details drawn as a "Reach the shop" card with phone and address only | Email, phone with hours, address with maps link, messaging pills and social links, each omitted when unconfigured; pill and arrow disc inferred |
| K3 | No form states (errors, sending, success, rate limited, too fast, failed) | Completed from the shop's field, alert and toast patterns; no counts or references shown |
| K4 | No mobile, dark or RTL Contact frames | Stack details then form below `lg`; storefront tokens; logical properties and a flipped arrow in RTL |

## Explicit comparison checklist

The inventory is complete for a first pass only after these topics have been inspected and
marked `verified`, `not-applicable` with a reason, or `blocked` with an owner/action:

- [ ] Figma pages and the frames representing the v1 storefront surfaces.
- [ ] Variable collections, semantic aliases, and available light/dark modes.
- [ ] Color roles, foreground/background contrast pairs, status colors, and focus treatment.
- [ ] Typography families, styles, weights, line heights, and language/direction needs.
- [ ] Spacing, layout widths, control dimensions, breakpoints, border/radius and elevation.
- [ ] Reusable Figma components, properties, variants, and interactive states.
- [ ] Navigation, forms, buttons, inputs, selects, dialogs, popovers, tables where relevant.
- [ ] Storefront-specific perfume/catalog/cart/checkout components present in v1 designs.
- [ ] Required UI states that have no corresponding Figma frame.
- [ ] Mobile and desktop behavior, Persian RTL and English LTR.
- [ ] Admin components are mapped to default shadcn-vue primitives, not the storefront theme.
- [ ] Light/dark coverage is checked separately for storefront and admin surfaces.
- [ ] Portal/teleport-rendered content is considered for theme scoping.

## Resolving missing or conflicting designs

- Written behavioral specs outrank Figma for behavior and acceptance criteria.
- Existing Figma tokens/patterns outrank personal styling preferences for visual choices.
- A missing frame is not a reason to omit a required feature or state.
- Where the visual choice is straightforward, infer from the closest established pattern and
  record the source reference. Where multiple materially different directions are plausible,
  ask the product owner instead of presenting one option as an approved design.
- Any inferred dark-mode token must be clearly marked as inferred until confirmed against
  Figma or approved. Never state that a value came from Figma unless it did.
