# Storefront shell

## Scope

Phase: **v1**. This feature is included in the first release.

The shell is everything around a storefront page's content: the `default` layout, the desktop header, the mobile top bar and bottom tab bar, the Shop mega menu, the cart popover shell, the footer, the public site-info feed that drives link visibility, the host of the global sign-in dialog, the toast placement, and the language and theme switches (hosted in the footer). Page content (landing sections, shop, perfume, cart, profile) belongs to the feature specs.

Related specs:

- `.specs/authentication/spec.md` owns the OTP contract, session payload, sign-in dialog states, sign-in intent and the `/sign-in` page. This spec only hosts the dialog and places its triggers.
- `.specs/admin-shell/spec.md` owns the `admin` layout and `/admin` chrome. The `default` layout is storefront-only.
- `.specs/catalog-browsing/spec.md` owns `/shop` query parameter names, the perfume route and the Popular ranking. The shell links through typed route helpers and never hard-codes those.
- `.specs/shop-content/spec.md` owns the data behind site-info (contact, links, FAQ existence).
- `.specs/design-system/*` owns tokens, fonts and the Figma inventory. `.specs/localization/spec.md` owns locale routing and switch behavior.
- ADR-0023 (rendering) and ADR-0024 (surface and theme) carry the cross-cutting rules cited below. They are written by the ADR task of the effort that produced this spec; until they exist, the rules in this file are authoritative.

Figma file `CC2UAvtrSVZeDoH9pWni5m`: Header `33:62`, Mobile nav `102:393`, Cart dropdown `40:25` / `171:9015`, Landing footer `9:233`, Catalog menu `21:2` / `21:76` / `21:150` (+ dark `25:*`), Toast `167:518`, Empty state `170:513`. Figma governs visual direction only. Where Figma and a requirement here disagree, this spec wins; the conflicts are listed in "Recorded deviations from Figma".

## Purpose

Give every storefront page one consistent, accessible, bilingual frame that works for guests and signed-in users without per-user HTML on cached pages, without layout shift, and without inventing content the owner has not configured.

## Requirements

### Requirement: Single storefront layout

The storefront MUST use one Nuxt layout, `default`, composed of: a skip-to-content link, a `<header>` landmark, `<main id>`, a `<footer>` landmark, the desktop `SiteHeader` or the `MobileTopBar` + `MobileTabBar`, the one global `SignInDialog`, and the one `Toaster`. `/sign-in` and `/en/sign-in` use `default` with the sign-in card rendered inline in `<main>`; there is no minimal layout. `error.vue` renders the storefront shell chrome on both surfaces (it always uses `data-surface="storefront"`). The `admin` layout is specified in `.specs/admin-shell/spec.md` and MUST NOT reuse `default`.

#### Scenario: Any storefront page

- **WHEN** a visitor opens any storefront page, including cart, checkout and `/sign-in`
- **THEN** the page is wrapped by the `default` layout with exactly one header (desktop) or one top bar plus one tab bar (mobile), one footer, one sign-in dialog host and one Toaster

#### Scenario: Not-found on the admin path

- **WHEN** the admin guard answers 404 for a visitor who is not an admin
- **THEN** `error.vue` renders the same storefront-chromed 404 as any unmatched storefront route, with no sign that an admin surface exists

### Requirement: Breakpoint and gated rendering

The shell has one breakpoint, `lg` (1024 px). At `lg` and above the desktop `SiteHeader` is shown; below `lg` the `MobileTopBar` and `MobileTabBar` are shown. There is no tablet layout. The header and the bars appear on every storefront page, checkout included.

Because SEO pages are shared-cached and their HTML is identical for every visitor, the server cannot know the viewport. The server HTML therefore contains **both** chrome sets, and CSS (`max-lg:hidden` on the desktop header, `lg:hidden` on the mobile bars) shows exactly the right one from the first paint; the hidden set is `display: none`, so it is outside the accessibility tree and focus order. The first client render is identical to the server HTML (the hide classes are static), and once the app has hydrated the layout removes the set that does not match the viewport, so from then on the DOM holds one set of landmarks, navs and focus targets. This supersedes the earlier rule that the inactive set must never be rendered: that rule could not be met on a shared-cached page without either showing the wrong chrome to phones until hydration or shifting the page when the client swapped it.

#### Scenario: Crossing the breakpoint

- **WHEN** the viewport width crosses 1024 px after hydration
- **THEN** the shell swaps between the desktop header and the mobile bars, and the DOM never contains both sets

#### Scenario: First paint on cached HTML

- **WHEN** a cached SEO page is delivered to a phone-sized or a desktop-sized viewport
- **THEN** only that viewport's chrome is visible before hydration, nothing is repositioned when the other set is removed, and the shell contributes no layout shift

#### Scenario: Hydration agrees with the server

- **WHEN** a storefront page hydrates
- **THEN** generated ids (for example Reka trigger ids) match between the server HTML and the client, and no hydration mismatch is reported
- **AND** a composable registers `onServerPrefetch` unconditionally (never behind `import.meta.server`), because Vue's `useId()` adds an id-path segment for every component that has a server-prefetch hook, so a server-only registration makes the component and its descendants generate different ids on the server

### Requirement: Rendering mode and cache invariants for shell data

SEO pages (landing, about, contact, policy pages, shop/catalog, perfume) are shared-cached `swr` SSR whose HTML never contains session data. Private pages (cart, checkout, `/profile/**` (Account, Addresses, Wallet, Favorites and, later, Orders), `/sign-in`) are uncached SSR with the session in the payload, `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`. Every route rule exists for both the unprefixed and the `/en/` path. The shell MUST obey these invariants:

- Cached HTML MUST be identical for every visitor: no session, no user name, no cookie-dependent value, no `Set-Cookie`.
- The shell's own public reads (`GET /api/v1/public/site-info`, `GET /api/v1/catalog/menu`) are on the public cache allowlist with `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, carry no cookie and no `Vary: cookie`.
- Every other `/api/v1` response, including `GET /api/v1/auth/session`, is `private, no-store` unless explicitly allowlisted.

#### Scenario: Cached page is requested by two different visitors

- **WHEN** a signed-in visitor and a guest request the same cached SEO page
- **THEN** the HTML bytes are the same and neither contains a name, avatar initial or Login text in the auth slot (only the neutral skeleton)

### Requirement: Header (desktop)

At `lg` and above `SiteHeader` MUST be sticky, with solid `shop-bg` and a 1 px `line` bottom border. There is no scroll-hide, shrink or scrolled variant. Content width is 1312 px inside 64 px (`--spacing-shop-page`) gutters; height is 87 px as drawn. The logo (`ShopLogo`) is at the inline-start edge, the pill navigation (Home, Shop, Blog, About, FAQ) is centered, and the inline-end cluster contains, in this order and mirrored in RTL: cart icon button, then the Login pill or the avatar. The language and theme switches are not in the header; they live in the footer (see "Language and theme switches").

The FAQ item MUST be hidden when site-info reports `hasFaqs: false` or the feed has failed; the Blog item MUST be hidden in the active locale when site-info reports `hasBlogArticles[locale]: false` or the feed has failed (`.specs/blog/spec.md`); About is always visible. The FAQ item links to `/#faq` (`/en/#faq`), scrolling to the landing FAQ section from any other page, and the anchor target uses a scroll margin equal to the header height. There is no `/faq` route. Following the FAQ link moves focus to the FAQ heading (`.specs/landing/spec.md`).

The mega menu and cart popover anchor inside the header (not portaled), so they inherit `data-surface` and color-mode.

#### Scenario: Guest on a cached SEO page, desktop

- **WHEN** the page loads and the session read has not settled
- **THEN** the auth slot shows one neutral skeleton sized to the larger of the localized Login button and the avatar, at the inline-end, with no text and no avatar guess
- **AND** after the session read settles as guest the Login pill replaces the skeleton without shifting the layout

#### Scenario: Header on a private page

- **WHEN** a signed-in user opens `/profile`
- **THEN** the first HTML already shows the avatar and no skeleton

#### Scenario: Header in RTL

- **WHEN** the active locale is `fa`
- **THEN** the logo sits at the right edge, the nav order and chevrons mirror, and the inline-end cluster reads language, theme, cart, account from inline-start to inline-end (so the account control is at the left edge)

### Requirement: Active navigation rules

The pill navigation MUST mark the active item with `aria-current="page"` using these rules, identical under `/en/`:

| Item | Active when |
|---|---|
| Home | the path is `/` exactly (any hash or query) |
| Shop | `/shop` or `/shop/**`, and perfume detail pages |
| Blog | `/blog` or `/blog/**` |
| About | `/about` |
| FAQ | never route-active (it is an anchor) |

`/contact` activates no navigation item (Contact is a footer link, not a header item).

Cart, checkout, profile, `/sign-in` and error pages activate nothing. The mobile tab bar uses the same rules for Home and Shop, plus Cart active on `/cart` and checkout, Profile active on `/profile/**`; the Login tab is never active.

#### Scenario: Perfume page

- **WHEN** a visitor opens a perfume detail page
- **THEN** Shop is active in the header and the tab bar

#### Scenario: Hash navigation on home

- **WHEN** a visitor clicks the FAQ item on `/`
- **THEN** the page scrolls to the FAQ section, Home stays active and FAQ is not marked current

### Requirement: Auth slot and signed-in mode

The header auth slot is rendered through the shared `<AuthState>` component with a `#placeholder`. On cached pages the placeholder shows until the single client session read settles; failure or `loggedIn: false` settles silently to the guest state and never blocks the page. A successful sign-in updates the shared session state in place (no reload); client navigation does not re-show the placeholder.

Guest: the Login pill opens the global dialog with no intent (`useSignInDialog().open()`), staying on the current page.

Signed in: a 40 px avatar (the initial of `givenName`, or a user icon when `givenName` is null) opens a Reka `DropdownMenu` with, in order: Profile, Addresses, Orders, Wallet, Favorites, **Admin panel** (only when `isAdmin`; a full page load to `/admin` or `/en/admin`), a separator, Sign out. The menu has no header label (the session payload carries no phone). Each item has a leading icon (Profile, Addresses, Orders, Wallet, Favorites, Admin panel, Sign out) and a comfortable row height; item corners are concentric with the panel (panel radius minus the panel padding). Items are links except Sign out, which is styled destructive in its normal and hover/focus states.

Choosing Sign out first opens a confirmation dialog (Cancel and a destructive Sign out); nothing is sent until the visitor confirms, and Cancel leaves the session untouched. On confirmation, sign-out calls `POST /api/v1/auth/logout`, clears the session cache and any pending sign-in intent, shows a toast, leaves the cart untouched, and keeps the visitor on the page unless it is a private user route or admin, in which case it navigates to `/`. A failed sign-out shows an error toast and leaves the state unchanged (no retry).

#### Scenario: Admin opens the avatar menu

- **WHEN** a signed-in user with `isAdmin: true` opens the avatar menu
- **THEN** it lists Profile, Addresses, Orders, Wallet, Favorites, Admin panel, then a separator and Sign out

#### Scenario: Normal user opens the avatar menu

- **WHEN** a signed-in user with `isAdmin: false` opens the menu
- **THEN** Admin panel is absent

#### Scenario: User without a given name

- **WHEN** the session payload has `givenName: null`
- **THEN** the avatar shows the user icon instead of an initial

#### Scenario: Sign out on a cached page

- **WHEN** the user chooses Sign out on the landing page and confirms
- **THEN** the header flips to the guest state in place without a reload, a toast confirms, and the cart contents are unchanged

#### Scenario: Sign-out is cancelled

- **WHEN** the user chooses Sign out and then Cancel (or presses Esc)
- **THEN** no request is sent and the visitor stays signed in

#### Scenario: Sign out on a private page

- **WHEN** the user signs out while on `/profile`
- **THEN** the app navigates to `/` after the toast is queued

### Requirement: Mobile top bar and tab bar

Below `lg`, `MobileTopBar` MUST show the logo at the inline-start edge and, when `site-info.hasBlogArticles[locale]` is `true`, a quiet **Blog** link (`/blog` or `/en/blog`, active on `/blog/**`) at the inline-end edge; it has no cart control and no language or theme switches (those are in the footer). `MobileTabBar` MUST remain a floating 358 × 67 px pill as drawn, respecting the bottom safe-area inset, with four tabs in order: Home (`/`), Shop (`/shop`), Cart (`/cart`), and Login (button, opens the dialog with no intent) for guests or Profile (`/profile`) for signed-in users. While the session is unknown (cached pages) the fourth tab shows a fixed icon and a reserved-width label skeleton. The footer, which ends every page, gets bottom padding that clears the bar (95 px as drawn plus the safe-area inset), and more on the cart and checkout pages, where a sticky Checkout bar floats above the tab bar, so the footer's last row (language and theme switches) can always be scrolled clear of both. While a text field has focus (the on-screen keyboard is up) the tab bar, and the checkout page's sticky bar, are hidden so the field has room; they return when the field loses focus. On mobile there is no mega menu and no cart popover; the Shop tab goes straight to `/shop`. The Cart tab goes to the `/cart` page once it exists; until then (shop-page effort) it opens a bottom cart drawer with the same content as the desktop dropdown, see `.specs/shop-page/spec.md`.

Tab bar items are links except Login, which is a `<button>`. The tab bar is a `nav` with its own `aria-label`.

#### Scenario: Guest taps Login on phone

- **WHEN** a guest taps the Login tab
- **THEN** the global sign-in dialog opens centered, and focus returns to the tab when it closes without signing in

#### Scenario: Signed-in user on the profile page

- **WHEN** a signed-in user is on `/profile/orders`
- **THEN** the fourth tab reads Profile and is active

#### Scenario: Typing on a phone

- **WHEN** a text field on any storefront page gets focus below `lg`
- **THEN** the tab bar is hidden, and it returns when the field loses focus

#### Scenario: Reserved route not built yet

- **WHEN** a tab targets a route whose page does not exist yet
- **THEN** the tab still links to the reserved path (`/shop`, `/cart`, `/profile`) and the app answers with the normal 404; no stub page is created by this feature

### Requirement: Shop mega menu

On desktop the "Shop" nav item MUST be the trigger of a Reka `NavigationMenu` (Reka is added to the project; HoverCard is not used). The menu is desktop-only.

**Opening.** Mouse hover opens (Reka defaults, 200 ms open and 300 ms skip delay) and pointer leave closes. Click, Enter and Space toggle. Touch and pen open on tap. ArrowDown on the open trigger moves focus into the panel. "Shop" is a trigger only, not a link; the "View the shop" link at the bottom of the rail goes to `/shop`.

**Rail.** The rail (Brands, Notes, Popular) is plain buttons with `aria-controls`, not Reka `Tabs`. Brands is active every time the menu opens. Hover or click activates an item; Up/Down move and activate; Tab or the inline-end arrow (ArrowRight in `en`, ArrowLeft in `fa`) enters the panel. Arrow handling uses our own logical-direction logic because Reka's handler ignores `dir`. In RTL the rail sits at the inline-start edge and chevrons flip.

**Closing.** Closes on Esc (focus returns to the Shop trigger), outside click, mouse pointer leave, Tab out, any link click, and any route change (a router watcher resets the open value, because Reka does not close on programmatic navigation). Under `prefers-reduced-motion` open and close are instant.

**Cards and links.** Brand card → `/shop` filtered by brand; note card → `/shop` filtered by note; Popular card → the perfume page. The endpoint returns `id` (brands, notes) and `slug` (perfumes), never hrefs; the client builds links with typed route helpers whose parameter names and perfume route are defined by `.specs/catalog-browsing/spec.md`. There are no extra "all brands" or "all popular" links.

**Content.** Only brands and notes referenced by at least one published perfume appear (published but unavailable counts). Ordering: published-perfume count descending, then localized name ascending, then `id`. Caps: 8 brands, 10 notes, 6 Popular. The Notes selection is one shared server function also used by the landing Notes section (`.specs/landing/spec.md`). A brand without a Persian alias shows its English name in `fa`. Popular is the canonical Popular ranking; a published but unavailable perfume may appear with a localized "Unavailable" label. Price lines MUST read "From [lowest enabled-size price] Toman" / "از … تومان", overriding Figma's bare price.

**States.** Each panel has its own loading state (skeleton cards in a fixed-size area matching the panel's card shape: brand tiles, round note images, product cards), its own concise localized empty message, and an error message with Retry inside the panel; a failure never affects the rest of the header. Entries without an image render name-only (text card for brands, plain name for notes; no placeholder art).

**Data.** Vue Query key `['catalog-menu']`, `$fetch` only inside the query function, `staleTime` 5 minutes. Prefetch on pointer-enter or focus of the Shop trigger, otherwise on first open; never with the page load. Images use `<NuxtImg>` with fixed width and height, `loading="lazy"`, loaded only when their panel first opens.

#### Scenario: Hover opens the menu

- **WHEN** a mouse user hovers "Shop" for the open delay
- **THEN** the menu opens with Brands active and the catalog-menu request starts if it has not been made

#### Scenario: Keyboard in RTL

- **WHEN** the locale is `fa`, the menu is open on the rail and the user presses ArrowLeft
- **THEN** focus enters the active panel; ArrowRight does nothing

#### Scenario: Escape

- **WHEN** the menu is open and the user presses Esc
- **THEN** it closes and focus returns to the Shop trigger

#### Scenario: Route change while open

- **WHEN** the user activates a brand card
- **THEN** the app navigates to the filtered `/shop` and the menu is closed

#### Scenario: Popular has no data

- **WHEN** the Popular ranking is empty (including before catalog-browsing ships the ranking service)
- **THEN** the Popular panel shows its empty message and the other panels are unaffected

#### Scenario: Request fails

- **WHEN** `GET /api/v1/catalog/menu` fails
- **THEN** the open panel shows an error with Retry; Retry re-runs the query; the header remains usable

#### Scenario: Reduced motion

- **WHEN** the visitor prefers reduced motion
- **THEN** the menu opens and closes without animation

### Requirement: Catalog menu read endpoint

`GET /api/v1/catalog/menu` MUST be public, read-only, without user data and without audit, returning both locales in one response:

```ts
type MenuImage = { url: string; alt: { fa: string; en: string }; width: number; height: number };
type CatalogMenu = {
  brands: { id: string; name: { fa: string; en: string }; image?: MenuImage }[];   // <= 8
  notes: { id: string; name: { fa: string; en: string }; image?: MenuImage }[];    // <= 10
  popular: {                                                                        // <= 6
    slug: string; name: { fa: string; en: string }; image: MenuImage;
    fromPriceToman: number; unavailable: boolean;
  }[];
};
```

The server resolves `image.url` from `mediaBaseUrl` plus the object key. Drafts and archived perfumes never appear. Popular comes from the narrow interface `PopularRanking.top(limit): Promise<perfumeId[]>` (published perfume ids in canonical ranking order; eligibility such as zero-score handling belongs to catalog-browsing). The menu service hydrates the ids and re-checks `published`; until the ranking service exists the stub returns `[]`. Layering follows ADR-0005 (route → `catalog-menu.service` → repositories). Cache header: `public, s-maxage=60, stale-while-revalidate=300`.

#### Scenario: Empty catalog

- **WHEN** no published perfume exists
- **THEN** the response is `{ brands: [], notes: [], popular: [] }` with 200

#### Scenario: Brand without image

- **WHEN** a brand has no image
- **THEN** its entry omits `image` (never `null`)

### Requirement: Cart popover shell

`CartPopover` MUST own the trigger (a 44 px icon button), the 420 px Figma panel (`popover` fill, 1 px `line`, `rounded-shop-panel`, `shadow-shop-lg`), the loading placeholder and the empty state; it is desktop-only. Interface for the later cart effort (this effort builds no cart store or logic):

| Surface | Contract |
|---|---|
| prop `count` | number, default 0; no badge at 0; any cap such as "99+" is the cart effort's |
| prop `status` | `'loading' \| 'ready'`; `loading` shows a skeleton placeholder |
| default slot | the filled-cart content |
| no slot content, or `count` 0, with `status='ready'` | the empty state ("The cart is empty", draft copy) |
| `useCartPopover()` | exposes `open`, `close`, `toggle` and an `isOpen` ref |

When open, the Figma scrim (`--shop-scrim`: black at 18 %, blur `--shop-scrim-blur` = 6 px (reduced from Figma's 24 by owner request), identical in both modes) covers the whole page, header included, except the control that opened it, which stays above the scrim. The avatar menu uses the same scrim, so while either is open the other header controls (for example the cart button when the avatar menu is open) are blurred too. The popover closes on Esc, outside click and any navigation; focus returns to the trigger. The trigger has an accessible name and exposes `aria-expanded`. Clicking the trigger when the cart page is open still opens the popover.

#### Scenario: Empty cart

- **WHEN** a visitor opens the popover with `count` 0
- **THEN** the empty state shows with the Empty-state Cart art and copy; there is no badge on the trigger

#### Scenario: Another header overlay opens

- **WHEN** the popover is open and the user opens the mega menu or the avatar menu
- **THEN** the popover closes (see "One overlay at a time")

#### Scenario: Loading

- **WHEN** the cart effort sets `status='loading'`
- **THEN** a skeleton occupies the panel and no empty-state flash occurs

### Requirement: One overlay at a time; toasts

At most one header overlay (mega menu, cart popover, avatar menu, language popover) MUST be open at a time; opening one closes the others. There is one `Toaster`, mounted in `app.vue`, with `theme` from the resolved color-mode. On desktop toasts stack at the top inline-start edge below the sticky header (as in Figma, mirrored in RTL); on mobile they are top-centered below the top bar so they never meet the tab bar. Status accents (`success`, `warning`, `info`, `destructive`) use the 5 px side bar at the inline-start edge (flipping in RTL). Toast copy, duration and actions are decided by the feature that raises the toast; this spec fixes only placement and look.

#### Scenario: Toast in RTL

- **WHEN** a toast shows in `fa` on desktop
- **THEN** it appears at the top inline-start (right) edge with its side bar on its inline-start side

### Requirement: Footer

The footer is a full-width `surface` band with a 1 px `line` top border: an About blurb ("About the house" link to `/about`), three link columns and a base row. The base row also hosts the storefront's language switch and theme switch (`variant="footer"`), always visible and independent of site-info. Links:

| Column | Items | Target |
|---|---|---|
| Shop | Women, Men, Popular, Brands | `/shop` with the parameters defined by catalog-browsing (gender, Popular sort, brand-list view) |
| Visit | Blog | `/blog` (`/en/blog`), hidden while `hasBlogArticles[locale]` is false |
|  | Notes | `/shop` notes view (catalog-browsing) |
|  | FAQ | `/#faq`, hidden when no FAQ exists |
|  | Contact | plain link to the Contact page (`/contact`, `/en/contact`), always visible; the footer no longer mounts `FooterContactDialog` |
| Account | guest | Sign in (opens the global dialog, no intent) |
|  | signed in | Profile, Orders, Wallet, Sign out (a button that opens the same confirmation dialog as the avatar menu; it is the only Sign out on phones, whose top bar has no avatar menu) |
| Base row | tagline | fixed translated copy |
|  | Language switch, Theme switch | shared `LanguageSwitch` and `AppearanceSwitch`, `variant="footer"`, at the inline-end of the base row beside Social profiles; language first, then theme |
|  | Social profiles | button opening `FooterSocialPopover`; hidden when no social link exists |

Visit items are ordered Notes, FAQ (only while FAQs exist) and Contact. Empty columns and parts collapse without a placeholder; because Contact is always visible, the Visit column never disappears, and the base row collapses to the tagline and the two switches (the switches never hide). About is always visible. `FooterContactDialog` is no longer opened from the footer; the order dialog still opens it (`.specs/profile/spec.md`) and it lists, only when configured: support phone (`tel:`), support email (`mailto:`), business hours, address (active-locale values only) and messaging links, and it always ends with a "Send a message" link to the Contact page. `FooterSocialPopover` is unchanged and lists social links as text links. Every external link shows its admin-entered `platform` label (no brand icons in v1), opens in a new tab and uses `rel="noopener noreferrer"`.

Mobile (not drawn in Figma): the footer renders at the end of the page content, stacked, with the link columns in a two-column grid, the two switches in the base row (wrapping under the tagline if needed), and bottom padding that clears the tab bar and the safe-area inset.

The footer's optional parts MUST NOT cause layout shift: on SEO pages they come with the SSR HTML; on non-SEO pages they render inside `<Suspense>` with skeleton fallbacks that reserve their space.

#### Scenario: Nothing configured

- **WHEN** site-info has no contact, no links and `hasFaqs: false`
- **THEN** the footer shows the About blurb, the Shop column, the Account column, the tagline and the language and theme switches; Visit has Notes and the Contact link; no FAQ or Social profiles control and no placeholder text exists

#### Scenario: Guest sees Account

- **WHEN** a guest views the footer
- **THEN** the Account column contains only Sign in, which opens the dialog

#### Scenario: Signed-in sees Account

- **WHEN** a signed-in user views the footer
- **THEN** Account lists Profile, Orders, Wallet and Sign out and no Sign in item

#### Scenario: Signed-in phone user signs out from the footer

- **GIVEN** a signed-in user on a phone-width screen (no avatar menu)
- **WHEN** they choose Sign out in the footer and confirm
- **THEN** the same confirmation and sign-out behavior as the avatar menu applies

#### Scenario: Social link opens safely

- **WHEN** a visitor activates a social link
- **THEN** it opens in a new tab with `rel="noopener noreferrer"`

#### Scenario: Site-info fetch fails

- **WHEN** the site-info request fails
- **THEN** the footer renders without FAQ and Social profiles (the Contact link stays, because it does not depend on site-info), the header omits FAQ, and the page is not blocked

#### Scenario: Contact link in the footer

- **WHEN** a visitor activates the footer Contact item on any page, in either language, with or without any contact detail configured
- **THEN** the browser opens `/contact` (or `/en/contact`) and no dialog opens

### Requirement: Public site-info read

`GET /api/v1/public/site-info` MUST be public, read-only and unaudited. It returns only configured values, both locales in one response; absent fields are omitted (never `null` or `""`):

```ts
type SiteInfo = {
  contact?: {                      // omitted when empty
    phone?: string;                // supportPhone
    email?: string;                // supportEmail
    hours?: { fa?: string; en?: string };
    address?: { fa?: string; en?: string };
    mapsUrl?: string;              // maps link; omitted while neither address exists
  };
  links?: {                        // each group omitted when empty; ordered by position
    messaging?: { platform: string; url: string }[];
    social?: { platform: string; url: string }[];
  };
  hasFaqs: boolean;
  hasBlogArticles: { fa: boolean; en: boolean };
};
```

Sources: `shop_contact` (`supportPhone`, `supportEmail`, `businessHours{Fa,En}`, `physicalAddress{Fa,En}`, `mapsUrl`), `shop_contact_links` (`group`, `platform`, `url`, `position`), `faqs` (existence only) and `blog_articles` (per-locale published existence only). A locale-specific field missing in one locale is omitted for that locale only; the client MUST NOT substitute the other locale's text. The maps URL is locale-neutral and is a public value only while at least one address exists; the pages show its link only beside the active language's address, so a Persian page with no Persian address never shows it. URLs are `http(s)` only (enforced by the database check and re-validated when serialized). Cache header `public, s-maxage=60, stale-while-revalidate=300`, so an admin edit appears within about a minute; no `Set-Cookie`. Layering per ADR-0005 (route → `site-info.service` → `shop-contact`, `shop-contact-links`, `faqs` repositories). Reading is public and creates no audit record.

Client contract: composable `useSiteInfo()` over Vue Query key `['site-info']` with `$fetch` only inside the query function. On SEO pages it is fetched during SSR and reused on the client without a second request while fresh; on non-SEO pages the dependent shell parts render inside `<Suspense>` with skeletons. Visibility derivation: the footer Contact item is always visible and independent of site-info; the order dialog's contact dialog lists whatever contact data exists (any contact field or any messaging link) and always its message link; Social profiles control = any social link; header and footer FAQ = `hasFaqs`. The Contact page reads the same feed with the same query key (`.specs/contact-page/spec.md`).

#### Scenario: Only a phone is configured

- **WHEN** only `supportPhone` is set
- **THEN** the response is `{ "contact": { "phone": "..." }, "hasFaqs": false }` and `links` is absent

#### Scenario: Hours exist only in English

- **WHEN** `businessHoursEn` is set and `businessHoursFa` is not
- **THEN** `contact.hours` is `{ "en": "..." }` and the Persian dialog omits the hours row

#### Scenario: Maps link follows the address

- **WHEN** `mapsUrl` and only `physicalAddressEn` are set
- **THEN** the response holds `contact.address` as `{ "en": "..." }` and `contact.mapsUrl`, and the Persian Contact page renders neither

#### Scenario: Maps link without any address

- **WHEN** `mapsUrl` is stored but both addresses are empty
- **THEN** the response omits `mapsUrl`

#### Scenario: Last FAQ deleted

- **WHEN** an admin deletes the last FAQ
- **THEN** within the cache window `hasFaqs` becomes false and the header and footer FAQ links disappear

### Requirement: Sign-in dialog host and triggers

The shell mounts exactly one `SignInDialog` in the `default` layout and exposes `useSignInDialog().open({ intent? })` as the only entry point. The dialog's states, input handling, countdown persistence, intent contract and `/sign-in` page are specified in `.specs/authentication/spec.md`. The shell's responsibilities: header Login pill, mobile Login tab and footer Sign in all call `open()` without an intent; the dialog is a centered modal on mobile (`min(420px, 100vw − 32px)`, `dvh` max height with internal scroll); Esc and the close button always close it; focus returns to the opener (saved before open, restored in `@close-auto-focus`); it stays open across a language switch and re-renders in the new locale; it is portaled but inherits the storefront surface through the bridged tokens.

#### Scenario: Language switched with dialog open

- **WHEN** the sign-in dialog is on the code step and the visitor switches to English
- **THEN** the app navigates to the `/en/` equivalent, the dialog stays open on the same step and its text is English

### Requirement: Language and theme switches

One `LanguageSwitch` and one `AppearanceSwitch` serve the storefront footer (`variant="footer"`, used on desktop and mobile alike) and the admin top bar (`variant="admin"`); the variant changes only size and spacing. The storefront header and mobile top bar do not contain them. The footer popover/menu opens upward (or flips) so it stays inside the viewport at the bottom of the page. They are built from `components/ui/` primitives (Popover, Switch, Button), styled only with bridged semantic tokens, and they are not copied into `design-system/` or `admin/`. Logic lives in `useLocaleSwitch()` (options, current locale, target paths) and `useAppearance()` (color-mode wrapper).

**Language.** The URL is the only language source: no cookie, no redirect, no browser-language detection. Options are real links (`NuxtLink` to `switchLocalePath(code)`) with `lang` and `hreflang`, so they work without JavaScript. On a public **Blog Article** page whose sibling locale is not published (`siblingPublished === false`, `.specs/blog/spec.md`), the target locale option links to that locale's Blog listing (`/en/blog` or `/blog`) instead of a dead `404` URL; when both locales are published, it links directly to the sibling Article URL. The trigger label is short ("Fa" / "En"); menu items show native names "فارسی" / "English" with decorative flags (`alt=""`, self-hosted `public/flags/fa.png` and `en.png`). The current locale's option has `aria-current="true"` and is not disabled. Path, query and hash are preserved; locale equivalence rules are in `.specs/localization/spec.md`.

**Theme.** The control is a `role="switch"` bound to `useColorMode()`; checked means the resolved mode is dark; a click stores an explicit light or dark choice. The thumb position and sun/moon emphasis are driven by CSS from the `.dark` class set by the pre-paint script, so cached HTML shows no flash and no hydration mismatch; `aria-checked` syncs after mount. The accessible name is a localized key (for example "Dark mode"); icons are `aria-hidden`; `prefers-reduced-motion` disables the slide. First-visit preference is `system`.

#### Scenario: Switches on every storefront page

- **WHEN** any storefront page renders on desktop or mobile
- **THEN** exactly one language switch and one theme switch exist, both inside the footer; neither the header nor the mobile top bar contains one

#### Scenario: Language switch without JavaScript

- **WHEN** JavaScript is unavailable and a visitor follows the "English" option on `/about`
- **THEN** the browser loads `/en/about`

#### Scenario: Dark preference on cached HTML

- **WHEN** a visitor with a stored dark preference loads a cached page
- **THEN** the page paints dark from first paint and the switch shows the dark position without a flash

#### Scenario: Switch is keyboard-operable

- **WHEN** a keyboard user focuses the theme switch and presses Space
- **THEN** the mode toggles and the localized accessible name is announced with the new checked state

### Requirement: Branding placeholders and fixed copy

The shop name and logo are placeholders until the owner supplies them. A single `ShopLogo` component (36 px mark, radius 10, `inverse` fill, plus wordmark) renders the logo, and the name comes from exactly one translation key; replacing the real name and mark MUST require changing only that key and the component. Fixed shell copy (About blurb, tagline, button labels, empty states, dialog strings) lives in the translation files for both locales; the English draft starts from Figma's text and the Persian text is drafted by the implementer and flagged `unapproved` in the i18n catalog until the owner signs it off. No shell string is hard-coded in a component.

#### Scenario: Owner supplies the shop name

- **WHEN** the translation key for the shop name changes
- **THEN** the header, mobile top bar, footer blurb and document title use the new name with no component edits

### Requirement: Accessibility and focus

The shell MUST provide a skip-to-content link as the first focusable element, landmarks `header`, `main` and `footer`, and two navs (header navigation, mobile tab bar) with distinct `aria-label`s, never rendered together. Interactive shell controls use the `--shop-ring` focus treatment (2 px ring, 2 px offset in `bg`; Figma draws none). Hover and pressed states use the nearest existing token without a new hue (neutral hover `soft`, filled `inverse` dims through opacity). All shell strings have `fa` and `en` versions; the shell works in RTL and LTR and in light and dark.

#### Scenario: Skip link

- **WHEN** a keyboard user presses Tab on a fresh page load
- **THEN** the first focus stop is the skip link, and activating it moves focus to `<main>`

### Requirement: Design-system mapping and tokens

Shell visuals use the `--shop-*` token layer defined in `.specs/design-system/token-implementation.md` and the components inventoried in `.specs/design-system/component-inventory.md`: `ShopLogo`, `PillNav`, `IconButton`, `Button` (wrapper), `Avatar` (wrapper), `TabBarItem`, `EmptyState`, `TextField`, `OtpField` and the Dialog shell under `components/design-system/`; `SiteHeader`, `SiteFooter`, `UserMenu`, `CartPopover`, `MobileTopBar`, `MobileTabBar`, `FooterContactDialog`, `FooterSocialPopover`, mega-menu parts and `SignInDialog` under `components/shop/`. The existing scaffold `app/components/panel/*` is removed (see `.specs/admin-shell/spec.md`) and the scaffold shop components are replaced, not extended.

## Data and API contract notes

| Item | Contract |
|---|---|
| Site-info | `GET /api/v1/public/site-info`, shape above; tables `shop_contact` (gains one nullable maps URL column in the Shop content effort), `shop_contact_links`, `faqs` (read-only). No new table. |
| Catalog menu | `GET /api/v1/catalog/menu`, shape above; reads brands, notes, perfumes, perfume images, enabled sizes and prices; calls `PopularRanking.top`. No new table. |
| Session read | `GET /api/v1/auth/session` owned by `.specs/authentication/spec.md`; the shell only consumes `loggedIn`, `givenName`, `isAdmin`. |
| Client state | Vue Query keys `['site-info']`, `['catalog-menu']`, the session key; sign-in dialog open state and sign-in intent in the Pinia store defined by authentication; cart popover open state in `useCartPopover()`. No remote data is mirrored into Pinia. |
| Caching | both shell reads on the public allowlist (`public, s-maxage=60, stale-while-revalidate=300`); all other `/api/v1` private. |
| Authorization | both reads public; no permission or audit. |
| Zod | response schemas for both endpoints in `shared/schemas/` (`site-info.ts`, `catalog-menu.ts`) and used to type the composables. |

## Recorded deviations from Figma

- Header is sticky; no scrolled state is drawn.
- Language switch, theme switch and avatar menu are added (undrawn). The switches are placed in the footer base row at the owner's request (2026-10-18), not in the header or mobile top bar.
- Signed-in header is derived from the guest header plus the 40 px avatar spec, because Figma's signed-in variants are mis-drawn (inventory G1–G3).
- Footer Account column depends on session state (Figma shows Orders and Wallet to guests); Social profiles is a popover instead of a single link; the Contact item links to the Contact page and is always visible (Shop content effort); Visit items other than Contact hide when empty.
- Mega menu price line reads "From [price] Toman/تومان" (Figma shows a bare price).
- The mobile footer (including its switches) and the mobile sign-in presentation are invented from the nearest pattern.
- Mega-menu kicker, divider and active-item colors map to `muted`, `line` and `soft` instead of Figma's hard-coded hex.

## Constitution check

- **I Minimal first:** one layout, one breakpoint, no tablet layout, no cart logic, no brand icons, no new tables.
- **II Guest browsing:** guests see the full shell; Login opens a dialog, nothing is gated in the shell itself.
- **VI Accessible, surface-aware UI:** tokens come from `--shop-*`; overlays follow the storefront surface through the scoped bridge; primitives are composed, not copied; both locales and both modes are required. The scoped bridge is a deliberate, documented narrowing of the "never override shadcn variables" wording (see `token-implementation.md`).
- **VII Security:** no user data in cached HTML; external links use `rel="noopener noreferrer"` and validated `http(s)` URLs; sign-out is `POST` guarded by the CSRF rule in the authentication spec.
- **VIII Performance and SEO:** SEO pages stay server-rendered and shared-cached; shell CLS is 0; menu images load lazily on first panel open.
- **IX Data models before implementation:** the two read endpoints are specified with shapes and sources; no new entity.
- **X / XI Frontend architecture:** composables for reused logic; Vue Query for all remote data with `$fetch` only inside query functions; Suspense per async region with its own failure state.

## Verification

Per ADR-0017 (Playwright + axe for critical flows, component and unit tests elsewhere):

- Unit: active-route rules (with `/en/`), site-info visibility derivation (including the maps URL rule), logical arrow-key handler, `surfaceForPath`, link serialization (omit absent fields).
- Component: header guest/signed-in/admin variants, tab bar variants, cart popover states, footer collapse, switches.
- Playwright + axe: breakpoint swap at 1023/1024 px; RTL and LTR; light and dark; overlay exclusivity; mega-menu hover/keyboard/Esc/route-change; sign-in dialog focus return; toast placement desktop/mobile; no layout shift of the shell (CLS 0) on a cached page with a delayed session read; cached HTML identical for guest and signed-in requests; no-JS language link in the footer; the switches are absent from the header and mobile top bar.
- Contract: both read endpoints' shapes and cache headers; `Set-Cookie` and `Vary: cookie` never present.

## Assumptions

1. The shell adds no scrolled/hide-on-scroll behavior (Figma draws none).
2. Header hover/pressed use `soft` and opacity dimming; `--shop-ring` equals `ink` (inferred, recorded in the token spec).
3. The mobile tab bar height and the 95 px footer bottom padding follow Figma and add the safe-area inset (175 px on the cart and checkout pages, which add a sticky Checkout bar).
4. Footer blurb, tagline and every empty-state string start from Figma's English draft; Persian wording is drafted and unapproved until the owner signs off (map fog "Owner copy approval").
5. The i18n key catalog is created during implementation from the strings named in this spec; its approval is tracked separately.
6. `/shop`, `/about`, `/contact`, `/cart`, `/profile` are reserved routes; pages that do not exist yet answer the normal 404. `/about` and `/contact` are SEO pages (shared-cached `swr: 60`, both locales) specified in `.specs/about-page/spec.md` and `.specs/contact-page/spec.md`; the route-rule table gains a `contact` entry next to `about`.
7. Notes/brands/Popular footer targets and the perfume route are defined by `.specs/catalog-browsing/spec.md` (catalog hand-off task); until then the typed helpers may point to `/shop` unfiltered.
8. Figma's `line` border contrast (1.17:1 light, 1.38:1 dark against `bg`) is kept as drawn and listed as an open design item for the owner in the component inventory.
9. The cart badge shows the total bottle count capped at "99+" (decided in `.specs/shop-page/spec.md`).
10. The "Unavailable" label on a menu Popular card reuses the catalog's existing localized unavailable label.
11. Storefront form fields are at least 16 px below `lg` and on touch screens, so iOS does not zoom the page when one gets focus, and no storefront page scrolls sideways at any width (owner request 2026-11-09).

No product question remains open for this spec.
