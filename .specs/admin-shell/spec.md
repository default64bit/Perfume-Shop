# admin-shell

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the `/admin` and `/en/admin` surface as a *shell* (including title-only placeholder pages for every declared destination): the route and its guard, the admin API guard, the layout (sidebar, top bar, user menu, breadcrumb, error and loading handling), the typed navigation config and its permission gating, the placeholder Dashboard, the replacement of the `app/components/panel/*` scaffold, and the isolation of the admin surface from the storefront. Feature pages inside the admin (products, orders, users, ...) are owned by their own specs and plug into this shell by creating a page at a declared route name. Admin editing UIs for contact, socials, FAQ, About and policies stay in `shop-content`; the Shop content page itself is specified in `.specs/admin-shop-content/spec.md`.

Source decisions: GitHub issues #15 (rendering), #16 (auth API and session payload), #18 (surface, theme, tokens, fonts), #19 (language and theme switches), #22 (admin shell guard, layout, nav contract), all under map issue #10.

## Purpose

Give admins one predictable, accessible, bilingual workspace that is invisible to everyone else. Anyone who is not a currently-enabled account holding a role gets exactly the storefront 404 for any admin address, so the existence of the panel is not revealed. Admin screens use the default shadcn-vue look and never inherit storefront tokens, fonts or components. The shell ships with a Dashboard only; each feature adds its own page and menu entry without touching the shell.

## Terms

- **Admin** (here): an enabled account that currently holds at least one role. The account's `isAdmin` flag in the session read is derived from this.
- **Admin gate**: the Nitro `server/middleware` described below. Authoritative for page access.
- **Page permission**: the single permission key (or none) that lets an admin enter a page, declared with `definePageMeta({ permission })` and mirrored by the nav config entry.
- **Admin address**: any path matching `^/(en/)?admin(/|$)` case-insensitively, with or without a trailing slash.

## Requirements

### Requirement: Admin address is a true 404 for everyone except admins

A Nitro `server/middleware` (the admin gate) MUST run for every admin address, call the memoized `resolveAuthSession(event)` from the authentication spec, and let the request continue only when the result is an enabled account holding at least one role with a live (not revoked, not idle-expired, not absolute-expired) session. For every other requester (guest, normal user, disabled account, idle- or absolute-expired session, revoked session) the gate MUST respond with the same status (404) and the same body the storefront renders for an unmatched route, produced by the storefront `error.vue` with `data-surface="storefront"`. The gate MUST NOT redirect, MUST NOT return 401/403 for pages, and MUST NOT render any admin markup. The gate checks only "is an admin"; it MUST NOT check any page permission. The response MUST carry `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`.

The match MUST cover both locales (`/admin`, `/en/admin`), any letter case (`/ADMIN`, `/En/Admin`), and with or without a trailing slash, and every sub-path. It MUST NOT depend on the Vue router having loaded or on plugin order. `ssr: false` MUST NOT be used for admin routes because it cannot return a real 404.

#### Scenario: Guest opens the admin address

- **GIVEN** a visitor with no session cookie
- **WHEN** they request `/admin` or `/en/admin`
- **THEN** the HTTP status is 404, the body is the storefront not-found page in the URL's locale, and no admin markup, script or data is present

#### Scenario: Normal user opens the admin address

- **GIVEN** a signed-in normal user who holds no role
- **WHEN** they request `/admin/anything`
- **THEN** the response is identical to the guest response

#### Scenario: Disabled admin opens the admin address

- **GIVEN** an account that held a role and is now disabled (its sessions are revoked)
- **WHEN** they request `/admin`
- **THEN** the response is the same 404

#### Scenario: Expired admin session opens the admin address

- **GIVEN** an admin session idle for more than 30 minutes, or older than 12 hours from creation
- **WHEN** the browser requests `/en/admin`
- **THEN** the response is the same 404; the page does not redirect to sign-in

#### Scenario: Demoted admin keeps a stale cookie

- **GIVEN** an admin was demoted to a normal user (their sessions were revoked)
- **WHEN** the old cookie requests `/admin`
- **THEN** the response is the same 404

#### Scenario: Case, trailing slash and locale variants

- **WHEN** a guest requests `/Admin/`, `/ADMIN`, `/en/admin/`, `/EN/ADMIN/products`
- **THEN** each response is the same 404

#### Scenario: Admin opens the admin address

- **GIVEN** a signed-in admin with a live session
- **WHEN** they request `/admin`
- **THEN** the response is 200 with the Dashboard rendered in the first HTML (server-rendered, session seeded, no auth placeholder), `<html data-surface="admin">`, `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`

#### Scenario: The 404 does not reveal the admin

- **WHEN** a guest requests `/admin` and then `/this-page-does-not-exist`
- **THEN** both responses have the same status and the same rendered not-found page (same markup, `data-surface="storefront"`); the locale of the page is that of the URL

### Requirement: A Vue route middleware backs the gate for client navigation only

A single route middleware MUST be attached once on a parent page `app/pages/admin.vue` through `definePageMeta`, so that it applies to `/admin` and `/en/admin` and every child route (it MUST NOT test `to.path.startsWith('/admin')`, which misses the `en` prefix). It reads the SSR-seeded session cache; when the session is not an admin it MUST throw `createError({ statusCode: 404, fatal: true })`. It is a UX safety net for client navigation inside the admin after the session cache flips to guest; it is never the authority, and it MUST be idempotent so the second run after a server error reaches the same 404.

Leaving the admin surface (to the storefront or from it) is always a full page load, never a client navigation, so that no mixed-token frame or leaked storefront state can occur (see surface isolation).

#### Scenario: Session flips to guest while the panel is open

- **GIVEN** an admin has the panel open and the session query now reports `loggedIn: false`
- **WHEN** they click any admin navigation link
- **THEN** the client renders the storefront 404 page (full-page error) and no admin page is shown

#### Scenario: Leaving the surface

- **WHEN** an admin chooses "Back to shop" or the browser navigates to any non-admin path
- **THEN** a full page load happens and the storefront renders with `data-surface="storefront"`

### Requirement: An admin without the page's permission also gets the 404

Every admin page except the Dashboard MUST declare `definePageMeta({ permission })` with a key from the generated `PermissionKey` union. The Vue middleware MUST compare it against the session's `permissions` and, when the key is missing, throw the same 404 as above. During SSR this MUST produce a real HTTP 404 (the middleware runs on the server render), not a post-hydration error. There is no admin-specific "forbidden" page. The Dashboard needs no permission and is visible to every admin.

#### Scenario: Admin without the permission opens the page by URL

- **GIVEN** an admin whose roles do not include `view-orders`
- **WHEN** they request the Orders page address directly
- **THEN** the HTTP status is 404 and the body is the storefront not-found page

#### Scenario: Admin with the permission opens the page

- **GIVEN** an admin holding `view-users`
- **WHEN** they request the Users page
- **THEN** the page renders with status 200

#### Scenario: Unknown admin sub-route for a signed-in admin

- **GIVEN** a signed-in admin
- **WHEN** they request `/admin/does-not-exist`
- **THEN** the response is the storefront 404 (`error.vue` is storefront-only and identical for everyone)

### Requirement: Admin pages are uncached private SSR

`/admin/**` and `/en/admin/**` MUST be server-rendered, uncached (`cache: false`), `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`, with the session in the SSR payload. Each `routeRules` entry MUST exist for both `/admin/**` and `/en/admin/**` (rules are not localized), generated by the shared mirrored route-rule helper defined by the rendering decision, and a test MUST fail when either mirror is missing. Async shell data on these pages uses `<Suspense>` with shadcn `Skeleton`.

#### Scenario: Cache headers on an admin page

- **WHEN** an admin loads `/en/admin`
- **THEN** the response has `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`, no `Set-Cookie` that varies shared caches, and the HTML contains the session-dependent header content

#### Scenario: Mirror rule missing

- **GIVEN** a route rule exists for `/admin/**` but not `/en/admin/**`
- **WHEN** the route-rule test runs
- **THEN** it fails

### Requirement: Admin API answers 401 and 403, never a hidden 404

Every handler under `/api/v1/admin/**` MUST be `private, no-store`, be covered by the global CSRF guard of the authentication contract, and call `requirePermission(event, key)` from `server/utils/` first. The helper runs `resolveAuthSession`, requires an admin, requires the key, and returns an `AdminActor { userId, permissions, has(key) }`. Handlers pass the actor to services, which enforce actor-dependent invariants (super-role, default-admin rules) and MAY call `actor.has(key)` for sensitive reads. The `PermissionKey` union MUST be generated from the seeded permission catalog and live in `shared/`; it is used by the helper, the nav config and page meta.

Responses (body shape per ADR-0015, `data.code`):

| Condition | Status | `data.code` |
|---|---|---|
| No valid session, or session expired or revoked | 401 | `unauthenticated` |
| Valid session that is not an admin | 403 | `forbidden` |
| Admin lacking the endpoint's permission | 403 | `forbidden` |

Page URLs are hidden by the 404 above; API paths are intentionally not hidden. A repository test MUST fail if any handler under `server/api/v1/admin/**` does not call `requirePermission`. Denied admin mutations SHOULD be audited as the audit-log spec already states; the helper does not write audit rows itself.

#### Scenario: Guest calls an admin endpoint

- **WHEN** a request without a valid session calls `GET /api/v1/admin/users`
- **THEN** the response is 401 with `data.code = "unauthenticated"` and no user data

#### Scenario: Normal user calls an admin endpoint

- **WHEN** a signed-in normal user calls any `/api/v1/admin/**` endpoint
- **THEN** the response is 403 with `data.code = "forbidden"`

#### Scenario: Admin without the permission

- **GIVEN** an admin lacking `view-users`
- **WHEN** they call `GET /api/v1/admin/users`
- **THEN** the response is 403 `forbidden` and no data is returned, even though the page address would also 404

#### Scenario: Handler forgets the helper

- **WHEN** a handler file is added under `server/api/v1/admin/**` without calling `requirePermission`
- **THEN** the guard test fails

### Requirement: Session expiry during use shows one non-dismissible dialog

Any admin API call that returns 401 MUST open exactly one non-dismissible alert dialog in the admin layout (however many calls fail): "Your session has ended. Sign in again from the shop to continue." Its single button hard-navigates to the localized storefront home (`/` or `/en/`). The shell MUST NOT auto-redirect (unsaved work stays visible), MUST NOT poll or run timers to detect expiry, and MUST NOT offer a sign-in form inside the admin. A full load of any admin address after expiry is the plain 404. Re-sign-in happens in the storefront sign-in dialog, then avatar menu "Admin panel".

#### Scenario: Session expires while a table is open

- **GIVEN** an admin idle for over 30 minutes with a page open
- **WHEN** a data call returns 401
- **THEN** the "session ended" dialog opens over the page, cannot be dismissed with Esc or outside click, and the page content behind it is unchanged

#### Scenario: Several calls fail together

- **WHEN** three concurrent admin calls return 401
- **THEN** one dialog is shown

#### Scenario: Dialog action

- **WHEN** the admin activates the dialog button
- **THEN** a full page load goes to the localized storefront home

#### Scenario: Reload after expiry

- **WHEN** the admin reloads the admin address after expiry
- **THEN** the response is the storefront 404

### Requirement: Permission loss during use is handled as 403

When an admin API call returns 403 the shared client handler MUST show an error toast for a mutation, or an inline alert in the page region for a read, and MUST invalidate the session query so the side menu re-gates from fresh `permissions`. If the current page's permission is no longer held, the next client navigation hits the route middleware and renders the 404. Demotion or disabling revokes the account's sessions, so it surfaces as expiry above, not as 403.

#### Scenario: Role edited while the admin works

- **GIVEN** an admin loses `manage-brands` through a role change while the Brands page is open
- **WHEN** they save a brand and the server returns 403
- **THEN** an error toast is shown, the session query is invalidated, and the Brands item disappears from the menu once the new `permissions` arrive

#### Scenario: Read denied

- **WHEN** a page's data query returns 403
- **THEN** an inline alert in the page region reports the denial; the shell stays usable

### Requirement: Layout is the default shadcn admin shell

`layouts/admin.vue` MUST provide, on the default shadcn look (`data-surface="admin"`):

- A collapsible `Sidebar` with `collapsible="icon"` on desktop and an offcanvas `Sheet` on mobile, `side="start"` (inline-start: right in `fa`, left in `en`). Its open state persists in the existing `sidebar_state` cookie (safe because admin pages are uncached). Header: the shop name placeholder linking to the Dashboard; footer: empty.
- A top bar with the sidebar trigger, the breadcrumb, the notifications bell (`.specs/admin-notifications/spec.md`, drawn on a faded round background so it reads as a button) and the user menu, which holds the language and theme switches. No search.
- A page region wrapping the page slot in `<NuxtErrorBoundary>`.

The generated `SidebarProvider` MUST be patched, with the reason recorded in a code comment (ADR-0012 allows correctness edits to a base primitive): the keyboard shortcut MUST match `event.code === 'KeyB'` (so it works on a Persian layout) with Ctrl/Cmd, and MUST be ignored when the event target is an editable element (input, textarea, select, contenteditable), so rich-text editors keep Ctrl+B. `components.json` `rtl: true` MUST be set before any new primitive is added, and `dropdown-menu` and `avatar` (and `empty` if used) MUST be added through the shadcn CLI.

The shop name is a placeholder until the owner supplies it: it uses the single shared translation key used by the storefront `ShopLogo`, rendered as plain text. The admin MUST NOT import `ShopLogo` or any component from `components/shop` or `components/design-system`.

#### Scenario: Desktop sidebar collapses and persists

- **WHEN** an admin collapses the sidebar and reloads
- **THEN** the sidebar renders collapsed in the first HTML because `sidebar_state` is read during SSR

#### Scenario: Sidebar side follows direction

- **WHEN** the admin loads `/admin` (fa) and `/en/admin` (en)
- **THEN** the sidebar sits at the inline-start edge: right edge in `fa`, left edge in `en`; the mobile Sheet slides from the same edge

#### Scenario: Shortcut on a Persian keyboard layout

- **GIVEN** the keyboard layout is Persian
- **WHEN** the admin presses Ctrl/Cmd and the physical B key
- **THEN** the sidebar toggles

#### Scenario: Shortcut inside an editor

- **GIVEN** focus is in a text input or rich-text editor
- **WHEN** the admin presses Ctrl/Cmd+B
- **THEN** the sidebar does not toggle and the editor receives the keystroke

#### Scenario: Mobile

- **GIVEN** a viewport at or below the sidebar's mobile breakpoint
- **WHEN** the admin activates the trigger
- **THEN** the menu opens as an offcanvas Sheet with focus trapped and Esc closing it

#### Scenario: Collapsed icons stay labelled

- **GIVEN** the sidebar is collapsed to icons
- **WHEN** an admin hovers or focuses a menu item
- **THEN** a tooltip names the item (on the correct side for the direction) and each item keeps an accessible name

### Requirement: Installable admin app

Source: wayfinder map GitHub #422 ("How is the admin PWA scoped across /admin and /en/admin?" #432). ADR-0034.

The admin surface is an installable web app **per locale**; the storefront has no manifest, no service worker and no install or push prompt.

| | fa | en |
|---|---|---|
| Manifest | `/admin/manifest.webmanifest` | `/en/admin/manifest.webmanifest` |
| `id`, `scope`, `start_url` | `/admin` | `/en/admin` |
| `name` / `short_name` | «مدیریت پیدا» / «پیدا» | "Peyda Admin" / "Peyda" |
| `lang`, `dir` | `fa`, `rtl` | `en`, `ltr` |
| Service worker | `/admin/sw.js`, scope `/admin` | `/en/admin/sw.js`, scope `/en/admin` |

Both: `display: "standalone"`, `background_color` and `theme_color` `#F6F0E9`, icons from the public `/icons/` set (192 and 512 `any`, 512 `maskable`). Scopes have no trailing slash so the dashboard URL itself is inside; each worker script is served with `Service-Worker-Allowed` naming its scope. Manifests and workers are served by **Nitro server routes behind the admin 404 gate** (never from `public/`); the manifest `<link>` carries `crossorigin="use-credentials"`. Every admin page links and registers only its own locale's pair. The worker has **no `fetch` handler and uses no Cache Storage**: admin pages and API data are never cached and the admin has no offline mode; the worker handles push, notification clicks and the app badge only. The CSP gains `worker-src 'self'` and `manifest-src 'self'`.

Switching language inside an installed app leaves its scope (the browser shows its own URL strip); this is accepted. While the admin is open, the page keeps the app badge equal to the unread count (`navigator.setAppBadge` / `clearAppBadge` where supported) and prefixes the document title with the unread count in locale digits, for example `(3) Orders · Peyda Admin`; the title count covers Linux and Android, which show no app badge.

#### Scenario: Storefront untouched

- **WHEN** a visitor loads any storefront page
- **THEN** no manifest link is present, no service worker is registered and no push or install prompt appears

#### Scenario: Signed out

- **WHEN** a signed-out visitor requests `/admin/manifest.webmanifest` or `/admin/sw.js`
- **THEN** the response is the same plain 404 as any admin address

### Requirement: Top bar and user menu

The user menu is a `DropdownMenu` on an `Avatar` trigger. It MUST show a name label from the session (`givenName`, `familyName`), falling back to a generic localized label when the given name is null, and these entries, each with a leading icon: **Notification settings** (`/admin/account/notifications`, `.specs/admin-notifications/spec.md`), **Install app** (only when the browser has fired `beforeinstallprompt` and the admin is not running as the installed app; see "Installable admin app"), **Language** (a submenu of the two languages), **Dark mode** (a checkbox item that keeps the menu open), **Back to shop** (a hard navigation to the localized `/`) and **Sign out**. Sign out first removes this browser's push subscription, if any (unsubscribe in the browser and `DELETE` on the server; a failure there never blocks sign-out), then posts `/api/v1/auth/logout` with an empty JSON body, then hard-navigates to the localized `/` and shows a sign-out confirmation toast there; on failure the admin stays signed in and an error toast is shown. There is no confirm dialog (sign-out is immediate, as in the storefront).

The language and theme controls are menu items in the user menu, not the shared `LanguageSwitch` and `AppearanceSwitch` components (a popover and a switch cannot sit inside a menu): language options are real links keeping path, query and hash, swapping only the `/en` prefix, as soft navigation within the admin surface; the Dark mode item is the shared two-state color-mode preference (`useAppearance`).

#### Scenario: Sign out succeeds

- **WHEN** an admin chooses Sign out and the logout call returns 204
- **THEN** the browser loads the localized storefront home as a guest, a sign-out toast is shown, and `/admin` now returns the 404

#### Scenario: Sign out fails

- **WHEN** the logout call fails with a network error
- **THEN** the admin remains in the panel and an error toast is shown

#### Scenario: Missing given name

- **GIVEN** the admin's given name is null
- **WHEN** the user menu opens
- **THEN** a generic localized label is shown instead of a name and no empty string appears

#### Scenario: Switching language on an admin page

- **GIVEN** the admin is on `/admin/users?page=2`
- **WHEN** they open the user menu's Language submenu and choose English
- **THEN** the URL becomes `/en/admin/users?page=2` by soft navigation, the layout re-renders in English, LTR, with the sidebar on the left

#### Scenario: Toggle theme

- **WHEN** the admin toggles Dark mode in the user menu
- **THEN** the admin tokens switch to their dark values and the preference is the same one the storefront uses

### Requirement: Admin text is bilingual and follows the URL locale

All admin text MUST be available in `fa` and `en` under an `admin.*` i18n namespace and follow the URL locale (`/admin` is `fa`, `/en/admin` is `en`); digits and dates follow the locale rules of the localization spec. Nothing in the shell is hard-coded to one language. The Persian wording is a draft until the owner's copy approval (see Open items).

#### Scenario: Persian admin

- **WHEN** an admin opens `/admin`
- **THEN** `<html lang="fa" dir="rtl">`, all shell strings are Persian, numbers use Persian digits

#### Scenario: English admin

- **WHEN** an admin opens `/en/admin`
- **THEN** `<html lang="en" dir="ltr">`, all shell strings are English, numbers use Western digits

### Requirement: Breadcrumb is derived from the nav config

The top-bar breadcrumb MUST default to `Group › Item` from the nav config (the Dashboard shows a single crumb). Deeper pages override it with `useAdminBreadcrumbs([{ labelKey | label, to? }])`; the last crumb is the current page and is not a link. The breadcrumb's labels are translated.

#### Scenario: Top-level page

- **WHEN** an admin opens the Users page
- **THEN** the breadcrumb reads "People › Users" (localized), the last crumb being plain text

#### Scenario: Dashboard

- **WHEN** an admin opens the Dashboard
- **THEN** the breadcrumb has one crumb, "Dashboard"

#### Scenario: Deeper page

- **GIVEN** a page calls `useAdminBreadcrumbs` with two entries
- **WHEN** it renders
- **THEN** the breadcrumb shows exactly those entries, in order

### Requirement: Errors and loading inside the shell

`error.vue` is storefront-only and identical for everyone; the admin has no error UI of its own at page level. A runtime error thrown by a page MUST be caught by the layout's `<NuxtErrorBoundary>` and shown as an inline alert with a Retry action while the sidebar and top bar stay usable. API failures use per-page Vue Query error states; pending data uses shadcn skeletons.

#### Scenario: Page throws at render time

- **WHEN** a page component throws during render
- **THEN** the page region shows an inline alert with Retry, the sidebar and top bar remain interactive, and Retry re-renders the page

#### Scenario: Server error on first load

- **WHEN** an unexpected server error occurs while rendering an admin page
- **THEN** the storefront `error.vue` is shown with status 500, with no admin-specific detail

### Requirement: Table and card views

*(Added 2026-11-03, owner-approved after the card view prototype, branch `prototype/admin-card-view`; ADR-0033.)*

The Brands, Scent notes, Occasions, Bottle sizes, Discounts (Codes and Promotions tabs) and Roles lists MUST offer two views of the same list: the **table** and **cards**. Only the presentation changes:

- **Switch:** a labelled single-choice toggle group "Table | Cards" («جدول | کارت‌ها», group name "View" / «نمایش») at the end of the list's toolbar row, the chosen item filled with the primary colour. It is a `ui/toggle-group` (keyboard: Tab to the group, arrow keys between the two buttons; each button reports its pressed state). Choosing the view that is already chosen keeps it. It is shown wherever the toolbar is, so it is hidden with everything else on a list's page-wide empty state.
- **Default and memory:** every list opens as a table. The choice is held in the page's memory only: it lasts while the admin searches, filters, pages or (on Discounts) moves between the Codes and Promotions tabs, and is forgotten on a reload or on leaving the page. It is never written to the URL, to browser storage or to the server.
- **Same data and behaviour:** the cards show the same page of the same request (same search, filter, order, 20 per page, URL state) as the table, with the same "Showing from–to of total" text and Previous/Next controls below them, the same "no results" message with its Clear control, the same loading skeleton, error alert and dimmed refetch, and the same row actions menu on each card (or, on Roles, the card opens the role as the row does). Switching sends no request.
- **Cards per list** (one card per record, in a responsive grid):

| List | Card | Contents |
| --- | --- | --- |
| Brands | Row card | logo (section icon without one), English name, Persian alias or "No Persian alias", perfume count, updated date, actions |
| Scent notes | Stat card | image (empty box without one), name in the admin's language with the other language beneath, the perfume count as the headline, "Updated" footer, actions |
| Occasions | Stat card | as Scent notes, without an image |
| Bottle sizes | Row card | section icon, size, status badge, coverage (with the drafts/archived line when there is one), updated date, actions |
| Discount codes | Row card | percentage in the media tile, code (monospace, left to right), status badge, window, usage (with pending), minimum, actions |
| Promotions | Tile card | the Promotion's image filling the top area behind the percentage (darkened for legibility; the section tint without an image), actions in the top corner, title, status badge, target, window |
| Roles | Stat card | name (the whole card links to the role), "Super admin" badge, "N of M" permissions as the headline, members, "Updated" footer |
| FAQ (Shop content, added 2026-11-03) | Row card, one column | drag grip, the position in the media tile, the question, a two-line answer excerpt, updated date, Move menu and actions. The FAQ list is never paginated, so it has no footer in either view (`.specs/admin-shop-content/spec.md` "FAQ tab") |
| Blog articles (added 2026-12-19) | Row card | cover thumbnail (section icon without one), localized title (sibling fallback), monospace slug, category badge, separate `fa` and `en` Draft/Published badges, updated date, actions (`.specs/admin-blog/spec.md`) |
| Blog categories (added 2026-12-19) | Stat card | Persian and English names, monospace slug, referencing Article count as the headline, updated date, actions (`.specs/admin-blog/spec.md`) |

- RTL/LTR, digits, dates and both colour schemes follow the table; cards fit a 390 px screen without horizontal scrolling.
- **Orders** uses the same switch with a different second view: **Table | Board** («جدول | تابلو»), with the same default and memory rules; the Board is specified in `.specs/admin-orders/spec.md` "Board view" (added 2026-11-08).

#### Scenario: Switch to cards and back

- **GIVEN** an admin on `/en/admin/brands?q=dior&page=2`
- **WHEN** they choose Cards
- **THEN** the same brands as the table's second page are shown as cards with the same Actions menus and the same Previous/Next footer, the URL is unchanged and no request is sent
- **WHEN** they choose Table
- **THEN** the table is shown again

#### Scenario: The choice is not kept

- **GIVEN** an admin who chose Cards on Discounts and then searched and opened the Promotions tab (both still shown as cards)
- **WHEN** they reload the page, or open Roles
- **THEN** that page opens as a table

#### Scenario: Nothing matches

- **GIVEN** an admin viewing Scent notes as cards
- **WHEN** their search matches nothing
- **THEN** the cards are replaced by "No scent notes match" with Clear search, and the view stays Cards

### Requirement: Dashboard

`/admin` and `/en/admin` MUST render the Dashboard specified in `.specs/admin-dashboard/spec.md`: modules, the Needs attention counts, Customize and the Chart style picker. It is visible to every admin and needs no permission. *(Amended 2026-11-01, wayfinder map GitHub #344.)*

This replaces the earlier placeholder: the greeting card and its empty-state card go when the Dashboard slice ships. The rule that the Dashboard shows no fabricated data still holds: the picker's sample cards are labelled "Sample" and never show shop data.

### Requirement: Navigation is a typed config filtered by permission and availability

`app/components/admin/admin-nav.ts` (or equivalent path decided at implementation, one file) MUST export a typed list that pre-declares every admin destination with: `group`, `order`, `labelKey`, tabler `icon`, `routeName`, `permission: PermissionKey | null`, and an optional `countKey` (see "Nav items may show a queue count"). `permission` is the one existing key that lets an admin enter the page (null only for the Dashboard). No permission is added by this spec: only eight resources have a `view-*` key in the seeded catalog, so most entries use their `manage-*`/`review-*` key.

| Group | Item | `permission` |
|---|---|---|
| Dashboard | Dashboard | none (any admin) |
| Dashboard | Reports | `view-analytics` (`.specs/admin-analytics/spec.md`) |
| Catalog | Products | `view-products` |
| Catalog | Brands | `manage-brands` |
| Catalog | Scent notes | `manage-scent-notes` |
| Catalog | Occasions | `manage-occasions` |
| Catalog | Bottle sizes | `manage-bottle-sizes` |
| Catalog | Import | `import-catalog` |
| Sales | Orders | `view-orders` |
| Sales | Cancellation requests | `review-cancellation-requests` |
| Sales | Payment reconciliation | `view-payment-reconciliation` |
| Sales | Wallets | `view-wallets` |
| Merchandising | Discounts | `manage-discounts` |
| Merchandising | Reviews | `moderate-reviews` |
| Merchandising | Shop content | `manage-shop-content` |
| Merchandising | Blog | `manage-blog` (`.specs/admin-blog/spec.md`, `IconArticle`) |
| People | Users | `view-users` |
| People | Roles | `view-roles` |
| System | Shop settings | `view-shop-settings` |
| System | Audit log | `view-audit-log` |

(19 entries: the Dashboard plus 18 permission-gated ones; Reports added 2026-11-01, Blog added 2026-12-19. Group order: Dashboard, Catalog, Sales, Merchandising, People, System.)

The side menu MUST render only declared items that pass both filters:

1. **Permission** (UX only; the server stays authoritative per ADR-0010): the session read's `permissions` contains the item's key, or the key is null.
2. **Availability**: `routeName` resolves to a real page in the router. "Available" is derived from the router, never a hand-flipped flag.

Groups with no visible item MUST NOT render (no empty headings). Every declared destination ships with a page: a **placeholder page** (see the next requirement) until its feature replaces the file, so a `super` admin sees all 18 items and an admin with fewer permissions sees fewer. The router-derived availability filter stays as the mechanism, so a destination added to the config before its page exists is still hidden. A feature registers by creating its page at the declared route name (or by replacing the placeholder file); a genuinely new destination needs one config entry plus a seeded permission key. A test MUST assert that every declared `routeName` follows the page route naming convention (so a typo is caught) and that every non-null `permission` is a member of the `PermissionKey` union. The active item is highlighted with `aria-current="page"`.

#### Scenario: Shell with placeholders

- **GIVEN** every declared destination has a placeholder or real page and the admin holds the `super` role
- **WHEN** they open the panel
- **THEN** the menu shows all 18 items under the groups Dashboard, Catalog, Sales, Merchandising, People and System, each with its icon

#### Scenario: Declared destination without a page

- **GIVEN** a nav entry whose page file does not exist
- **WHEN** the menu renders
- **THEN** that item is absent (and the nav-has-a-page test fails in CI)

#### Scenario: Page exists, permission held

- **GIVEN** the Users page exists and the admin holds `view-users`
- **WHEN** the menu renders
- **THEN** a "People" group with "Users" appears

#### Scenario: Page exists, permission missing

- **GIVEN** the Users page exists and the admin lacks `view-users`
- **WHEN** the menu renders
- **THEN** "Users" is absent, and the "People" group is absent if it has no other visible item

#### Scenario: Permission held, page not built

- **GIVEN** the admin holds `manage-discounts` but no Discounts page exists
- **WHEN** the menu renders
- **THEN** "Discounts" is absent

#### Scenario: Typo in a route name

- **WHEN** a nav entry's `routeName` matches no naming-convention route
- **THEN** the config test fails

#### Scenario: Active item

- **WHEN** an admin is on the Roles page
- **THEN** the "Roles" item has `aria-current="page"` and the breadcrumb shows "People › Roles"

### Requirement: Nav items may show a queue count

A nav item MAY declare an optional `countKey` (a member of a typed `AdminNavCountKey` union in `shared/`). The sidebar MUST render the shadcn `SidebarMenuBadge` for an item whose count is above zero: the number in the active locale's digits, capped at "99+", hidden while the sidebar is collapsed to icons (the shadcn default; no custom dot), and exposed to screen readers as part of the item's accessible name (for example "Reviews, 12 waiting for verification"). A count of zero, a missing key or a first request that fails shows no badge and never blocks the menu; a later failed poll keeps the last good counts.

Counts come from one endpoint, `GET /api/v1/admin/nav-counts`, never from the shared session read (`GET /api/v1/auth/session` also serves the storefront). It returns an object of the counts the actor may see; each queue key is computed and included only when the actor holds that queue's permission. Since the Orders effort it answers **any admin** and always includes `inboxUnread` (the bell's count, `.specs/admin-notifications/spec.md`), so the client calls it for every admin. It is `private, no-store` and Zod-validated. It also returns `newest: { id, createdAt } | null`, the newest **unresolved** attention item the actor may see, which drives the live inbox (`.specs/admin-notifications/spec.md` "Live inbox"). The client keeps it in one Vue Query query: fetched when the admin layout mounts, refetched on window focus and on admin navigation when older than 30 seconds, invalidated by the feature mutations that change a count, and **polled every 20 seconds while the tab is visible** (`document.visibilityState === "visible"`; hidden tabs never poll; becoming visible refetches at once). A failed poll is silent, backs off (40 s, 80 s, then at most 2 minutes) and **keeps the last good counts**; a `401` opens the session-ended dialog and stops polling. (Amended by wayfinder map GitHub #422; this replaces "It never polls".)

Registered counts:

| `countKey` | Item | Permission | Meaning | Spec |
|---|---|---|---|---|
| `pendingReviews` | Reviews | `moderate-reviews` | reviews in `pending` | `.specs/admin-reviews/spec.md` |
| `ordersNeedingAction` | Orders | `view-orders` | `paid` orders plus refund-pending orders (the Needs action tab) | `.specs/admin-orders/spec.md` |
| `pendingCancellationRequests` | Cancellation requests | `review-cancellation-requests` | requests in `pending` | `.specs/admin-cancellation-requests/spec.md` |
| `openReconciliationCases` | Payment reconciliation | `view-payment-reconciliation` | open needs-review cases (`unknown`, `late_success`, `amount_mismatch`, `duplicate_success`) | `.specs/admin-payment-reconciliation/spec.md` |
| `newContactMessages` | Shop content | `manage-shop-content` | contact messages in `new` that are not yet purged | `.specs/admin-shop-content/spec.md` |

`inboxUnread` (any admin) is returned by the same endpoint but drives the top-bar bell, not a nav item.

Adding a queue later needs one union member, one endpoint field computed under its permission, and its item's `countKey`. The Dashboard's Needs attention module counts the same queues with the same repository functions, so its rows always match the badges (`.specs/admin-dashboard/spec.md`).

#### Scenario: Badge capped and localized

- **GIVEN** 120 pending reviews and an admin with `moderate-reviews` on `/admin`
- **WHEN** the menu renders
- **THEN** the Reviews item shows "۹۹+" in `fa` and "99+" in `en`

#### Scenario: Count without its permission

- **GIVEN** an admin who holds none of the permissions that own a queue count
- **WHEN** they load the panel
- **THEN** the menu shows none of those items and the nav-counts answer holds only `inboxUnread`

#### Scenario: Count request fails

- **WHEN** `GET /api/v1/admin/nav-counts` fails
- **THEN** no badge shows, the menu works normally, and no error is shown

### Requirement: Placeholder pages for every declared destination

*Supersedes the earlier "no premature pages" rule (owner decision, map #71, ticket "Menu activation").* Every destination in the nav config MUST have a page file at its declared path so that the route exists and never answers 404 for an authorized admin. Until the feature is built, the page is a **placeholder**: `AdminPageHeader` with the item's menu icon and translated label as the title, and nothing else (no empty-state card, no counts, no fake data). A placeholder declares `definePageMeta({ permission })` with the nav entry's key, so a direct URL is gated exactly like the menu. A placeholder is disposable: the feature replaces the same file when it is built. Implementation shape (one shared `AdminPlaceholderPage` component plus tiny page files, or any equivalent) is free. The Dashboard text is unchanged.

Icons: Scent notes `IconFlower`, Occasions `IconCalendarEvent`, Bottle sizes `IconRulerMeasure`, Import `IconFileImport`; every other item keeps its existing icon. The Import item (nav key and route `import`, label "Import" / «وارد کردن») is the last item of the Catalog group; see `.specs/admin-catalog-import/spec.md`. Labels stay as declared; the Catalog item is labelled **"Products"** (fa «محصولات»), with key and route `products`, even though the glossary term for the entity is "perfume" (owner decision).

#### Scenario: Direct URL to a placeholder

- **GIVEN** an admin holding `view-orders` and no `view-roles`
- **WHEN** they open `/admin/orders` and then `/admin/roles`
- **THEN** Orders renders its title-only placeholder; Roles renders the storefront 404

#### Scenario: Placeholder replaced

- **WHEN** a feature adds the real page at the same path
- **THEN** no nav, config or test change is needed

### Requirement: Menu gating uses the session read

The client MUST take `permissions` from `GET /api/v1/auth/session` (`isAdmin`, `permissions`, `givenName`, `familyName`; no id, phone or role list), seeded by SSR on admin pages and re-fetched only after a 403, after sign-in, or on explicit invalidation. There is no polling or focus refetch in v1. Gating by `permissions` is for UX; every action is re-checked on the server.

#### Scenario: Seeded session

- **WHEN** an admin loads an admin page
- **THEN** the menu is correct in the first HTML with no placeholder flash

#### Scenario: Permissions revoked silently

- **GIVEN** a role change removed `view-roles` while the admin has the panel open and has not yet made a failing call
- **WHEN** the admin opens the Roles page through the stale menu
- **THEN** the first call returns 403, the 403 handling above runs, and no data was exposed

### Requirement: The `panel` scaffold is replaced

`app/components/panel/` MUST be deleted entirely (`panel-nav.ts` with its hard-coded `/panel/*` icon map and `PanelCrumb`, and `LogoutButton.vue`; its confirm dialog is dropped). `PageHeader.vue` MUST be ported to `components/admin/AdminPageHeader.vue` with title, optional icon, and `actions` and `toolbar` slots, crumbs coming from `useAdminBreadcrumbs`, and strings via i18n keys. New files: `layouts/admin.vue`, `components/admin/{AdminSidebar,AdminTopBar,AdminUserMenu}.vue`, `admin-nav.ts`, `pages/admin.vue` (parent holding the middleware), `pages/admin/index.vue` (Dashboard). No `/panel` route, `profile.*` key or `/sign-in` assumption of the scaffold survives. The `AppearanceSwitch` and `LanguageSwitch` detachment from the sidebar belongs to the switches decision, not this requirement.

#### Scenario: Scaffold removed

- **WHEN** the repository is searched for `components/panel` or `/panel` route references
- **THEN** nothing remains

#### Scenario: Page header

- **WHEN** a page renders `AdminPageHeader` with a title, an icon and an `actions` slot
- **THEN** the title is a heading, the icon is decorative (`aria-hidden`), and the actions appear at the inline-end

### Requirement: Admin surface is isolated from the storefront

`<html data-surface="admin">` is derived from the path by `surfaceForPath` (first segment after the optional locale prefix is `admin`). The admin MUST use the stock shadcn semantic tokens (`:root` and `.dark` values untouched by the storefront `--shop-*` layer and its bridge). Fonts: Latin text uses the default shadcn/Tailwind sans stack; Persian text falls back to Vazirmatn. The storefront Inter/Vazirmatn `--shop-font-sans` MUST NOT apply. Teleported overlays (user menu, dialogs, tooltips, toasts) MUST resolve the same admin tokens. The single app-level `Toaster` takes the resolved color-mode theme; the admin keeps the stock Sonner look. The 9 `data-*` custom variants copied from shadcn-vue enable the dialog, popover and tooltip animations in the admin; this is an intended fix, not a restyle.

Enforcement (both required):

- ESLint `no-restricted-imports` MUST forbid `components/admin/**`, `layouts/admin.vue` and `pages/admin/**` from importing `components/design-system/**` or `components/shop/**`, and from using `shop-*` Tailwind utilities.
- Playwright on `/admin` and `/en/admin`, light and dark, LTR and RTL, MUST assert: `<html data-surface="admin">`; computed `--background` and `--primary` equal the stock shadcn values; the Latin body font is not the storefront font; a teleported overlay (the user menu) resolves the same admin tokens.

#### Scenario: Admin tokens are stock

- **WHEN** the Dashboard renders in light mode
- **THEN** computed `--background` and `--primary` equal the stock shadcn values, not the `--shop-*` bridge values

#### Scenario: Dark mode inside admin

- **GIVEN** the shared preference is dark
- **WHEN** `/admin` loads
- **THEN** the admin dark tokens apply with no storefront colors, and the pre-paint script sets `dark` before first paint

#### Scenario: Overlay token scope

- **WHEN** the user menu opens in `/en/admin` in dark mode
- **THEN** the teleported menu uses admin dark tokens

#### Scenario: Forbidden import

- **WHEN** a file under `components/admin/` imports from `components/shop/`
- **THEN** lint fails

#### Scenario: Surface change is a full load

- **WHEN** an admin moves from `/admin` to the storefront and back
- **THEN** each move is a full document load and `data-surface` matches the new path on first paint

## API and data contract notes

- **Page gate:** `server/middleware/admin-gate.*` (name at implementation) matches `^/(en/)?admin(/|$)` (`i`); uses `resolveAuthSession(event)`; throws a 404 that Nuxt renders through `error.vue`.
- **Route middleware:** declared by `definePageMeta` on `pages/admin.vue` only; pages declare `definePageMeta({ permission: 'view-…' })`.
- **Admin API:** `/api/v1/admin/**`; `private, no-store`; `requirePermission(event, key): AdminActor`; 401 `unauthenticated`, 403 `forbidden`.
- **Session read:** `GET /api/v1/auth/session` → `{ loggedIn: true, user: { givenName, familyName, isAdmin, permissions } }` (always 200; no id, phone or role list).
- **Logout:** `POST /api/v1/auth/logout` with `Content-Type: application/json` body `{}` → 204.
- **Cookies:** the session cookie is the authentication spec's; the shell's own cookie is `sidebar_state` only.
- **Shared types:** `PermissionKey` union generated from the seeded catalog in `shared/`.

## Out of scope

- Any feature page beyond the placeholders and the Dashboard, and any admin editing UI (owned by the feature specs, e.g. `admin-products`, `admin-taxonomy`).
- Global search, metrics, activity feeds. (The notification inbox bell is now specified in `.specs/admin-notifications/spec.md`.)
- A second admin sign-in surface or an in-panel sign-in form.
- Admin-specific error pages; polling for session expiry; role-change realtime push.
- Admin components for storefront-only concerns (cart popover, mega menu).

## Verification and acceptance

The per-ADR-0017 Playwright and axe strategy for the shells (RTL/LTR, light/dark, mobile/desktop, overlays) is still an open map item; the scenarios above are the acceptance input for it. At minimum the implementation tickets MUST cover: the guard matrix for guest, normal user, disabled, idle- and absolute-expired, admin-without-permission (page: 404, API: 403) and admin (200); the expiry dialog; 403 handling; the nav filters; the sidebar patch; the isolation lint and Playwright checks; the route-rule mirror test; the `requirePermission` coverage test.

## Constitution check

- **I. Minimal first:** one layout, one nav file, one guard pair; the Dashboard plus title-only placeholders (a deliberate, owner-approved carve-out from "no premature pages"); no flags.
- **VI. Accessible, surface-aware UI:** default shadcn primitives (Sidebar, Sheet, DropdownMenu, Breadcrumb, Avatar, Skeleton, AlertDialog); stock admin tokens; teleport coverage; the sidebar shortcut patch is a documented correctness fix.
- **VII. Security:** server-authoritative authorization on pages (Nitro gate) and API (`requirePermission`, 401/403); the Vue middleware and menu filtering are UX only; CSRF guard applies to admin mutations.
- **VIII. Performance and SEO:** admin is uncached private SSR, noindex, `private, no-store`; no CLS from an auth placeholder because the session is seeded in SSR.
- **X/XI. Nuxt architecture and Vue Query:** session read via the shared composable; services receive the actor.
- **ADR-0010:** route middleware stays UX only; the Nitro gate is an additional authoritative page layer. **ADR-0012:** the `SidebarProvider` change follows its correctness-edit allowance. **ADR-0013:** its `ssr: false` option for authenticated dashboards is not used (superseded by the rendering ADR).

## Assumptions (owner may change)

- The map's "16 items" is read from the #22 mapping table, which lists the Dashboard plus 16 permission-gated entries (17 rows).
- Route names follow the i18n page naming (`admin-<kebab>___<locale>`, paths `/admin/<kebab>`); exact names are an implementation detail checked by the config test.
- The 404 for non-admins has the same status and body as an unmatched route; because it carries `private, no-store` and `noindex` (needed since it depends on the session), a header-level comparison could distinguish it from an unmatched public path. Accepted for v1.
- The sign-out toast on the storefront after the admin's hard navigation is carried across the page load by a one-shot client mechanism (for example a `sessionStorage` flag); its exact form is an implementation detail.
- The admin shows the placeholder shop name as text from the shared translation key; no logo mark appears until the owner supplies assets, because the admin cannot import storefront components.
- The `fa` wording of all `admin.*` strings is drafted and unapproved.

## Open items and hand-offs

- **Owner copy approval:** `admin.*` keys (English and Persian wording) join the existing copy-approval item.
- **Shell test plan:** the verification strategy for Playwright and axe across both shells is still open on the map.
- **ADRs:** the superseding rendering ADR (ADR-0023) and the surface/theme ADR (ADR-0024) are written by the final ADR task; a short line recording "Nitro gate + 404 for admin pages" belongs in the authentication amendment (#25), which also adds the admin 401/403 vocabulary to the API error codes.
- **Cross-spec:** `design-system/component-inventory.md` and `component-architecture.md` are amended by the storefront and design tasks to reflect that the switches are single shared components; this spec only consumes `variant="admin"`.
