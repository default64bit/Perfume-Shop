# telegram-bot

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Telegram bot**: how it receives updates, its proxy and configuration, the commands and the own-contact subscription, rebind and invalidation, the rendering and delivery of admin attention messages through the Telegram `AdminNotificationChannel`, error handling, audit and testing. Who receives what, preferences and channel health are owned by `.specs/notifications/spec.md`; the per-admin settings page by `.specs/admin-notifications/spec.md`; hosting facts by `docs/research/telegram-bot-facts.md` (branch `research/telegram-bot-facts`).

Source decisions: wayfinder map GitHub #213: Telegram Bot API and hosting facts (#215), Admin notification channels (#232), Telegram admin bot: subscription, messages and delivery (#230). Decision record: `.specs/decision-log.md` ("Checkout and Orders"); ADR-0022 (amended).

## Purpose

Give admins an optional, verified Telegram feed of the work waiting for them that keeps working from an Iran-hosted VPS and can never block the shop.

## Requirements

### Requirement: Updates by long polling in the worker

V1 MUST receive updates by **long polling only**, behind a small `TelegramUpdateSource` interface so a webhook source can be added later. Polling runs inside `notification-worker` as its own concurrent async loop and never blocks the 2 s outbox loop; `getUpdates` waits up to `NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS` (30). **One consumer per token** is guaranteed by a PostgreSQL advisory lock: a second worker instance does not poll. The offset stays in memory and handlers are idempotent per `update_id`. A loop crash or a Telegram outage is caught, logged, fed into the channel health record and retried with backoff; it never takes the worker down.

### Requirement: Telegram-only proxy

An optional HTTP(S) CONNECT proxy, `NUXT_TELEGRAM_PROXY_URL`, MUST be used **only for Bot API calls**, through `node:https` with `new https.Agent({ proxyEnv: { HTTPS_PROXY: <url> } })`. `engines.node` rises to `>=24.5.0 <25`. SOCKS is not supported: a `socks5://` value is a configuration error with a clear message. No `undici` or proxy package is added. The standard `HTTP(S)_PROXY` variables are not used, so Zarinpal and GlitchTip traffic is never proxied.

### Requirement: Configuration

Variables: `NUXT_TELEGRAM_BOT_TOKEN` (secret), `NUXT_TELEGRAM_BOT_USERNAME` (for the `t.me/<bot>` link), `NUXT_TELEGRAM_PROXY_URL` (optional, secret), `NUXT_TELEGRAM_API_BASE_URL` (default `https://api.telegram.org`; tests point it at a fake), `NUXT_TELEGRAM_TIMEOUT_MS` (10000), `NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS` (30), and the kill switch `NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED`. The unused `NUXT_TELEGRAM_WEBHOOK_SECRET` is removed. **The bot is optional everywhere, production included:** without a token the channel is `not_configured`. A bad setup (a token without a username, an unparsable or SOCKS proxy URL) is logged as a configuration error and the channel is treated as `not_configured`; it never stops the app, the worker or readiness. The token never appears in client bundles, URLs, logs or audit payloads.

### Requirement: Commands and subscription

- **`/start`** (optionally `?start=connect` from the settings page, which carries nothing secret): a greeting in the user's Telegram language (`fa` when `language_code` starts with `fa`, else `en`) and a one-button reply keyboard **Share my phone number** (`request_contact`).
- **On a shared contact**, the bot MUST require a private chat, `contact.user_id` present and equal to `from.id`, the phone normalizing to `+989…`, and a match with an **active admin** (an admin account, not disabled). Success creates the binding, removes the keyboard and replies "You'll get admin notifications here. Choose what you get in Notification settings." with the settings link. Any failure gets one **neutral** reply, "This number can't receive admin notifications here.", the same for a non-admin, unknown, disabled or mismatched number; a contact that is not the sender's own gets "Please share your own contact with the button."
- **`/stop`** ends the binding: "Notifications stopped. Send /start to connect again."
- **`/status`**: "Connected" or "Not connected", never a name or phone.
- **`/help`** lists the commands.
- Commands are registered with `setMyCommands` in `fa` and `en`. Group chats and other message types are ignored, apart from a help hint in private chats.

#### Scenario: Someone shares another person's contact

- **WHEN** a Telegram user shares a contact whose `user_id` differs from their own
- **THEN** no binding is created and the bot replies "Please share your own contact with the button."

#### Scenario: A shopper tries to subscribe

- **WHEN** a non-admin shares their own contact
- **THEN** no binding is created and the reply is the same neutral sentence an unknown number gets

### Requirement: Rate limits and privacy

Per Telegram user id: at most **5 contact submissions per hour** and **20 handled updates per minute** per chat; over the limit the bot replies "Too many attempts. Try again later." The counters live in the single polling loop's memory (a worker restart resets them). A failed match writes only a structured log line (a hashed Telegram user id and a category), never a phone, and no audit row.

### Requirement: Rebind and invalidation

One active binding per admin and per Telegram identity (existing unique indexes). An admin verifying again from another Telegram account invalidates the old binding (reason `rebound`), and the old chat gets "This chat was disconnected because notifications were connected to another Telegram account." A Telegram account already bound to a different admin has that binding invalidated first. The existing hooks (disable, demote, phone change) keep invalidating, and the chat gets a best-effort "Admin notifications stopped for this chat." These system messages go through the outbox as Telegram rows **without** `recipient_user_id`, exempt from preference checks.

### Requirement: Messages and delivery errors

Messages are HTML: a bold title line and one detail line from the **shared per-type copy** (the same i18n entries as the inbox), in the admin's message language, with link previews disabled and an inline **Open in admin** button to the public site URL plus the deep link (`/en/…` for English); the button is omitted when the site URL is localhost. Errors:

- **403** (blocked, kicked) or **400 chat not found** → permanent; the binding becomes `stopped` with reason `blocked_by_user` and an audit event by the system actor.
- **429** → transient; `DeliveryResult.retryAfterSeconds` carries `retry_after`, and the worker waits the longer of that and the normal backoff.
- **401** → credential failure; the channel breaker trips at once.
- **5xx and network errors** → transient.

The sender keeps at most 1 message per second per chat and 20 per second overall.

### Requirement: Audit

`telegram-binding.subscribe`, `telegram-binding.rebind`, `telegram-binding.stop` (by `/stop`, or the system actor when blocked), and the existing `telegram-binding.invalidate`. Payloads carry the admin id and the binding id as the safe Telegram reference; never the token, the contact payload or the phone.

## Out of scope

A webhook (needs a relay abroad); SOCKS proxies; live bot testing; managing other admins' subscriptions; admin SMS or email.

## Verification and acceptance

An in-process **fake Bot API server** reached through `NUXT_TELEGRAM_API_BASE_URL` (`getUpdates`, `sendMessage`, `getMe`, `setMyCommands`, scripted errors). Matrix rows T1–T12 in `.specs/orders-effort/plan.md`: the contact-verification matrix (own vs foreign contact, missing `user_id`, group chat, non-admin, disabled, phone formats), rebind and invalidation messages, `/stop` and `/status`, rate limits, 403 / 429 with `retry_after` / 401 breaker, the advisory-lock single consumer, and proxy agent construction with SOCKS rejected.

## Assumptions and open items

All bot copy is draft and unapproved; the in-memory rate counters are inferred (the repo has no shared limiter).
