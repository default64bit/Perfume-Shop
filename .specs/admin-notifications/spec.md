# admin-notifications

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **inbox**: the top-bar bell and its Popover, the `/admin/notifications` page, per-admin read state and its API, and the admin's own **Notification settings** page `/admin/account/notifications`. The event catalog, permission scoping, channels, preferences and health are owned by `.specs/notifications/spec.md`; the shell placement and the nav-counts endpoint by `.specs/admin-shell/spec.md`.

Source decisions: wayfinder map GitHub #213: Admin notification channels (#232), Admin inbox and nav badges (#229); wayfinder map GitHub #422: live inbox (#429), push settings and install (#428), push content and clicks (#427). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

## Purpose

Show every admin the open work they are allowed to act on, with their own read state, and let them choose where else they hear about it.

## Requirements

### Requirement: Bell and Popover

A **bell** icon button in the admin top bar (before the language switch) shows an unread badge: locale digits, capped "99+", part of the accessible name ("Notifications, 3 unread"). At `md` and up it opens a **Popover** on a frosted-glass surface (translucent popover colour with a backdrop blur, never so transparent that text loses contrast). It has two tabs, **Unread** (default; the unread-count set) and **Read** (items the admin has marked read, done or not), each showing its 10 newest items; **Mark all as read**; a **cog** icon button linking to Notification settings (→ `/admin/account/notifications`, accessible name "Notification settings"); and **View all** (→ `/admin/notifications`). Below `md` the bell links straight to the page. The Popover list loads when opened or when the tab changes and has its own small empty (one per tab) and error lines. When the counts call fails the bell still works with no badge and no error.

### Requirement: What an item shows

A large icon per type, each type in its own colour (soft tinted background, readable in light and dark; the contact message type uses a message-circle icon with a teal tint); the title rendered from type + `tokens` in the admin's current UI locale (for example "Order ۱۰۰۰۰۷ is paid and waiting for processing"); a relative time with the exact date and time in a tooltip (`Asia/Tehran`, active calendar); an **Open** or **Done** badge from `resolved_at`; an unread dot. Clicking marks it read and opens its link. The contact message type reads "Contact message waiting" with the generic sentence "A contact message is waiting for a reply." and no tokens; its link opens the Messages tab of Shop content on that message, and opening the message there does not mark the item read (`.specs/admin-shop-content/spec.md`). A **⋯** menu offers **Mark as read** / **Mark as unread**.

### Requirement: Unread count and visibility

The unread count is **unresolved ∧ unread ∧ the admin currently holds the type's permission**. A task resolved by anyone leaves every admin's count without being read. Permission is evaluated at read time: gaining a permission shows that type's older open items, losing it hides them. Read state is per admin: one admin's read never changes another's.

#### Scenario: Another admin resolves the task

- **GIVEN** two admins each have a paid order unread in their inbox
- **WHEN** one of them presses Start processing
- **THEN** the item is Done and leaves both admins' unread counts, and neither admin's read state changed

### Requirement: Live inbox

New work appears without a reload. The nav-counts poll (`.specs/admin-shell/spec.md`, every 20 seconds while the tab is visible) returns `newest`; when it moves past what the tab knows, the client fetches `GET /api/v1/admin/notifications?tab=open&after=<cursor>` (cursor ordered by `(createdAt, id)`) for the new items.

- **Baseline:** a tab's first fetch sets its baseline; items present at page load never alert. An item resolved before any poll saw it never alerts; resolved items only update counts.
- **Several tabs:** a `localStorage` "last alerted at" is shared by the browser's tabs; a tab alerts only items newer than both its baseline and that value, then advances it.
- **One batch, one alert:** 1–2 new items show one toast each; 3 or more show one summary toast "{n} new notifications" with **View all**. Each batch plays the sound once and rings the bell once.
- **Toast:** the existing Toaster (position, theme, direction); the type icon, the item title in the UI locale and **Open** (marks read and navigates, like an inbox click); 10 seconds, pauses on hover, close button. No toast on `/admin/notifications` itself (the list updates in place; sound and bell still fire).
- **Bell:** a ~1 second ring plus a badge pop; with `prefers-reduced-motion`, no motion, only the badge update.
- **Sound:** a short two-tone chime synthesized with the Web Audio API (no audio file); skipped silently while the browser blocks audio; controlled per browser by "Play a sound on this device" (default on).
- **Refresh:** only when a poll sees a change (a new item or a changed count): the Popover lists, `/admin/notifications` and the list page of each changed queue (Orders, Cancellation requests, Payment reconciliation, Reviews, Shop content Messages) refetch in the background without dimming or skeletons. Detail pages and open dialogs or forms are never refreshed by polling.
- **Push while open:** when a push arrives and an admin window of this browser is visible and focused, the service worker shows no OS notification (except Apple endpoints) and tells the page to poll at once; the steps above then run, so there is never a double alert.

#### Scenario: Back after lunch

- **GIVEN** an admin's tab was hidden while five orders were paid
- **WHEN** the tab becomes visible
- **THEN** it polls at once, shows one "5 new notifications" toast with View all, plays the sound once and refreshes the Orders badge and list

#### Scenario: Two tabs

- **GIVEN** an admin has two admin tabs and the first one alerted for a new order
- **WHEN** the second tab regains focus and polls
- **THEN** it shows no toast and plays no sound for that order

### Requirement: Notifications page

`/admin/notifications` (and `/en/...`), any admin, no permission key: an `AdminPageHeader` "Notifications" with **Mark all as read**; tabs **Unread** (default, the unread-count set) and **All** (everything visible, done items dimmed with Done); a **Type** select (the attention types the admin can see); newest first; URL `tab` and `type` with `replace`. Each notification is its own **card** (not a table row), and the list **loads by scrolling**, not by pagination: batches of 20 are requested when a sentinel after the last card nears the viewport, with a loading row, a failed-batch row with Retry, an end-of-list line, and a **Load more** button for keyboards and browsers without IntersectionObserver. This is an explicit exception to the admin-table Previous/Next rule. **Mark all as read** marks every unresolved visible item created up to the moment of the click, across types; later items stay unread. States: "You're all caught up" (Unread empty), "No notifications yet" (All empty), skeleton rows, dimmed refetch, inline error with Retry.

### Requirement: Notification settings page

The admin user menu gains **Notification settings** → `/admin/account/notifications` (and `/en/...`), for any admin, own settings only, no permission key. It explains "Your admin inbox always shows every notification you have access to." and has two titled sections.

**Your account** ("Applies to every browser you use"), saved together with the existing **Save** button:

- **Telegram, connected:** a switch "Send my notifications to Telegram"; off mutes delivery and keeps the subscription.
- **Telegram, not connected:** "Not connected" and "Open the bot to connect" (`t.me/<bot>?start=connect`).
- **Browser push:** a switch "Send my notifications as push" (off mutes every device and keeps them) and **Your devices**: each admin push device with its label ("Chrome on Windows") and "last notified {time}" (or "never"). Other devices have **Remove** (immediate, not part of Save, audited); this browser's row is marked "(this browser)" and is turned off from This device.
- **Not configured in this shop:** "Not available in this shop", disabled. **Degraded:** "Temporarily unavailable since {time}. Your inbox still has everything."
- **Message language** select (فارسی / English, default فارسی), used by every external channel.

**This device** ("Only this browser on this computer"), every control immediate:

- **Push here:** a badge "This browser: On / Off". Off: **Turn on push here** (asks permission on that click, subscribes through the current locale's service worker after removing any subscription held by the other locale's worker). On: **Send test notification** and **Turn off here** (unsubscribes in the browser and on the server). In place of these: blocked permission → "Notifications are blocked for this site." with how to allow them in the browser's site settings and reload; iOS Safari not installed → "Add Peyda Admin to your Home Screen first." with the Share → Add to Home Screen steps; no push support → "This browser can't receive push notifications." (Chrome, Edge, Firefox or Safari; inbox and Telegram still work); not configured → the block is hidden.
- **Sound:** "Play a sound on this device", stored in the browser, default on.
- **Install:** **Install Peyda Admin** when the browser has fired `beforeinstallprompt`; otherwise the hint "Use the install icon in your browser's address bar"; "Installed app ✓" when running standalone; hidden on iOS and where install is unsupported.

**Test notification:** pushes to this browser's subscription only, at most once per 30 seconds per admin, fixed text "Test notification from Peyda Admin" in the message language; it creates no inbox item, no outbox fan-out and no audit event; the result is a toast.

**Turn-on banner:** on admin pages, below the top bar, "Get new-order alerts on this computer even when the admin is closed." with **Turn on** and **Not now**, shown only when push is operational and supported here, permission is still `default` and this browser is not subscribed. **Not now** hides it for this browser; it never returns once permission is granted or denied.

Saving account settings is audited (`admin_notification_preference.update`). All copy is draft.

### Requirement: Push notification display and click

A push shows the item title and detail line in the admin's message language, the app icon and the monochrome star badge, `tag` = the notification id (`renotify: false`); the service worker sets the app badge to the payload's `unread`. Resolving an item sends no push, so earlier OS notifications stay until dismissed. If a visible, focused admin window of this browser exists and the payload's `mustShow` is false, the worker shows no OS notification and asks that window to poll at once.

On click the worker closes the notification and reads `GET /api/v1/auth/session` with the browser's cookies. **Signed in as an admin:** it marks the item read (`POST /api/v1/admin/notifications/{id}/read`) and focuses an open admin window navigated to the link, or opens one. **Signed out:** it opens `/sign-in?redirect=<admin link>` (`/en/sign-in` for English); after sign-in the admin lands on the item. Admin addresses themselves still answer 404 when signed out.

#### Scenario: Click after the session expired

- **GIVEN** an admin's session expired and a push for a paid order arrives
- **WHEN** they click it
- **THEN** the storefront sign-in page opens and, after signing in, the order opens in the admin

## API contract

| Endpoint | Who | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/notifications?tab=&type=&page=&limit=&after=` (`tab`: `unread`, `all`, `open`, `read`) | any admin | Items `{ id, type, tokens, link, createdAt, resolvedAt, read }` |
| `GET /api/v1/admin/account/push-subscriptions` | any admin | Own devices `{ id, deviceLabel, localeScope, createdAt, lastSuccessAt }` |
| `POST /api/v1/admin/account/push-subscriptions` | any admin | `{ endpoint, keys: { p256dh, auth }, localeScope }`: subscribe this browser (moves an endpoint owned by another admin), audited |
| `DELETE /api/v1/admin/account/push-subscriptions/{id}` | any admin | Remove one of own devices (also by `endpoint` for this browser), audited |
| `POST /api/v1/admin/account/push-subscriptions/{id}/test` | any admin | Test push to that own device; `429` within 30 s |
| `GET /admin/manifest.webmanifest`, `GET /admin/sw.js` (and `/en/admin/…`) | any admin (else 404) | The per-locale manifest and service worker (`.specs/admin-shell/spec.md` "Installable admin app") |
| `POST /api/v1/admin/notifications/{id}/read` | any admin | Mark read |
| `DELETE /api/v1/admin/notifications/{id}/read` | any admin | Mark unread |
| `POST /api/v1/admin/notifications/read-all` | any admin | `{ before }` |
| `GET /api/v1/admin/account/notification-settings` | any admin | Each registered channel `{ key, availability, connected, enabled }`, `locale`, and the push VAPID public key when push is configured |
| `PUT /api/v1/admin/account/notification-settings` | any admin | `{ channels: { telegram: boolean, push: boolean }, locale }` |
| `GET /api/v1/admin/nav-counts` | any admin | `inboxUnread`, `newest` and permitted queue counts (`.specs/admin-shell/spec.md`) |

All `private, no-store`, own state only; read-state calls are not audited; an item the admin may not see answers `404`.

## Data and code notes

`notifications` gains `tokens text[]` (at most 3, non-personal) written by `recordNotificationEvent`. New tables `admin_notification_channel_preferences` and `notification_channel_health`; `admin_push_subscriptions` (`.specs/notifications/spec.md` "Browser push channel for admins").

## Out of scope

Per-type preferences; managing other admins' settings or subscriptions; admin SMS or email channels; Dashboard counts; SSE, WebSocket or long polling; an offline admin; storefront push or install; calendar feeds; Iranian messengers and Iranian push services (Najva, Pushe: v2).

## Verification and acceptance

`.specs/orders-effort/plan.md`, matrix rows N1–N14.

## Assumptions and open items

All copy is draft and unapproved; the bell placement and the Popover's 10 items are inferred.
