# Figma inventory: shop, product dialog, reviews, cart dropdown

Research ticket default64bit/Perfume-Shop#106 (parent map #105). Read-only inspection of the live Figma
file `CC2UAvtrSVZeDoH9pWni5m` ("Atrr") on 2026-10-20 through the Figma MCP. Nothing in Figma, the specs or
application code was modified.

Method and limits (so the reader knows how far to trust each row):

- `get_metadata`, `get_screenshot`, and read-only `use_figma` scripts (outline dumps, text dumps, variable-binding
  counts, prototype-reaction scan). `get_design_context` was not called (this is an inventory, not an
  implementation); no Code Connect lookup was made; no motion data (`get_motion_context`) was queried.
- Every id below was returned by one of those calls. Anything not found is marked **NOT FOUND**, and
  "NOT FOUND" means "no frame, variant, layer name or text with that content was found by the scans described above", not proof that the owner has not planned it.
- Frame states were read from names, text content and screenshots. Dark frames were confirmed by explicit
  variable mode only where stated; the rest are confirmed by name and node count.

## 1. Where the frames live

The frame `153:7824` is **not on the page "Design V1.0"** (`0:1`). It is on the page **"Landing" (`8:2`)**
(parent chain `153:7824` > page `8:2` > document `0:0`). The file has four pages:

| Page | Id | Content |
|---|---|---|
| Design V1.0 | `0:1` | Ten sections (`3:2` ... `3:215`) of 1440 x 900 **text-only stub frames** ("Flow / State / What this state shows"). Visual design never replaced them. See section 8. |
| Benchmark and Design Style Refrences | `1:2` | Not inspected (not part of this ticket). |
| Landing | `8:2` | All **visual** frames: landing, menus, cart dropdown, sign-in, shop, product popup, reviews, empty states, checkout, profile, toasts. About 100 top-level frames at 1440 / 390 widths (the shop frames sit at canvas x 17496 to 21636). |
| Components | `33:12` | Reusable components and component sets (ids in section 3 to 6). |

## 2. Frame register (Landing page `8:2`)

All frames carry an explicit variable mode of the `Shop` collection (`VariableCollectionId:8:3`): Light = `8:0`,
Dark = `8:1`. Confirmed by `explicitVariableModes` on `153:7824`, `153:8377`, `153:7969`, `153:8248`,
`153:8597`, `153:8698`, `55:1345`, `56:1343`, `78:1984`, `151:7052`, `151:7256`, `151:7154`, `56:1306`,
`171:9593`, `171:11035`, `29:2`, `171:9015`. No frame in this table uses a Persian text or an RTL layout (see G1).

### 2.1 The Filters shop design (the one being implemented)

| Frame | Id | Size | Drawn |
|---|---|---|---|
| Shop / Filters / Desktop / Light | `153:7824` | 1440 x 1850 | Header `153:7825` (87 high), search `153:7827` (1312 wide), 300 px **filter rail** (`Shop filters` instance `153:8035`) + results column 980 wide (`153:8029`): heading "The shop" / "All perfumes", **sort control + open sort menu** (`153:7860`), two-column product grid of six cards (`153:7878`, cards 416 x 373, gap 32). The sort menu is drawn **open** and overlaps the area reserved above the grid; the closed state is only the control (`153:7861`). |
| Shop / Filters / Desktop / Dark | `153:8377` | 1440 x 1850 | Same structure (220 nodes, identical count), Dark mode. |
| Shop / Filters / Mobile / Light | `153:7969` | 390 x 1053 | Mobile header (logo only, 60 high), search, "All perfumes", **toolbar** (`Filters button` `153:8030` 96 x 37 + `Filter / Suggested` chip `153:7995`), **active filter chips** (`153:8034`, two `Active filter` instances "Men", "Cold"), two-column grid of 167 x 211 compact cards, tab bar (`Mobile nav` `153:8003`, 358 x 67). |
| Shop / Filters / Mobile / Dark | `153:8597` | 390 x 1053 | Same structure, Dark. |
| Shop / Filters / Mobile / Drawer / Light | `153:8248` | 390 x 966 | The mobile page of `153:7969` under a `Scrim` (`153:8274`) with a bottom `Filter drawer` (`153:8275`, 390 x 608: `Handle` 36 x 4 + a resized `Shop filters` instance `153:8277` 390 x 558). |
| Shop / Filters / Mobile / Drawer / Dark | `153:8698` | 390 x 966 | Same, Dark. |

Filter rail content (`Shop filters` component `152:7931`, 300 x 560; labels read from the screenshot of
`153:7824` / `153:8248`): **Category** (`Filter / Women`, `Filter / Men`), **Temperature** (`Filter / Cold`,
`Filter / Warm`), **Notes** (8 `Note / ...` pills: Lemon, Mint, Rose, Oud, Vanilla, Bergamot, Jasmine,
Sandalwood), **Brands** (8 `Brand / ...` cards: Chanel, Dior, Guerlain, Lancome, Hermes, Saint Laurent,
Givenchy, Cartier), **Price** (`Price range` `152:8023`, 100,000 to 400,000, two knobs), **Available only**
(`Availability switch` `152:8032`). The Notes and Brands rows are wider than the 266 px rail and are
**clipped** in both desktop and mobile-drawer frames (a horizontal scroll or a wrap is implied but not drawn).
Drawn selections: Men, Cold, Lemon (one per group; whether groups are multi-select is not shown).

### 2.2 The "other" shop design (NOT being implemented; named here so it can be ruled out)

Two shop designs exist. The other one has **no filter rail**; it shows a "Notes" slider, a "Brands" slider
and a one-row chip toolbar ("Women / Men / Cold / Warm / Popular") with the sort control right-aligned, and a
**three-column** grid (1312 wide, cards 416 x 373).

| Frame | Id |
|---|---|
| Shop / Desktop / Light | `54:1143` (1440 x 1690) |
| Shop / Desktop / Dark | `55:1166` |
| Shop / Mobile / Light | `56:1212` (390 x 1165; notes + brands rails, chips "Women" / "Warm" + "Suggested", compact grid) |
| Shop / Mobile / Dark | `56:1380` |

Rule it out, but note that this design is the **backdrop of every product-popup, review-dialog and shop-empty
frame** (sections 2.3 to 2.5), so the dialog frames do not show the Filters shop behind them (G6).

### 2.3 Product opened: dialog (desktop) and full page (mobile)

| Frame | Id | Size | Drawn |
|---|---|---|---|
| Shop / Product popup / Desktop / Light | `55:1345` | 1440 x 984 | `Backdrop` (`98:2429`: the other shop design, blurred + dimmed) + `Stage` (`55:1370`) holding a **820 x 885 "Product popup"** (`55:1371`): `Product` card 820 x 536 (`Photo` 380 x 520 at left, `Details` 424 x 453) and a **separate** `Reviews` card (instance `78:1630`, variant Guest, 820 x 333) 16 px below. |
| Shop / Product popup / Desktop / Dark | `56:1343` | 1440 x 984 | Same, Dark. |
| Shop / Product popup / Desktop / Light / Signed in | `78:1984` | 1440 x 1167 | Same popup; `Reviews` is variant **Signed in** (`78:2022`), with a "Write a review" pill instead of the full-width "Sign in to write a review" bar. |
| Shop / Product popup / Desktop / Dark / Signed in | `78:2283` | 1440 x 1167 | Same, Dark. |
| Perfume / Mobile / Light | `56:1306` | 390 x 1482 | **Dedicated page**, not a dialog: header 64 high with `Back` ("< Shop") and a heart, full-width photo, brand / name / notes / description / "Women . Warm . Day", **"Bottle size, in Toman"** as five stacked row buttons (10 ml 180,000 selected ... 100 ml 420,000), inline Reviews, full-width "Add to cart", tab bar. |
| Perfume / Mobile / Dark | `56:1474` | 390 x 1482 | Same, Dark. |
| Perfume / Mobile / Light / Signed in | `78:2527` | 390 x 1477 | Same; "Write a review" pill; tab shows "Profile". |
| Perfume / Mobile / Dark / Signed in | `78:2723` | 390 x 1477 | Same, Dark. |

Popup `Details` (ids from `55:1373`): brand "Chanel" + 32 px `Close` (`55:1376`); "Bergamot Hour" (`55:1380`);
notes line "Bergamot, lemon"; two-line description; attribute line "Women . Warm . Day" (`55:1383`);
`Sizes` (`55:1384`): label "Bottle size" + five chips (`Size / 10 ml` 74 x 53 ... `Size / 100 ml`; chips wrap
4 + 1; each shows ml and a bare price, e.g. "180,000"); **first chip selected** (inverse fill); bottom row
`103:4383`: `Add to cart` (306 x 46) + `Save` heart (46 x 46, outline). The popup has **one photo**; no gallery, no
thumbnails, no quantity control, no price summary for the selected size beyond the chip.

### 2.4 Review frames

| Frame | Id | Drawn |
|---|---|---|
| Shop / Product / Review / Desktop / Light | `151:7052` (1440 x 1167) | Popup of `55:1345` + `Scrim` (`151:7193`) + **centered `Review dialog` (`151:7195`, 480 x 334)**: title "Write a review", close, "Your ranking" + 4 stars (4 filled, 1 empty), textarea placeholder "How does it wear?", "Submit review", note "An admin verifies it before it is shown." |
| Shop / Product / Review / Desktop / Dark | `151:7256` | Same, Dark. |
| Shop / Product / Review / Mobile / Light | `151:7154` (390 x 1382) | Perfume page + `Scrim` (`151:7194`) + **bottom `Review drawer` (`151:7201`, 390 x 334)** with handle; same content. |
| Shop / Product / Review / Mobile / Dark | `151:7366` | Same, Dark. |
| Shop / Reviews empty / Desktop / Light | `171:11035` (1440 x 984) | Popup with the reviews card in the **empty** state: heading "Reviews" + five empty stars, empty-state art, "No reviews yet" / "The stars stay empty until an admin verifies one.", full-width "Sign in to write a review" bar. Score and count layers are present but **hidden** (`171:12063`, `171:12064` on mobile). |
| Shop / Reviews empty / Desktop / Dark | `171:11464` | Same, Dark. |
| Perfume / Reviews empty / Mobile / Light | `171:11893` (390 x 1489) | Same empty state on the mobile page. |
| Perfume / Reviews empty / Mobile / Dark | `171:12139` | Same, Dark. |

### 2.5 Empty states, cart dropdown, toasts

| Frame | Id | Drawn |
|---|---|---|
| Shop / Empty / Desktop / Light | `171:9593` (1440 x 978) | **Other** shop design with the grid replaced by `Empty state` Kind=Products: "No perfumes found" / "Nothing matches this search. Try a perfume, a brand, or a note." The sort menu layer `171:9634` is hidden. |
| Shop / Empty / Desktop / Dark | `171:9805` | Same, Dark. |
| Shop / Empty / Mobile / Light | `171:10017` (390 x 808) | **Other** mobile design with the same empty state. |
| Shop / Empty / Mobile / Dark | `171:10157` | Same, Dark. |
| Cart dropdown / Light | `29:2` (1440 x 744) | **Filled** dropdown over the blurred landing hero: panel with the content of component `40:25`, at the right of the header (instance relationship not checked). |
| Cart dropdown / Dark | `29:91` | Same, Dark. |
| Cart dropdown / Empty / Light | `171:9015` | Empty dropdown: "Cart" / "0 bottles", Empty state Cart "The cart is empty" / "Add a perfume and a size. The quantity starts at one." |
| Cart dropdown / Empty / Dark | `171:9304` | Same, Dark. |
| Toast / Desktop / Light, Mobile / Light, Desktop / Dark, Mobile / Dark | `167:8982`, `167:8983`, `167:9120`, `167:9129` | The toast set; see section 6. |

## 3. Shop components (Components page `33:12`)

| Component | Id | Variants / properties | What is drawn | Not drawn |
|---|---|---|---|---|
| Shop filters | `152:7931` | single (300 x 560) | The six groups of section 2.1 in one card. | Occasion group, Unisex, size selector, "Clear all", result count, per-group expand/collapse, overflow behavior of Notes / Brands rows. |
| Filter chip | `61:85` | `Selected=No` `61:3`, `Selected=Yes` `61:4` | Pill (used for Women / Men / Cold / Warm / Popular and the mobile "Suggested" chip). | Hover, focus, disabled, count suffix. |
| Note pill | `61:86` | `Note=No` `61:10`, `Note=Yes` `61:11` | Pill with a 28 px swatch disc (selected = inverse fill + white disc). | Image note variant (spec allows a note image), hover, focus. |
| Brand chip | `61:5` | **single variant** (122 x 87: logo 96 x 36 + name) | Card with logo and name. | **A selected state is NOT FOUND**; brand cards are unselected in every frame. No fallback for a brand without an image (the products spec requires a design-system fallback). |
| Active filter | `150:350` | single (68 x 32: "Men" + remove) | Removable chip; used only in the mobile frames `153:7969`, `153:8248` (and their dark twins). | Not drawn on desktop at all; no "Clear all". |
| Price range | `150:355` | single (268 x 61) | Title "Price", track with fill, two 16 px knobs, ends "100,000" / "400,000" (bare numbers, no unit, no inputs). | Knob focus / drag, keyboard step, unit "Toman", invalid state, single-value state. |
| Availability switch | `150:372` | `On=No` `150:340` ("Unavailable perfumes stay listed."), `On=Yes` `150:345` ("Unavailable perfumes are hidden.") | Switch + two note strings. | Focus, disabled. |
| Sort control / Sort menu | frames `153:7861`, `153:7865` (not a component) | control "Suggested" + chevron (133 x 42); menu 220 x 226, six rows (`Sort / Suggested`, `Most seller`, `Cheapest`, `Most expensive`, `Newest`, `Oldest`), first row highlighted | Open desktop state only. | **Popular and Best seller as separate sorts, default Newest**; closed/focus states; the mobile sort menu (the mobile chip `153:7995` has no drawn menu). |
| Shop product | `61:87` | `Size=Desktop, State=Available` `61:6`, `Desktop/Unavailable` `61:7` (416 x 373), `Compact/Available` `61:8`, `Compact/Unavailable` `61:9` (167 x 211) | Desktop: 392 x 248 photo with a 34 x 34 `Save` heart, brand 13, name 18, notes 13, "From 180,000 Toman" 14. Compact: 149 x 132 photo, brand 11, name 14, price 12, **no heart**. Unavailable (seen on `153:7884`): dimmed photo and name, the price line replaced by a red "Unavailable". | Hover, focus, pressed, **filled/"saved" heart** (NOT FOUND), skeleton, image-missing fallback. |
| Search field | `61:2` | single (480 x 56) | Icon + "Search perfumes, brands, and notes" (15). The shop frames use a 1312-wide (desktop) / 358-wide (mobile) instance. | Focus, typing, suggestions panel (landing spec only), clear button. |
| Empty state | `170:513` | `Kind=Cart` `170:477`, `Products` `170:485`, `Addresses` `170:492`, `Orders` `170:499`, `Reviews` `170:507`, `Favorites` `172:477`, `Wallet` `172:483` | Products and Reviews kinds are used by the shop frames. | A "filtered, no results" variant with a clear-filters action. |

## 4. Product dialog and perfume page components

There is **no dedicated component** for the popup, the size chip, the Add-to-cart button or the Save button:
they exist only as frame layers inside `55:1345` / `78:1984` / `56:1306` (names `Size / 10 ml` `55:1387` ...,
`Add to cart` `103:4384`, `Save` `103:4386`). Mobile uses a different size control (full-width rows) from desktop
(chips). The close control is a 32 px round button (`55:1376`).

## 5. Review components

| Component | Id | Variants | What is drawn | Not drawn |
|---|---|---|---|---|
| Ranking | `74:68` | `Value=0` ... `Value=5` (`74:2`, `74:13`, `74:24`, `74:35`, `74:46`, `74:57`), 92 x 16, five 16 px stars | Read-only stars (also used as the interactive "Your ranking" in the form, set to `Value=4`). | Interactive hover / focus / keyboard states; the half "Star partial" for the average exists only as loose layers inside `Reviews` (`76:65`), not as a variant. |
| Review | `75:132` | `Rank=1` ... `Rank=5` (`75:2`, `75:18`, `75:34`, `75:50`, `75:66`) | Row: avatar initial (36 px), ranking, `Buyer mark`, quote (14). | Author name, date, long-text wrapping / truncation (the spec allows up to 1,000 characters), hidden / rejected. |
| Buyer mark | `150:369` | `Buyer=Yes` `150:332` ("Buyer" + bag icon), `Buyer=No` `150:338` (empty 18 x 25 spacer) | Pill badge. | n/a |
| Reviews | `76:428` | `Viewer=Guest` `76:52`, `Viewer=Signed in` `76:124`, `Viewer=Waiting` `76:212` | Heading "Reviews" + average stars + "4.7" + "3 verified"; three reviews; **Guest**: full-width black "Sign in to write a review" bar; **Signed in**: "Write a review" pill (`150:402`) and a hidden inline `Composer` (`76:194`: "Your ranking", text field, "Submit review", note) that the final frames replaced with the dialog / drawer; **Waiting**: the three reviews followed by the text "Waiting for verification. It stays hidden until an admin verifies it." | **`Viewer=Waiting` is not used in any composed frame** (only the component variant exists). Empty state is a separate frame (`171:11035`), not a variant. No "show more" / pagination for many reviews. |
| Review form | `150:361` | single (432 x 236) | "Your ranking" + `Ranking` (Value=4), textarea (placeholder "How does it wear?"), "Submit review" (432 x 45), note "An admin verifies it before it is shown." | Pre-selection: it is drawn with 4 stars chosen, but the reviews spec requires an explicit ranking (the empty `Value=0` exists). No character counter, validation error, submitting, success, server error, already-pending states. |

## 6. Cart dropdown and add-to-cart feedback

`Cart dropdown` component `40:25` (420 x 603) is the **filled** dropdown, contrary to the shell inventory's
"filled content out of scope" note: title row "Cart" (20) + "3 bottles" (13); `Lines` (386 x 296) with three lines
(`Line / Bergamot Hour` `40:31`: 64 x 80 photo, name, "50 ml", "310,000 Toman", quantity control `40:37` with minus,
"2", plus; `Line / Night Oud` `40:45`: "100 ml", "420,000 Toman", **trash** + "1" + plus; `Line / Rose Water` `40:59`:
dimmed, "30 ml . Unavailable", **trash only**, no stepper); `Discount` row (`40:69`: "Discount code" + "Apply");
`Totals` (`40:73`: Subtotal 1,220,000, Delivery 100,000, **Total 1,320,000 Toman**); full-width "Checkout"
(`40:83`); note "Sign in before checkout. A signed-in order can use the wallet." (`40:85`). The frames `29:2` /
`29:91` show it over a dark landing hero with the blurred backdrop. The empty state is `171:9015` / `171:9304`.

- The drawn lines show the **unit** price per line (310,000 for a quantity of 2) and the subtotal 1,220,000 includes
  the unavailable line (180,000). Whether the line price should show the unit price or the line total, and whether
  unavailable lines count toward the subtotal, are cart-spec questions, not Figma facts (G15).
- Toasts (`167:518`, 356 px, six types: `Default` `167:477`, `Success` `167:481`, `Error` `167:488`, `Warning`
  `167:496`, `Info` `167:504`, `Loading` `167:512`). Copy drawn: "Saved to favorites" / "Bergamot Hour is in your
  favorites." (Default), "Review sent" / "An admin verifies it before it is shown." (Success), "Payment was not
  verified" (Error), "Wallet on hold" (Warning), "Sign in to continue" (Info), "Opening payment" (Loading).
  **No toast copy exists for maximum quantity or for an unavailable perfume.**
- The **header cart counter** is not drawn: `Header` `33:62` (variants `33:13`, `33:14`, `35:4`, `77:197`) contains
  only the texts `M`, `Logo`, `Home`, `Shop`, `About`, `FAQ`, `Login`, `N` (no digits); `Mobile nav` `102:393`
  (8 variants) contains `Home`, `Shop`, `Cart`, `Login`, `Profile` only. A name / text scan for "badge", "counter",
  "count" over all shop, perfume and cart frames found only the review text "3 verified".
- **Motion** (image fly-to-cart, bell ring, counter count-up): a scan of `reactions` on 17 shop / popup / cart
  frames found **0 prototype reactions**; no animation frames or notes exist. Motion data was not queried.

## 7. Tokens

Collection `Shop` (`VariableCollectionId:8:3`), modes Light (`8:0`) and Dark (`8:1`), 24 variables (the only
local collection). Solid fills / strokes bound to a variable (counted by script):

| Scope | Fills bound | Strokes bound | Unbound |
|---|---|---|---|
| `153:7824`, `153:8377` (desktop Filters, L/D) | 129 / 129 | 43 / 43 | none |
| `153:7969`, `153:8597` (mobile Filters, L/D) | 47 / 47 | 28 / 28 | none |
| `153:8248`, `153:8698` (drawers) | 113 / 114 | 48 / 48 | one `#000000` (the scrim) |
| `55:1345`, `56:1343`, `78:1984` (popups) | 182 / 183 | 70 / 70 | one `#000000` (the scrim) |
| `151:7052`, `151:7154` (review dialogs) | 196 / 198, 84 / 85 | all | `#000000` (the scrim) |
| `56:1306` (perfume mobile) | 71 / 71 | 43 / 43 | none |
| `171:9593` (shop empty) | 84 / 84 | 31 / 31 | none |
| Components `152:7931`, `61:87`, `40:25`, `76:428`, `150:361`, `150:355`, `150:372`, `150:350` | all bound | all bound | none |
| Component `75:132` Review | 38 / 39 | 37 / 37 | one `#f3f1ee` fill (hard-coded) |
| `29:2` / `171:9015` (whole cart-dropdown frames) | 194 / 225, 168 / 199 | 50 / 54, 48 / 52 | 9 hard-coded colors; the panel component `40:25` itself is fully bound, so these belong to the landing backdrop layers (not attributed layer by layer) |

Consequence: the shop, dialog and review frames can be implemented from the existing `--shop-*` tokens in
`.specs/design-system/component-inventory.md` with no new token, apart from the scrim and shadow recipes (already
promoted) and the hex noted above. No new variable collection was found for this effort.

## 8. Text stubs on page "Design V1.0" (`0:1`)

The stubs `Perfume / Available` (`3:46`), `Perfume / Unavailable` (`3:50`), `Perfume / Sign in to save` (`3:54`),
`Cart / *` (`3:59` ... `3:79`) and the catalog stubs (`3:17` ... `3:41`) contain **only** three text layers each
("Flow", "State", "What this state shows"); they are earlier wireframe-stage descriptions, not designs. They are
not authority for behavior (the specs are), but they show intent: `3:50` "Same page, marked unavailable. No
control to add a bottle."; `3:54` "The perfume page stays put behind the sign-in ask."; `3:46` mentions images
(plural), notes with icons and further detail rows; `3:41` "Unavailable perfumes ... sit after every available
perfume". None of these states has a visual frame (G3, G7, G12).

## 9. Gap list

Format follows `.specs/design-system/component-inventory.md` (Id, gap, closest existing pattern to complete it
from). "Closest pattern" entries are **proposals for the spec tickets, not decisions**; behavior is owned by the
written specs.

### 9.1 Shop page

| Id | Gap (not drawn or conflicting) | Closest pattern / note |
|---|---|---|
| G1 | **No `fa` / RTL frame and no English-vs-Persian text sample** for any shop, dialog, review or cart frame; all inspected text is English. | Mirror via logical properties; the shell inventory already states the same limitation. |
| G2 | **Filters shop has no empty (no-results) frame.** `171:9593`, `171:10017` use the *other* shop layout, so empty-with-rail, empty-with-active-chips and a clear-filters action are not drawn. | `Empty state` Kind=Products `170:485` inside the results column. |
| G3 | **Infinite-scroll states are not drawn** (loading skeleton / spinner, retryable error, end-of-results, "load more" fallback, batch of 24). No skeleton variant of `Shop product` exists. | Reuse toast Loading `167:512` / Error `167:488` patterns; skeleton from `Shop product` `61:6` geometry. |
| G4 | **Filter groups differ from the catalog spec.** Drawn: Category (Women, Men), Temperature, Notes, Brands, Price, Available only. Missing: **Unisex**, **Occasion**, **bottle-size selector** (`size` parameter), and any "Clear all". Extra: Available only (no `available` parameter in the spec yet; the map settles to add it). | Women / Men chip `61:85` for Unisex; Note pill `61:86` or Filter chip for Occasion; chips for sizes. |
| G5 | **Sort menu lists six options** (Suggested, Most seller, Cheapest, Most expensive, Newest, Oldest). The spec has seven (Newest default, Oldest, Cheapest, Most expensive, Popular, Best seller, Suggested). Closed / focus / selected-check states and the mobile sort menu are not drawn (the mobile chip `153:7995` has no menu). | Reuse `Sort menu` `153:7865` (add the rows). |
| G6 | **Product dialog is drawn over the other shop** (three columns, notes / brands sliders), not over the Filters shop (rail + two columns). The grid behind the dialog is therefore not the implemented one; the scrim / blur is the only reusable fact. | Same `Backdrop` + `Stage` composition. |
| G7 | **No desktop dedicated perfume-page frame.** The direct-URL / refresh case on desktop (`/perfume/{slug}`) has only the text stub `3:46`; the visual frames are the desktop popup (`55:1345`) and the **mobile** full page (`56:1306`). | Compose the popup's `Product` card + `Reviews` card on a page (no scrim, "Back" link as in mobile `Back`). |
| G8 | **Mobile product cards have no favorite heart** (`Shop product` `61:8` / `61:9` have no `Save`); the mobile perfume page has a heart in its header (`56:1306`). The map puts the favorite heart in scope. | Desktop `Save` `61:49` (34 x 34) on the compact card. |
| G9 | **Mobile filter drawer has no title, close button, "Apply", "Clear all" or result count**; the same 558 px `Shop filters` is dropped into the sheet (`153:8277`). Notes / Brands rows are clipped. | `Review drawer` `151:7201` pattern (handle + title + close) and the product-spec "Clear all" requirement. |
| G10 | Mobile toolbar `153:7991`: Filters button has **no active-count badge**; active chips have no "Clear all"; no overflow behavior when chips exceed the row. | `Active filter` `150:350`. |
| G11 | Brand chip **selected state** (NOT FOUND, single-variant component `61:5`), brand-without-image fallback, and note-without-image variant. | Note pill `61:86` selected treatment (inverse fill). |
| G12 | Desktop frames use a **fixed 416 px card, two columns inside a 980 px column**: 116 px stays unused; no tablet frame; breakpoints between 390 and 1440 are not drawn. | Responsive composition from the 416 / 167 card pair. |
| G13 | **Whether filter groups are single- or multi-select is not drawn** (one value selected per group). The spec makes groups multi-select with OR inside a group. | Spec governs. |
| G14 | Price range has **no unit, no numeric inputs, no keyboard/step semantics, no "size basis" tie-in**, and the track/ends are static 100,000 to 400,000. | `Price range` `150:355`; add "Toman" via the localized money format. |

### 9.2 Product dialog and add-to-cart

| Id | Gap | Closest pattern / note |
|---|---|---|
| G15 | **Unavailable perfume in the dialog / page is not drawn** (disabled or absent "Add to cart", "Unavailable" label, sizes, heart). Only the text stub `3:50` and the card-level unavailable treatment (`61:7`, red label) exist. | Card unavailable styling + disabled button. |
| G16 | **Add-to-cart states are not drawn**: pressed, adding, added, maximum quantity (5), disabled, error. The control is a single 306 x 46 black pill (`103:4384`); there is **no quantity control** in the popup or page and no "In cart" indicator. | Toast Error `167:488` for the max-quantity message (copy not drawn, G17). |
| G17 | **Feedback copy is not drawn**: the toast set has no "maximum quantity" or "unavailable" message. | Toast `Error` type. |
| G18 | **Header cart counter is not drawn** (desktop `Header` `33:62`, mobile `Mobile nav` `102:393`); no hidden/zero, 1-digit, 2-digit, overflow, or bell-ring state; no fly-to-cart animation / motion spec. | Cart icon button `33:32` per shell inventory (badge slot "added"). |
| G19 | **Product dialog loading / error / not-found / slow-image states** not drawn; no skeleton. | Dialog shell in `44:106`; Empty state for not found. |
| G20 | **Gallery**: one photo only (380 x 520 desktop; full-width mobile); the products spec allows up to 10 images and the V1.0 stub `3:46` says "images". No thumbnails, arrows, dots or zoom. | n/a (needs a decision). |
| G21 | **Mobile dialog**: none. Mobile is a dedicated page in Figma; whether a grid-card tap on mobile opens a dialog or navigates is not drawn. Dialog close, focus return and Escape are not specified visually. | Page frame `56:1306`. |
| G22 | **Selected-size price**: chips show a bare price; no heading price, no `From` replacement, no disabled/unavailable size chip (a disabled size is a spec case), no hover or focus. Mobile rows differ from desktop chips (two layouts, no shared component). | Size chip `55:1387` pattern. |
| G23 | **Favorite heart states**: only an outline heart (cards `61:49`, popup `103:4386`, mobile header). **Filled/saved state NOT FOUND**; guest -> sign-in-with-intent frame NOT FOUND (the `Sign in` frames `44:846` ... sit on the landing page and have no intent line; the stub `3:54` is text only). Toast "Saved to favorites" is drawn (`167:477`). | Sign-in dialog `44:106`. |

### 9.3 Reviews

| Id | Gap | Closest pattern / note |
|---|---|---|
| G24 | **`Viewer=Waiting` (`76:212`) is not used in any composed frame** (popup or mobile page); the pending-review state is therefore drawn only as a component variant with text, no composed desktop / mobile / dark frame. | Compose from `76:212`. |
| G25 | **Review form validation / submit states**: missing ranking, empty text, over 1,000 characters (counter), submitting, success (toast "Review sent" `167:481` exists), server error, already pending/verified, rate limit. The form is drawn with a pre-selected 4-star ranking, contradicting "explicit ranking". | Ranking `Value=0` `74:2`; Toast Success / Error. |
| G26 | **Resume after sign-in** (review composition opens after sign-in, never auto-submits) has no frame; the guest "Sign in to write a review" bar exists (`76:122`). | `Review dialog` `151:7195` opened. |
| G27 | **Many-reviews behavior**: only three reviews are drawn; no scroll, "show more", pagination, or long-text wrapping; no review date or author name. | Reviews card `76:428`. |
| G28 | Interaction states of the review form (star hover / focus, field focus, error) are not drawn; the dialog and drawer exist for Light and Dark. | `Ranking` `Value=` variants. |

### 9.4 Cart dropdown

| Id | Gap | Closest pattern / note |
|---|---|---|
| G29 | Filled dropdown **is** drawn (`40:25`, `29:2`, `29:91`); **not drawn**: quantity at the maximum (plus disabled at 5), loading, error, expired cart, many lines (the `Lines` frame is a fixed 296 px: scroll or cap behavior unknown), mobile (the dropdown is desktop only; the mobile Cart tab leads to a cart page that is out of scope for the map). | Cart popover shell per shell inventory (`CartPopover.vue`). |
| G30 | The dropdown draws **discount code, delivery, total, Checkout** in addition to lines. The map scopes the dropdown to "lines shown there"; which of those belong to the dropdown (versus the cart page) is a product question. | Needs an owner / spec decision. |
| G31 | The dropdown prices each line at the **unit price** and includes the **unavailable** line in the subtotal (`40:36`, `40:76`); this is a drawn sample, not a rule. | Cart spec governs. |

### 9.5 Cross-cutting

| Id | Gap |
|---|---|
| G32 | No hover, focus, pressed or disabled states for any shop control (same limitation as shell G20); focus ring `--shop-ring` remains the inferred token. |
| G33 | No prototype reactions (0 on 17 frames): navigation between card -> dialog -> page, filter open/close, sort open/close are not wired in Figma. |
| G34 | Dark coverage is complete for every light frame listed above (each has a `* / Dark` twin; mode ids `8:1` confirmed for `153:8377`, `153:8597`, `153:8698`, `56:1343`, `151:7256`), except the component-level `Reviews` `Viewer=Waiting` variant which has no composed frame (G24). |
