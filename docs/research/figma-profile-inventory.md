# Figma inventory: profile sections (Account, Addresses, Wallet, Favorites) and their components

Research ticket default64bit/Perfume-Shop#137 (parent map #136). Read-only inspection of the live Figma file
`CC2UAvtrSVZeDoH9pWni5m` ("Atrr") on 2026-10-21 through the Figma MCP. Nothing in Figma, the specs or the
application code was modified. The proposal in section 9 is a proposal only: `.specs/design-system/component-inventory.md`
was not edited.

Method and limits (so the reader knows how far to trust each row):

- Tools used: `create_session`, `get_metadata` (every frame and component named in the ticket), `get_design_context`
  (frames `120:4857`, `120:4866`, `120:4874`, `120:4894`; dialogs `121:5240`, `121:5231`; empty-state instances `171:10367`,
  `172:724`, `172:564`; `Profile nav` `116:404`; the checkout address card `112:4744`; the two scrims `121:5230`, `121:5239`),
  `get_screenshot` (all 9 dark twins, both dialog frames, the three Empty variants, the checkout frame) and
  `get_variable_defs` (light: `120:4874`; dark: `121:5284`; dialogs `121:5231`, `121:5240`). Screenshots were downloaded
  to the session scratchpad and read, not committed.
- `get_design_context` returns a React reference with shadcn-style names (`--card`, `--primary`, ...). Those are the
  **web code syntax** names of the `Shop` collection, exactly as the shell inventory records; section 5 maps them.
- Dark frames: `get_variable_defs` on `121:5284` returned the Dark values (section 5), so that frame resolves in the Dark
  mode. The other eight dark twins are confirmed by their name, by a screenshot and by identical node structure; their
  explicit variable mode was not read one by one. `get_variable_defs` on a dialog node alone resolves to Light values
  even though the dialog sits in a Dark frame (the call reports the node's own mode), so dialog colours in Dark were
  taken from the screenshots `121:5329` / `121:5355` and not from variable values.
- NOT inspected: prototype reactions and motion (`get_motion_context` was not called), Code Connect mappings (not
  queried; the shell inventory states none exist), the component property definitions beyond what `get_metadata` shows
  (variant names), the exact icon glyph names (icons arrive as anonymous SVG assets), the `Orders` frames (out of scope
  except the shared sidebar), and the `Design V1.0` text stubs for profile flows (not read for this ticket).
- "NOT FOUND" means: not present in any frame, variant, layer name or text returned by the calls above. It is not proof
  that the owner has not planned it.

## 1. Where the frames live

All profile frames are on the page **Landing (`8:2`)** (the shop inventory documents the four pages of the file). The
Light frames sit in one column at canvas x 25466; the Empty variants at x 35066; the dark twins to the right of them
(for example `171:10374` at x 36666). Every frame is **1440 wide, desktop only**. No profile frame is 390 wide.

## 2. Frame register

All frames carry the shared header instance (`Header`, 1440 x 87, signed-in variant with avatar "N") and the same page
frame: `Content` with 64 px side padding, 40 px top, 64 px bottom, a 260 px `Profile nav` instance at x 64, a 32 px gap,
and a 1020 px `Section` at x 356. Section children are separated by 20 px.

| Frame | Light | Dark twin | Size (Light) | What is drawn |
|---|---|---|---|---|
| Profile / Account | `120:4857` | `121:5257` | 1440 x 650 | Title "Account", note, **Details card** (1020 x 298) with four `Checkout field` instances (Given name, Family name side by side; Phone; Telephone with placeholder "Optional"), and a **Save** pill (77 x 45) outside the card. |
| Profile / Addresses | `120:4866` | `121:5272` | 1440 x 566 | Title, note, **two `Address option` rows** (1020 x 100 each, gap 12: "Default" with the filled mark and `soft` fill, "Saved" with the empty mark and a bordered card fill), and an outlined **Add address** pill (131 x 47). |
| Profile / Wallet | `120:4874` | `121:5284` | 1440 x 790 | Title, note, **Balance card** (1020 x 247: "Spendable", amount "300,000 Toman" at 40 px, a **Hold** strip "200,000 Toman is on hold for a payment.", **Add balance** pill 128 x 45), heading "Transactions", **Transactions card** (1020 x 192) with two `Wallet transaction` rows ("Charge / Increase / +500,000", "Order / Decrease / -200,000"). |
| Profile / Favorites | `120:4894` | `121:5318` | 1440 x 611 | Title, note, **three `Favorite row`s** (1020 x 100, gap 12: Bergamot Hour "From 180,000 Toman", Night Oud "From 210,000 Toman", Rose Water "From 160,000 Toman", each with a real product photo and a text "Remove"). |
| Profile / Add address | `121:5200` | `121:5329` | 1440 x 960 | The Addresses frame (same layers) under a full-frame `Scrim` (`121:5230`) and a centered 480 x 414 **New address** dialog (`121:5240`). |
| Profile / Add balance | `121:5212` | `121:5355` | 1440 x 960 | The Wallet frame under a `Scrim` (`121:5239`) and a centered 480 x 279 **Add balance** dialog (`121:5231`). |
| Profile / Addresses / Empty | `171:10297` | `171:10374` | 1440 x 594 (Dark 582) | `Empty state` Kind=Addresses (`171:10367`, 320 x 172) "No addresses yet" / "Add an address to use at checkout. Checkout only offers addresses you have saved." plus the **Add address** pill. |
| Profile / Wallet / Empty | `172:650` | `172:731` | 1440 x 780 | Balance card shrunk to 191 high with "0 Toman" and Add balance (the `Hold` strip layer `172:660` is present but **hidden**); the Transactions card holds `Empty state` Kind=Wallet (`172:724`) "No transactions yet" / "A charge or a payment for an order will show here." |
| Profile / Favorites / Empty | `172:490` | `172:570` | 1440 x 531 | `Empty state` Kind=Favorites (`172:564`) "No favorites yet" / "Save a perfume from its page. A favorite is the perfume, not a size." No action button. |

Light/Dark coverage is complete for all nine frames. One inconsistency between a twin pair: in `171:10297` (Light) the
**Add address** pill sits inside the `Address list` frame, centered under the empty state; in `171:10374` (Dark) it sits
outside the list, **left-aligned at the section edge**, 344 px below the section top (frame 582 high instead of 594).
Treat the Light arrangement as the intended one (it matches how the other empty states center their content); this is a
drawing defect, not a design decision.

### 2.1 Page copy drawn under each title (the "Note" line, 14 px muted)

| Frame | Note text | Observation |
|---|---|---|
| Account | "A guest reaches sign in before this page opens." | A developer note about the guard, not shopper copy. |
| Addresses | "Checkout selects one of these. One address is the default." | Describes behavior; the spec allows zero defaults. |
| Wallet | "A new wallet starts at zero. The balance changes only after a charge is verified." | Echoes the spec rule. |
| Favorites | "A favorite is the perfume, not a bottle size." | Explains the model. |

All four read as wireframe-stage explanations. They are not approved shopper copy; the map already says new copy is drafted
by the implementer and flagged `unapproved`.

## 3. Frame anatomy (read from `get_design_context`)

Common: page background `background`; cards `card` fill, 1 px `border`, radius `radius-lg` (28) for content cards and
`radius-md` (16) for list rows, fields and the nav; page title Inter Semi Bold 32; section note Inter Regular 14 `muted-foreground`.

- **Account.** `Details` card: padding 24, gap 16. `Name row`: two fields (477 each, 16 gap). Below: Phone and Telephone,
  each full width (970). Field = `Checkout field` (label 13 Medium muted, 8 gap, 48 high input, radius 16, 16 px side
  padding, placeholder 14 muted). Placeholders: "Given name", "Family name", "0912 000 0000", "Optional". `Save`: primary
  pill, padding 22 x 14, label 14 Medium `primary-foreground`.
- **Addresses.** `Address list` gap 12. `Address option` row: height 100, padding 14 x 16, gap 12, a 16 px `Mark` (filled
  dot for `Selected=Yes`, empty circle for `Selected=No`), copy stack gap 2: name 14 Medium, street line 13 muted, place
  line 13 muted ("City . State . 00000"). `Selected=Yes` = `muted` fill and **no border**; `Selected=No` = `card` fill +
  `border`. Add address pill: `card` fill, `border`, padding 22 x 14, label 14 Medium `foreground`.
- **Wallet.** Balance card padding 24, gap 16, radius 28. "Spendable" 13 muted; amount 40 Semi Bold, one text layer with
  the unit ("300,000 Toman"). `Hold` strip: `muted` fill, radius 16, padding 14 x 12, text 13 muted. Add balance: primary pill
  (128 x 45). "Transactions" heading 20 Semi Bold. Transactions card padding 24, gap 16, radius 28. `Wallet transaction`
  row: padding 14 y, left stack (reason 14 Medium `foreground`, direction 13 - muted for Increase, `destructive` for Decrease)
  and right amount 14 Medium. Amounts are drawn **without a unit** and with a typographic minus ("+500,000", "-200,000").
- **Favorites.** `Favorite row`: height 100, `card` fill + `border`, radius 16, padding 12 (inline-end 16), gap 16; photo
  64 x 72 radius 12 (cover); copy stack gap 4: name 16 Medium, price 13 muted ("From ... Toman"); **Remove** is a plain
  14 Medium text at the end (no button chrome, no icon, 54 x 17 hit area as drawn).
- **New address dialog.** 480 x 414, radius 28, `card`, 1 px `border`, shadow `0 16 40 / 0.16`, padding 24 top / 28 sides /
  28 bottom, gap 16. Head: title 18 Semi Bold; close = 32 px square radius 16, `muted` fill, 14 px X icon. Fields:
  State | City (two columns, 16 gap), Postal code, Address ("Street and number", a single-line field). `Save address`:
  full width, 48 high, primary pill.
- **Add balance dialog.** 480 x 279, radius 28, `card`, `border`, shadow `0 12 32 / 0.12`, padding 24, gap 16. Head: title 20
  Semi Bold; close = 32 px **circle**, `muted` fill, a text glyph "x" (20 Regular). Note 13 muted: "Card details stay on the
  payment page. The balance increases only after payment is verified." Field `Amount` with placeholder "Amount in Toman".
  `Continue to payment`: full width, primary pill, padding 14 y.
- **Scrim.** Both profile scrims: black at 18 % plus `backdrop-blur` 12 (not the shared 6 px; see C12).

## 4. Reusable components

All on the **Components** page unless noted; none has a Code Connect mapping that was returned by the design-context calls
(the descriptions below are the Figma component descriptions). Their node ids were returned by `get_metadata`.

| Component | Id | Kind and variants | What is drawn | Not drawn |
|---|---|---|---|---|
| Profile nav | `116:404` | Component set, `Active=Account` `116:197`, `Addresses` `116:224`, `Wallet` `116:251`, `Orders` `116:278`, `Favorites` `116:305`; each 260 x 244 | `card` panel, `border`, radius 16, padding 8, gap 4. Five rows, each padding 14 x 12, gap 10, an **18 px** icon + label 14 Medium. Active row = full-width pill `primary` fill with `primary-foreground` text and an "on" icon; resting rows `foreground` with an "off" icon. Order: Account, Addresses, Wallet, Orders, Favorites. Description: "Active item is bg-primary text-primary-foreground." | Hover, focus, pressed; a mobile form; any count badge; the Orders row has no content behind it in this effort. |
| Favorite row | `116:398` | Single component (760 x 100, stretched to 1020 in frames) | As in section 3. Description: "Remove takes it off the list." | The archived "No longer listed" row, the unavailable row, hover/focus on the row and on Remove, the removing/removed state, a link affordance (whole row or name linking to the perfume page). |
| Wallet transaction | `116:406` | Component set, `Direction=Increase` `116:388`, `Direction=Decrease` `116:393` (760 x 63) | Reason + direction + signed amount. Description: "The direction is text-muted-foreground." | Date/time, reference (order or payment), type icon, held/pending item, refund and admin-adjustment types, amount unit. |
| Address option | `110:209` | Component set, `Selected=Yes` `110:197`, `Selected=No` `110:203` (400 x 100) | Radio-like mark + name + street + "City . State . 00000". Description: "A saved address selected at checkout. Selected uses bg-muted. Resting uses bg-card border-border rounded-md." Instances are resized to the container width. | Row actions (edit, remove, set default), a default badge, recipient phone line, focus, hover, disabled, error. |
| Checkout / Add address | `112:4727` (frame, 1440 x 1119, Light) | Page frame, not a component | Checkout page behind the **same New address dialog** (`112:4797`, identical to `121:5240`). The checkout card `Delivery address` `112:4744` holds `Address selected` + `Address saved` + a **full-width** Add address button with a leading "+" icon (46 high, outlined). The same frame draws `Your details` with `Given name`, `Family name`, `Phone` and `Telephone, optional` (`112:4743`). | See the checkout effort. Only the dialog and the card are relevant to profile. |
| Checkout field | `105:197` | Single component (320 x 72), no variants | Label + 48 px input, placeholder only. Description: "bg-card border-border rounded-md. Label and placeholder use text-muted-foreground." Used for every profile field and both dialogs. | Filled value, focus, error with message, disabled, read-only, helper text, a numeric/amount variant, a field with a trailing action (the "Change" phone action). |
| Empty state | `170:513` | Component set, kinds Cart `170:477`, Products `170:485`, **Addresses `170:492`**, Orders `170:499`, Reviews `170:507`, **Favorites `172:477`**, **Wallet `172:483`** (320 x 172) | 96 px `muted` circle, 40 px outline icon, title 16 Medium, text 14 muted, centered. Addresses uses a map-pin glyph, Wallet a wallet glyph, Favorites a heart glyph (as seen in the screenshots). Description: "Illustrated empty list. ..." | An action slot (the Add address button is placed outside the component), loading/error variants. |
| Header (shared) | `33:14` (Account=Signed in, Active=Home) | see shell inventory | Used unchanged at the top of every profile frame, with **Home** active. | The spec says Home is not active on `/profile` (`activeNavItem` returns null); the frames still highlight Home, a drawing artifact. |
| Scrim | frames `121:5230`, `121:5239`, `112:4796` | Layer, not a component | Black 18 %, blur 12. | Reduced-motion/blur fallback. |

Not found as components: a `New address` dialog and an `Add balance` dialog exist only as **frame layers** (`121:5240`,
`121:5231`, and the checkout copy `112:4797`), a **Balance card** and **Hold strip** exist only as frame layers, and
there is **no Save/Primary button, Outline button or Dialog component** in the profile frames (every button is a
frame with a text child: `120:4864`, `120:4872`, `120:4884`, `121:5251`, `121:5237`).

## 5. Tokens, text styles and sizes

### 5.1 Variables used

`get_variable_defs` on `120:4874` (Light) returned 11 variables; on `121:5284` (Dark) the same 11. Collection `Shop`
(`VariableCollectionId:8:3`), modes Light `8:0` / Dark `8:1`. The profile frames use **no variable that the shell
inventory does not already list**. The `--spacing-2` (8) variable appears only inside the dialogs' fields.

| Figma code-syntax name | Shop variable (shell inventory) | Light | Dark | Repo token (`app/assets/css/tailwind.css`) | Used by |
|---|---|---|---|---|---|
| `--background` | `bg` | `#f3f1ee` | `#0e0e0e` | `--shop-bg` | page |
| `--card` | `surface` | `#ffffff` | `#171717` | `--shop-surface` | cards, fields, nav, dialogs |
| `--foreground` | `ink` | `#161616` | `#f6f3ee` | `--shop-ink` | titles, names, amounts |
| `--muted-foreground` | `muted` | `#6e6964` | `#a39e96` | `--shop-muted` | notes, labels, placeholders |
| `--border` | `line` | `#e4e0da` | `#2c2c2c` | `--shop-line` | card and field borders |
| `--primary` | `inverse` | `#161616` | `#f6f3ee` | `--shop-inverse` | active nav pill, Save, Add balance, Save address |
| `--primary-foreground` | `inverseInk` | `#ffffff` | `#161616` | `--shop-inverse-ink` | text on primary |
| `--muted` | `soft` | `#f7f5f2` | `#22201e` | `--shop-soft` | selected address, hold strip, close button, empty-state circle |
| `--destructive` | `destructive` | `#9c3b32` | `#f0b4ae` | `--shop-destructive` | wallet "Decrease" label |
| `--radius-md` | `radius/card` | 16 | 16 | `--shop-radius-card` | nav, rows, fields |
| `--radius-lg` | `radius/panel` | 28 | 28 | `--shop-radius-panel` | cards, dialogs |
| `--radius-full` | `radius/pill` | 999 | 999 | `--shop-radius-pill` | buttons, active nav row |
| `--spacing-2` | `space/2` | 8 | 8 | none (Tailwind `2`) | field label gap |

All Light and Dark values equal the repo's `--shop-*` values (checked line by line against `tailwind.css`). Dark
`destructive` `#f0b4ae` is a tint: the wallet "Decrease" label is text on `card`, which the shell inventory already
restricts to text use. No `success` colour is used for the Increase direction (it uses `muted`).

Hard-coded values (not variables): dialog shadows `0 16 40 / 0.16` (matches `--shop-shadow-xl`) and `0 12 32 / 0.12`
(**no matching token**; the nearest is `--shop-shadow-md` `0 8 24 / 0.14`); scrim black 18 % blur 12 (token
`--shop-scrim` 18 %, `--shop-scrim-blur` 6 px by owner decision). Not counted by script (the shop inventory counted fills
and strokes with `use_figma`; this ticket did not run scripts).

### 5.2 Text styles

Figma has no local text styles (shell inventory). Used here, all Inter:

| Use | Size / weight |
|---|---|
| Page title | 32 / 600 |
| Wallet amount | 40 / 600 |
| "Transactions" heading | 20 / 600 |
| Add balance dialog title | 20 / 600 |
| New address dialog title | 18 / 600 |
| Favorite name | 16 / 500 |
| Empty-state title | 16 / 500 |
| Nav label, address name, transaction reason/amount, button labels, Remove | 14 / 500 |
| Notes, placeholders, empty-state body | 14 / 400 |
| Field labels | 13 / 500 |
| Address lines, price, "Spendable", hold text, direction, dialog note | 13 / 400 |

New sizes against the shell inventory's list (11, 12, 13, 14, 15, 16, 20, 22): **32, 40 and 18** (the checkout card
titles also use 18). No Persian type exists (shell inventory: Vazirmatn 400/500/600 is owner-confirmed for `fa`).

### 5.3 Sizes and spacing

Page: 1440 wide, 64 gutter, content top 40, bottom 64, nav 260, gap 32, section 1020. Section rows gap 20 (title,
note, body, action); list rows gap 12; card padding 24; field = 72 (label 16 + 8 + input 48); button heights 45 (pill
with 14 y padding; the outlined one is 47 with its border) and 48 / 45 in dialogs; dialog width 480; close button 32;
avatar 40; icons 18 (nav), 16 (mark), 14 (close), 40 (empty-state glyph); photo 64 x 72 radius 12.

## 6. Matching existing code

Checked in this worktree (branch from `master`, commit `1e1d743`).

| Figma piece | Existing code | Match |
|---|---|---|
| Primary pill (Save, Add balance, Save address, Continue to payment) | `app/components/design-system/ShopButton.vue` (primary only, `h-10.25` = 41 px, spinner + `aria-busy`) | Partial: style matches; Figma heights are 45 / 48 (shell button scale is already 37/41/44/46, now 45/48 too); **no outline/secondary variant** for Add address (card fill + border). |
| Outlined pill (Add address) | none | Missing (needs a `ShopButton` variant, or a new `variant` prop). |
| `Checkout field` (all profile fields) | none under `components/design-system/` (the shell inventory plans `TextField.vue`; the sign-in phone input is inline in `components/shop/SignInForm.vue` with `ui/input`, `ui/label`) | Missing; the shell's planned `TextField` must grow error, read-only, helper, trailing-action and amount variants. |
| Dialog shell (New address, Add balance) | `ui/dialog` + the pattern in `components/shop/SignInDialogHost.vue` (`rounded-shop-panel bg-shop-popover border-shop-line shadow-shop-xl`, 420 px wide, `p-6`) | Partial: reusable pattern, but profile dialogs are 480 wide, with a different title size, close treatment and padding (C12). |
| Close button (32 px) | `ui/dialog` close (shadcn default) | To restyle once, not twice. |
| Profile nav | `components/design-system/PillNav.vue` (horizontal header pill) | Different: the profile nav is a **vertical** list inside a card with 18 px icons; it needs a new `components/shop/ProfileNav.vue` (nav links with `aria-current`, built from the same active-pill treatment). The avatar menu `components/shop/UserMenu.vue` already uses `@tabler/icons-vue` (`IconUser`, `IconPackage`, `IconWallet`, `IconHeart`); a map-pin icon for Addresses is not yet used. |
| Address option | none | Missing; new `components/shop/AddressRow.vue` (profile) and a selectable variant for checkout. |
| Favorite row | none | Missing; new `components/shop/FavoriteRow.vue`. |
| Wallet transaction | none | Missing; new `components/shop/WalletTransactionRow.vue`. |
| Balance card, Hold strip | none | Missing; `components/shop/WalletBalanceCard.vue`. |
| Empty state | none (shell inventory: planned `design-system/EmptyState.vue`, 7 kinds, Cart first; Addresses, Favorites, Wallet kinds are exactly the ones needed here) | Missing. |
| Avatar | `ui/avatar`, used inside `UserMenu.vue` | Header concern, not profile. |
| Toast | `ui/sonner` + surface-scoped CSS (`tailwind.css`) | Exists, in-progress (shell inventory). |
| Scrim / backdrop | `app/components/shop/HeaderBackdrop.vue` (header overlays), `--shop-scrim`, `--shop-scrim-blur: 6px` | Token exists; dialog stage styling to reuse. |

Route and data facts seen while checking (read-only, relevant to implementers):

- `app/composables/useShopRoutes.ts` has `profile()`, `orders()`, `wallet()`, `favorites()` but **no `addresses()`**.
- The avatar menu order is Profile, Orders, Wallet, Favorites (storefront-shell spec); the Figma profile nav is Account,
  Addresses, Wallet, Orders, Favorites. **Addresses is not in the avatar menu**, and the menu has no "Account" label
  (it says "Profile").
- `shared/utils/nav.ts` `isPrivateUserOrAdminPath` still lists the stale bases `/wallet` and `/orders` besides
  `/profile` (the map says the stale `/wallet/**` rule is removed).
- `server/database/schema/engagement.ts` has `addresses` (`label`, `province`, `city`, `postalCode`, `addressText`,
  `recipientPhone`, `isDefault`; one default per user) and `favorites`; `server/database/schema/wallet.ts` and
  `payments.ts` hold the ledger, holds and payment intents. `server/api/v1/me/**` **does not exist yet** in this branch
  (the map describes a favorites API under it; nothing is in `server/api` except auth, catalog menu, site info and
  health), so the favorites API is not here to compare.
- `i18n/locales/{en,fa}.json` contain only the shell/auth keys (`nav.profile` ...); no profile copy exists yet.

## 7. Gap list

Format follows the shop inventory (id, gap, closest existing pattern). "Closest pattern" entries are **proposals for the
spec tickets, not decisions**; behavior is owned by the written specs.

### 7.1 Cross-cutting

| Id | Gap (not drawn or conflicting) | Closest pattern / note |
|---|---|---|
| PG1 | **No mobile frame for any profile section or dialog** (all 1440 wide). Open: how a phone user moves between the four sections (the 260 px sidebar cannot exist; the mobile tab bar only has a Profile tab to `/profile`), page paddings, dialog as centered modal versus bottom sheet, row layouts at 358 px. | The shop's mobile filter drawer (`153:8248`: handle + sheet) and the sign-in dialog (centered modal on mobile) are the two drawn mobile overlay patterns. A section switcher is a layout choice the owner should confirm (for example a horizontally scrolling `PillNav`-style row); no frame supports it. |
| PG2 | **No fa/RTL frame**; all text is English, the nav sits at the left. Needed: nav at inline-start, mirrored rows (the mark, the photo, "Remove" swap sides), Persian digits and `تومان` for amounts and postal codes, LTR phone/postal inputs inside RTL, Persian type (Vazirmatn). | Logical properties, `dir="ltr"` on numeric inputs (as `OtpField`), localized money format. |
| PG3 | **No form states**: the single `Checkout field` has no focus, filled, error + message, disabled, read-only or helper state; no required marker; no submit/saving state on any button; no unsaved-changes treatment. | Shell `TextField` plan; `ShopButton` `loading`/`disabled`; `--shop-destructive` for errors; `--shop-ring` focus. |
| PG4 | **No loading or error state for any page**: no skeletons (balance, rows, photos), no retry for a failed list, no "session expired" state. | `ui/skeleton`; toast Error `167:488`; retry pattern from the shell G13-G15 resolutions. |
| PG5 | **No hover, focus, pressed or disabled** for nav rows, address rows, favorite rows, "Remove", pills (same as shell G20). | `soft` hover, `--shop-ring`, opacity dim. |
| PG6 | **No success/failure feedback copy**: only toast copy "Saved to favorites" (`167:477`) and "Payment was not verified" (`167:488`, Error), "Opening payment" (`167:512`, Loading) exist from the shop set; nothing for "Address saved", "Address removed", "Name saved", "Favorite removed", "Phone changed". | Toast Default/Success/Error types. |
| PG7 | Notes under titles are wireframe explanations (section 2.1), no Persian copy exists, no helper copy for fields. | Implementer drafts, flags `unapproved` (map "Not yet specified"). |
| PG8 | **No guard/redirect frame** (guest opening a profile URL is a 302 to sign-in per spec; no visual needed) and **no 404 for `/profile/orders`** (the map says normal 404). | Existing 404 plan (shell G16). |

### 7.2 Account

| Id | Gap | Closest pattern / note |
|---|---|---|
| PG9 | **Phone is an ordinary editable field** ("0912 000 0000" placeholder). Needed: read-only phone with a "Change" action, and the whole **phone-change OTP dialog** (new number step, code step, wrong code, expired, too many attempts, number already in use, success, resulting toast). NOT FOUND: any frame or layer for it. | Sign-in dialog `44:106` has the five drawn steps (phone, code, wrong code, expired, too many attempts) in a 420 px modal and `OtpField`; reuse that dialog shell and the `Checkout field` (read-only variant). |
| PG10 | **Telephone field** is drawn (see C1); drop it. Also nothing shows the Persian-name case, max lengths, trimming or required-ness for given/family name (spec: editable; required-ness of each is not stated either). | Needs the profile spec to say whether either name may be empty (the avatar uses `givenName`, which can be null). |
| PG11 | **Dirty/pristine behavior of Save**: no disabled state, no "Saved" confirmation, no error. | `ShopButton` `disabled`/`loading`, toast Success. |
| PG12 | The page is a bare form; no Telegram-subscription note even though a phone change invalidates a Telegram subscription (spec). | Copy belongs to the dialog confirm step; not a Figma frame. |

### 7.3 Addresses

| Id | Gap | Closest pattern / note |
|---|---|---|
| PG13 | **No row actions**: edit, remove, set as default, label. A row has only a mark and text. NOT FOUND: edit-address frame/dialog, remove confirmation, default toggle/badge, "Make default" affordance. | Avatar-menu sign-out confirmation (`AlertDialog`) for remove; the New address dialog reused with prefilled values for edit; `Address option` mark for default. |
| PG14 | **New address dialog fields differ from the spec**: no recipient phone (required), no label (optional name), no default toggle; "State" instead of Province; no error states (invalid postal code: must be 10 digits; empty fields; phone). Province/city may be selects rather than free text (nothing drawn). | `Checkout field`, `ui/select`; postal and phone as LTR numeric inputs. |
| PG15 | **Meaning of the mark** (a radio dot) is ambiguous on the profile page: the checkout uses it to pick the delivery address; on the profile the filled row is labeled "Default". The spec allows zero or one default, but both frames always draw exactly one. NOT FOUND: the zero-default state and the one-default-only transition. | Needs the spec to state the rule (it does: at most one default); a default badge would be inferred. |
| PG16 | **Long/missing values**: no truncation or wrap for long address text, no recipient phone line, no label fallback (the drawn name text is "Default"/"Saved", which cannot be the address label because the label is optional). | Row copy with `truncate`, line clamp, province + city as the fallback title. |
| PG17 | Empty state button misplacement in the Dark twin (section 2). Dialog opened from the empty state, the 0/1/many-address layouts, and a maximum number of addresses (spec states none). | Light `171:10297`. |
| PG18 | The checkout and profile dialogs are the **same** frame; one reusable `AddressDialog` serves both, but checkout has an extra "recipient phone override for this order" that the profile does not (spec). | Single component, a prop. |

### 7.4 Wallet

| Id | Gap | Closest pattern / note |
|---|---|---|
| PG19 | **Only "Spendable" is shown, plus a "Hold" sentence.** Spec (wallet spec, decision log) requires three values: posted balance, held funds, available to spend, with available = posted - holds. NOT FOUND: a posted-balance layer and a held-funds layer as separate figures. | Reuse the Balance card: the 40 px figure is the natural place for available to spend; posted and held as secondary 13 px rows. Record as a layout choice. |
| PG20 | **No pending or unknown top-up cards.** The spec requires each pending/unknown top-up to be prominently displayed with amount and state (plus its own deadline). NOT FOUND: any layer. Needed states: pending (in progress with deadline), unknown (awaiting reconciliation), expired, failed, cancelled; several at once; a "Continue payment" action while redirects remain (max three). | `Hold` strip (muted card fill) or toast-like side-bar cards (`--shop-warning`/`--shop-info`, 5 px inline-start bar from the toast, `Wallet on hold` Warning toast copy exists: `167:496`). |
| PG21 | **Transaction list is flat and minimal**: no date/time, no reference (order number, payment reference), no type for refund and admin adjustment, no pending reservation item, amounts without unit, sign via typographic minus. Increase uses `muted`, not a success treatment. | Row `116:388`/`116:393`; add a secondary line for date and reference. |
| PG22 | **No pagination or infinite scroll** for the history (storefront lists use infinite scroll in batches of 24 per `AGENTS.md`; the profile is not a product grid, so the rule is unclear), no filter, no "load more", no loading/error. | Needs a decision; `AGENTS.md` only fixes product grids and admin tables. |
| PG23 | **Add balance dialog**: amount field only. NOT FOUND: invalid amount (empty, 0, non-integer, provider limit exceeded), formatted input (thousand separators, Persian digits), quick-amount chips (nothing in the spec), submitting ("Opening payment" toast exists), payment redirect state, **return-from-gateway result states** (verified, failed, cancelled, unknown) and where they surface. | Toast Loading/Success/Error; dialog close; `Checkout field` amount variant. |
| PG24 | **Zero-balance state with a hold** (balance 0, no hold) draws `Hold` hidden; the layout shifts (Add balance moves up, card height 191). Also not drawn: negative-looking cases (none allowed), very large amounts (wrap), "Add balance" disabled/loading. | `172:650`. |
| PG25 | The hold wording ("on hold for a payment") is generic; spec says the hold is tied to pending orders and is released on cancellation/expiry; the hold strip has no link to the order. | Order link is the Orders effort. |

### 7.5 Favorites

| Id | Gap | Closest pattern / note |
|---|---|---|
| PG26 | **Archived "No longer listed" row** (localized, non-linked, with a remove action) is NOT FOUND. | `Favorite row` with a dimmed photo (like the dimmed unavailable cart line `40:59`), the title replaced by the localized label, no price. |
| PG27 | **Unavailable perfume row** (published but unavailable): spec says it stays in the list and does not become purchasable; no variant is drawn. | Shop card unavailable treatment (`61:7`: red "Unavailable" label). |
| PG28 | **Row link and Remove behavior**: no indication that the row opens the perfume (dialog on desktop, page on mobile), no remove confirmation/undo, no removing/removed state, no optimistic-removal treatment. Remove has a 54 x 17 hit area. | `ShopButton` ghost variant, or text button with a 44 px target; toast Default for "removed". |
| PG29 | Ordering (most recently favorited first) and the **many-favorites** case (infinite scroll or full list) are not drawn; photo missing fallback; brand not shown on the row; price reads "From ... Toman" (matches the catalog rule). | Product card image fallback (catalog spec). |
| PG30 | **Guest favorite resume and the heart on cards** are outside this section (shop inventory G8, G23). | n/a |

### 7.6 Dialogs

| Id | Gap | Closest pattern / note |
|---|---|---|
| PG31 | Two dialogs drawn with **different chrome** (section 3): title 18 vs 20, padding 28/24 vs 24, close square-r16 + SVG icon vs circle + text "x", shadow `16/40/.16` vs `12/32/.12`; the sign-in dialog is 420 wide, these are 480. | One dialog shell (shell inventory: design-system Dialog shell). |
| PG32 | No mobile sheet; no footer layout for secondary action (Cancel); no Escape/focus-return/backdrop-click behavior drawn (Reka handles it); no scroll behavior for a tall form on short screens. | `SignInDialogHost.vue` uses `max-h-[calc(100dvh-2rem)]` + `overflow-y-auto`. |

## 8. Figma-versus-spec conflicts

"Resolution" cells are proposals; behavior follows the written specs per `AGENTS.md`.

| Id | Figma | Spec / decision | Proposed resolution |
|---|---|---|---|
| C1 | Account frame draws an optional **Telephone** field (`145:8108`, second field) | `.specs/profile/spec.md`: identity = given name, family name, sign-in phone. The map: Telephone dropped (checkout-only order contact, not stored on the account). The checkout frame `112:4727` shows the same field inside `Your details` (`112:4743` "Telephone, optional"), so the Account card appears to be a copy of that card. | Drop the field. Record in the decision log (map instruction). Keep it on checkout only. |
| C2 | Phone is a normal editable `Checkout field` with placeholder "0912 000 0000" | Profile spec: a phone change needs OTP to the new number; canonical `+989XXXXXXXXX`; unique among active and retained accounts; the phone is the sign-in identity | Read-only field + "Change" action opening the OTP flow (map decision). Local-format display `0912 000 0000` vs canonical form is a display choice to confirm. |
| C3 | Wallet shows one figure "Spendable" and a hold sentence | Wallet spec + decision log: posted, held, available; "Available to spend" is the term | Show all three; rename label (copy is unapproved either way). |
| C4 | Transactions: "Charge / Increase +500,000" and "Order / Decrease -200,000" while the page also says "200,000 Toman is on hold" | Wallet spec: a hold is **not** a posted debit and may be shown only as a separate pending reservation item; history lists top-ups, order debits, refunds, adjustments, with reference and timestamp | The sample "Order -200,000" row contradicts the hold sentence unless it is the pending reservation; treat the sample data as illustrative. Add date and reference; refund/adjustment/reservation row variants are inferred. |
| C5 | Add balance dialog: "Amount in Toman", note "Card details stay on the payment page. The balance increases only after payment is verified." | Wallet/payments spec: positive integer Toman; provider-specific limits only; no shop min/max; verified before credit; no card data | Matches. Amount validation and provider-limit error are missing (PG23). |
| C6 | New address dialog: State, City, Postal code, Address | Profile spec: province, city, 10-digit postal code, full address text, **valid recipient phone**, optional label, default choice | Add recipient phone, label, default controls; "Province"; digits-only 10 postal validation (schema check `addresses_postal_code_format`). |
| C7 | Address rows have no edit/remove/default controls; the filled row is named "Default"; there is always exactly one default | Profile spec: add, edit, label, choose default, remove; zero defaults allowed; editing or removing never changes order snapshots | Add actions and a zero-default state; mark semantics need a decision (PG15). |
| C8 | Favorites: row = photo, name, "From ... Toman", "Remove" | Profile spec: current favorites newest first; archived perfume shown as non-linked "No longer listed" with remove; unavailable perfumes stay | Add the two row variants (PG26, PG27). |
| C9 | Profile nav order Account, Addresses, Wallet, Orders, Favorites; the nav is a sidebar; the header highlights Home | Storefront shell: avatar menu is Profile, Orders, Wallet, Favorites; on profile routes no header item is active (`activeNavItem` null); mobile has only a Profile tab | Keep the nav order from Figma for the sidebar. Decide whether Addresses joins the avatar menu (shell spec change) and how the mobile section switcher works. Header active state follows the shell spec, not the frame. |
| C10 | Frames show "A guest reaches sign in before this page opens." as page copy | Behavior (302 to `/sign-in?redirect=...`) is not shopper copy | Do not render it. |
| C11 | Field note copy and "Spendable"/"Hold" wording are English only | Localization spec: `fa` has Persian digits, Jalali dates, `تومان` | Implement with i18n; copy `unapproved`. |
| C12 | Scrim blur 12; New address dialog shadow `16/40/.16`, Add balance dialog shadow `12/32/.12`, 480 wide, two chrome styles | Shell tokens: scrim blur 6 (owner reduction of Figma 24), `--shop-shadow-sm/md/lg/xl`, dialog 420 | Use the shared scrim (6) and `--shop-shadow-xl`; one dialog shell, width 480 for these two forms (a documented exception to 420, or 420 if the owner prefers). The `12/32/.12` shadow is not promoted. |
| C13 | Page title 32/600, balance amount 40/600, dialog title 18 | Shell type list stops at 22 | Add 32, 40 and 18 as recorded sizes (inferred from Figma, no new variable). |
| C14 | Dark Addresses Empty twin places the Add address pill left-aligned outside the list | Light twin centers it | Follow Light; defect. |
| C15 | `Profile nav` includes an **Orders** row | Orders page is out of scope (map): `/profile/orders` answers a normal 404 | Keep the row as drawn (map decision); no stub page. |

## 9. Proposed update for `.specs/design-system/component-inventory.md` (proposal only)

Replace the single row "Favorite row `116:398`, Profile nav `116:404`, Wallet transaction `116:406`" and the
"Checkout checkbox `105:209`, Address option `110:209`" row in "Components inventoried by name only" with a dedicated
section, and extend the gaps register. Statuses stay `discovered` or `mapped`; nothing here is `verified`.

### 9.1 New table: profile components

| Figma page/component | Surface | Variants/states to cover | Responsive / RTL / dark requirements | Intended Vue path | Status | Gaps / source reference |
|---|---|---|---|---|---|---|
| Profile nav `116:404` (`Active=Account/Addresses/Wallet/Orders/Favorites`) | storefront | active, resting, hover, focus (added); Orders row present, target 404 | desktop 260 px card at inline-start; **mobile form undrawn**; mirrors in RTL; dark via mode | `components/shop/ProfileNav.vue` (links, `aria-current`) | mapped | PG1, PG5; active pill treatment from `PillNav`/shell; 18 px icons from `@tabler/icons-vue` |
| Checkout field `105:197` | storefront | default, filled, focus, error + message, disabled, read-only (phone), amount, numeric LTR (added) | `dir="ltr"` for digits in RTL; 48 px input | `components/design-system/TextField.vue` (already planned) | mapped | PG3, PG9, PG14, PG23; single drawn variant |
| Outlined pill button (Add address, frame layers `120:4872`, `112:4748`) | storefront | default, hover, focus, disabled, loading; with leading icon (checkout) | both modes | `components/design-system/ShopButton.vue` variant `outline` (new) | discovered | not a Figma component; PG5 |
| Address option `110:209` (`Selected=Yes/No`) | storefront | default/selected, **default badge** (added), edit, remove, focus, long text | both modes; mark swaps side in RTL | `components/shop/AddressRow.vue` (profile), selectable variant for checkout | discovered | PG13, PG15, PG16 |
| New address dialog (frame layers `121:5240`, `112:4797`) | storefront | create, edit (added), validation, saving, error; recipient phone, label, default (added) | 480 px desktop; mobile undrawn; scrim 18 % + blur 6 | `components/shop/AddressDialog.vue` over the design-system Dialog shell | discovered | PG14, PG18, PG31, PG32; C6, C12 |
| Favorite row `116:398` | storefront | published, **unavailable** (added), **archived "No longer listed"** (added), removing | link area, `Remove` 44 px target; photo fallback; mirrored | `components/shop/FavoriteRow.vue` | discovered | PG26-PG29 |
| Wallet balance card and Hold strip (frame layers `120:4879`, `120:4882`) | storefront | posted, held, available (added), zero balance, hold hidden | desktop card; mobile undrawn; Persian digits + `تومان` | `components/shop/WalletBalanceCard.vue` | discovered | PG19, PG24; C3 |
| Pending / unknown top-up card (undrawn) | storefront | pending (deadline), unknown, expired, failed, several at once, continue payment | inferred from Hold strip + toast side-bar colours | `components/shop/TopUpIntentCard.vue` | discovered | PG20; spec-driven |
| Wallet transaction `116:406` (`Direction=Increase/Decrease`) | storefront | top-up, order debit, refund, adjustment, pending reservation (added); date, reference | amount sign and unit in RTL; Persian digits/Jalali dates | `components/shop/WalletTransactionRow.vue` | discovered | PG21, PG22; C4 |
| Add balance dialog (frame layers `121:5231`) | storefront | idle, invalid amount, submitting, provider-limit error | 480 px; mobile undrawn | `components/shop/AddBalanceDialog.vue` over the Dialog shell | discovered | PG23; C5 |
| Phone-change dialog (undrawn) | storefront | new number, code, wrong code, expired, locked, in use, success | reuses `OtpField`, sign-in dialog shell | `components/shop/PhoneChangeDialog.vue` | discovered | PG9; spec-driven |
| Empty state `170:513` kinds **Addresses `170:492`, Favorites `172:477`, Wallet `172:483`** | storefront | the three kinds; optional action slot (added) | 320 x 172 stack, centered | `components/design-system/EmptyState.vue` (planned) | mapped | action slot is undrawn (Add address sits outside) |

### 9.2 Token notes to append

- The profile frames use only existing `Shop` variables (table in section 5.1); no new variable is required.
- New text sizes to record as inferred from Figma: 32 (page title), 40 (balance amount), 18 (dialog and card titles).
- Hard-coded in Figma, not promoted: dialog shadow `0 12 32 / 0.12`; use `--shop-shadow-xl`. Profile scrims use blur 12; the shared scrim token (6) wins (owner decision).
- Typography stays Inter for `en` and Vazirmatn for `fa`.

### 9.3 Gaps to append (ids local to this inventory)

| Id | Gap | Resolution (proposed) |
|---|---|---|
| P1 | No mobile profile frames; no section switcher | Desktop sidebar maps to a scrolling pill row on mobile; owner to confirm; page content from the desktop frames stacked at 358 px |
| P2 | No fa/RTL | Logical properties; `dir="ltr"` for digits; Persian copy `unapproved` |
| P3 | No error/loading/disabled/focus/validation states | `--shop-ring`, `--shop-destructive`, `ui/skeleton`, `ShopButton` `loading` |
| P4 | Telephone field on Account | Dropped (map decision); record the conflict C1 in the decision log |
| P5 | Phone read-only + OTP change dialog | Reuse sign-in dialog and `OtpField` |
| P6 | Wallet three-value display, pending/unknown top-up cards, richer history, posted vs held vs available | Compose from Balance card, Hold strip, toast side-bar colours |
| P7 | Address row actions, default semantics, recipient phone and label fields | Reuse the New address dialog for edit; confirmation via `AlertDialog` |
| P8 | Archived and unavailable favorite rows | Dimmed `Favorite row` with localized label |
| P9 | Two dialog chrome styles and a 12/32/.12 shadow | One Dialog shell, `--shop-shadow-xl`, shared scrim |
| P10 | Dark Addresses Empty twin misplaces Add address | Follow the Light frame |

## 10. What this ticket could not determine

- Whether a prototype or Code Connect mapping exists for the profile components (neither queried).
- The glyph names of the nav, mark and empty-state icons (SVG assets only), so icon mapping to `@tabler/icons-vue` is by
  appearance: user, map-pin, wallet, package, heart, plus (checkout), X.
- Whether the Dark dialog frames bind every fill to variables (only their screenshots and the Light node values were read).
- Contrast and focus ring values for the profile controls (not drawn; the shell's inferred `--shop-ring` applies).
- Any owner intent for the mobile layout, the pending top-up card visuals, the history pagination, and the Addresses item
  in the avatar menu. These are the questions the later tickets of map #136 must settle.
