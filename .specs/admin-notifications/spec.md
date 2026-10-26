# admin-notifications

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **inbox**: the top-bar bell and its Popover, the `/admin/notifications` page, per-admin read state and its API, and the admin's own **Notification settings** page `/admin/account/notifications`. The event catalog, permission scoping, channels, preferences and health are owned by `.specs/notifications/spec.md`; the shell placement and the nav-counts endpoint by `.specs/admin-shell/spec.md`.

Source decisions: wayfinder map GitHub #213: Admin notification channels (#232), Admin inbox and nav badges (#229). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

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

### Requirement: Notifications page

`/admin/notifications` (and `/en/...`), any admin, no permission key: an `AdminPageHeader` "Notifications" with **Mark all as read**; tabs **Unread** (default, the unread-count set) and **All** (everything visible, done items dimmed with Done); a **Type** select (the attention types the admin can see); newest first; URL `tab` and `type` with `replace`. Each notification is its own **card** (not a table row), and the list **loads by scrolling**, not by pagination: batches of 20 are requested when a sentinel after the last card nears the viewport, with a loading row, a failed-batch row with Retry, an end-of-list line, and a **Load more** button for keyboards and browsers without IntersectionObserver. This is an explicit exception to the admin-table Previous/Next rule. **Mark all as read** marks every unresolved visible item created up to the moment of the click, across types; later items stay unread. States: "You're all caught up" (Unread empty), "No notifications yet" (All empty), skeleton rows, dimmed refetch, inline error with Retry.

### Requirement: Notification settings page

The admin user menu gains **Notification settings** → `/admin/account/notifications` (and `/en/...`), for any admin, own settings only, no permission key. It explains "Your admin inbox always shows every notification you have access to." and shows one card per registered external channel:

- **Telegram, connected:** a switch "Send my notifications to Telegram"; off mutes delivery and keeps the subscription.
- **Telegram, not connected:** "Not connected" and "Open the bot to connect" (`t.me/<bot>?start=connect`).
- **Not configured in this shop:** "Not available in this shop", disabled.
- **Degraded:** "Temporarily unavailable since {time}. Your inbox still has everything."

Below the cards, a **Message language** select (فارسی / English, default فارسی) used by every external channel. Saving is audited (`admin_notification_preference.update`).

## API contract

| Endpoint | Who | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/notifications?tab=&type=&page=&limit=` (`tab`: `unread`, `all`, `open`, `read`) | any admin | Items `{ id, type, tokens, link, createdAt, resolvedAt, read }` |
| `POST /api/v1/admin/notifications/{id}/read` | any admin | Mark read |
| `DELETE /api/v1/admin/notifications/{id}/read` | any admin | Mark unread |
| `POST /api/v1/admin/notifications/read-all` | any admin | `{ before }` |
| `GET /api/v1/admin/account/notification-settings` | any admin | Each registered channel `{ key, availability, connected, enabled }` and `locale` |
| `PUT /api/v1/admin/account/notification-settings` | any admin | `{ channels: { telegram: boolean }, locale }` |
| `GET /api/v1/admin/nav-counts` | any admin | `inboxUnread` plus permitted queue counts (`.specs/admin-shell/spec.md`) |

All `private, no-store`, own state only; read-state calls are not audited; an item the admin may not see answers `404`.

## Data and code notes

`notifications` gains `tokens text[]` (at most 3, non-personal) written by `recordNotificationEvent`. New tables `admin_notification_channel_preferences` and `notification_channel_health`.

## Out of scope

Per-type preferences; managing other admins' settings or subscriptions; admin SMS or email channels; Dashboard counts.

## Verification and acceptance

`.specs/orders-effort/plan.md`, matrix rows N1–N14.

## Assumptions and open items

All copy is draft and unapproved; the bell placement and the Popover's 10 items are inferred.
