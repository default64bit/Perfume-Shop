# ADR-0034: Admin PWA per locale, browser Web Push as a channel, and a polled live inbox

- **Status:** Accepted
- **Date:** 2026-11-07
- **Deciders:** Product owner (wayfinder map GitHub #422)
- **Related:** ADR-0022 (notification delivery), ADR-0023/0025 (rendering and CSP), ADR-0026 (request origin), `.specs/notifications/spec.md`, `.specs/admin-notifications/spec.md`, `.specs/admin-shell/spec.md`

## Context

Admins hear about new work through the in-app inbox (refreshed only on load, focus and navigation) and an opt-in Telegram Bot. Telegram is DNS-poisoned from the Iran-hosted VPS and needs a proxy; admins asked for alerts that reach them in the browser they already use, mostly desktop Chrome on Windows or Linux, with no reload for new orders. Every channel had to be reachable from Iran's network and free.

Measured on 2026-11-07 (#424): the production VPS reaches the FCM, Mozilla and Apple push services with VAPID-signed requests in under a second, with genuine DNS and no proxy; Linux desktop Chrome in Iran shows pushes within a second with the admin tab closed, with or without a VPN. With every Chrome window closed, Linux Chrome stops, and a held push appears when Chrome starts again. Research (#423, #425) found Web Push free without any Google/Firebase or Apple account, and that manifest and service-worker scopes are single path prefixes, while the admin lives at both `/admin` (fa) and `/en/admin` (en).

## Decision

1. **Live inbox by short polling.** The admin polls `GET /api/v1/admin/nav-counts` every 20 seconds while the tab is visible; a `newest` cursor tells the client when to fetch new items and alert (toast, bell, a Web Audio chime). No SSE, WebSocket or long polling, and no server-side fan-out to open tabs.
2. **Browser Web Push is an `AdminNotificationChannel`** (`push`) beside Telegram, sent directly from the notification worker with VAPID (`web-push`). The channel contract's single `addressFor` becomes `addressesFor[]`, and push fans out **one outbox row per browser subscription**. Subscriptions **outlive sessions** (admin sessions end after 30 minutes idle); an explicit sign-out removes that browser's subscription, and disabling or demoting an admin removes all of theirs.
3. **The admin is an installable app per locale**: one manifest and one service worker for `/admin` and another for `/en/admin`, served by Nitro routes behind the admin 404 gate. The worker has no `fetch` handler and uses no Cache Storage: it handles push, notification clicks and the app badge only. The storefront gets no manifest, worker or prompt.

## Consequences

- New work appears within about 20 seconds in an open admin, and immediately when a push arrives while the admin is focused. The cost is one cheap request per visible admin tab every 20 seconds.
- Admins get OS notifications with the admin closed, as long as the browser is running; offline browsers keep only the newest push per type (`Topic`, 12-hour TTL).
- Push depends on Google, Mozilla and Apple push services staying reachable from Iran. The channel has the existing breaker, probe and kill switch, and the inbox remains the source of truth.
- Push text sits in OS notification centres, including on shared computers; payloads carry only non-personal tokens, the same as Telegram.
- An admin who switches language inside an installed app leaves its scope; an admin using both locales could install two apps, but a browser holds only one push subscription.
- No admin page or API data is ever cached by a worker, so a stale or broken worker can only break push, never page loads.

## Alternatives considered

- **SSE or WebSocket:** rejected. Polling meets the "no reload" need for a few admins with no long-lived connections through Caddy and no Nitro experimental features.
- **One PWA scoped to `/`:** rejected because it captures storefront pages into the app and puts a worker on the storefront.
- **Moving the admin under one path for both locales:** rejected because it rewrites the localization contract (`/admin` ↔ `/en/admin`).
- **Iranian push services (Najva, Pushe), Iranian messengers (Bale, Eitaa), admin SMS, email, calendar feeds:** out of scope for v1 (cost, privacy, or no real-time value); Najva and Pushe are candidates for v2.
- **Tying push subscriptions to sessions:** rejected because pushes would stop half an hour after an admin walks away.
- **`@vite-pwa/nuxt`:** rejected because it builds one site-wide PWA with Workbox precaching and registers on every page.
