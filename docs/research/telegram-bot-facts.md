# Telegram Bot API and hosting facts for the admin alert bot

- **Ticket:** issue #215 (child of map #213). Unblocks #230 (Telegram) and #231.
- **Researched:** 2026-10-24. Bot API version at the time: **10.3** (2026-08-24). Local Node.js used for the probe: v24.22.0 (bundled undici 7.29.1).
- **Question:** what does the Telegram admin bot depend on (updates, verification, formatting, limits, errors), and how can an Iran-hosted VPS reach `api.telegram.org` through an optional, Telegram-only outbound proxy?
- **Scope:** facts and trade-offs only. Nothing here is a decision.

## How to read this

- **[api]** Telegram Bot API reference, `core.telegram.org/bots/api`.
- **[tg]** Other first-party Telegram pages (`/bots/features`, `/bots/faq`, `/bots/webhooks`).
- **[node]** Node.js v24 docs. **[undici]** undici's own docs (`nodejs/undici` repository).
- **[repo]** This repository at `origin/develop` (`33b1009`).
- **[probe]** Observed locally on 2026-10-24 against a fake proxy on 127.0.0.1. Nothing was sent to Telegram.
- **[gap]** Not documented by the owner of the fact. Verify with a real bot before relying on it.
- **[owner]** Context the product owner gave (map #213, decision 9).

## 1. What the repo already has

- The `admin_telegram_bindings` table: `telegram_user_id` and `chat_id` are `bigint` (JS `number` mode), plus `phone_e164`, status `active | stopped | invalidated`, `ended_reason`, and partial unique indexes giving one active binding per admin and per Telegram identity. [repo] `server/database/schema/notifications.ts`, `shared/constants/database-enums.ts`
  - Storing these ids as a JS number is safe: User.id and Chat.id have "at most 52 significant bits". [api]
- `invalidateActiveForAdmin()` is the only binding repository function. Callers are disable, demote and phone change. All three are audited as `telegram-binding.invalidate`. [repo] `server/repositories/admin-telegram-bindings.repository.ts`, `server/services/account-access.service.ts`, `server/services/phone-change.service.ts`
- The outbox has a `telegram` channel. `TelegramSender.send({ eventKey, locale: Locale | null, chatId, tokens })` returns `DeliveryResult = { ok } | { ok: false, permanent, category }`. The worker always passes `disabledTelegramSender`, so every Telegram row fails permanently with `channel_not_configured`. [repo] `server/notifications/providers.ts`, `server/workers/notification-worker.ts`
- Outbox rules that apply to Telegram as well [repo] `server/notifications/outbox.ts`, `schema/notifications.ts`:
  - five attempts, with backoff of 60 s, 300 s, 900 s and 3600 s;
  - a 10 s send timeout through `Promise.race`, which does **not** abort the underlying request;
  - a 120 s lease;
  - the DB check `notification_outbox_token_limit` (at most **3 tokens**) applies to **every channel**, not only SMS.
- The worker is one synchronous loop that runs every `WORKER_POLL_MS` (default 2 s): heartbeat, then the expiry tick, then `processDue`, then the hourly purge. It reads `process.env` directly. It runs under `tsx`, not Nitro. [repo]
- Config [repo] `.env.example`, `compose.yaml`, `nuxt.config.ts`, `server/utils/runtime-config-schema.ts`:
  - `NUXT_TELEGRAM_BOT_TOKEN` and `NUXT_TELEGRAM_WEBHOOK_SECRET` exist in `.env.example`, `compose.yaml` (both `app` and `notification-worker`) and `runtimeConfig.telegram`.
  - Runtime validation does **not** check either value yet. The only production check that touches them is the generic placeholder pattern.
  - There is no proxy variable.
- Ingress and runtime [repo] `Caddyfile`, `compose.prod.yaml`, `Dockerfile`, `package.json`:
  - Caddy (`edge` profile) is the only public ingress, on 80/443 with Let's Encrypt.
  - The Compose `backend` network is an ordinary bridge with normal outbound access.
  - The Dockerfile uses the floating tag `node:24-bookworm-slim`.
  - `package.json` has `engines.node: ">=24.0.0 <25"`.
- The specs require [repo] `.specs/notifications/spec.md`, ADR-0022:
  - own-contact verification (`contact.user_id` equals the sender, and the normalized phone matches an active admin);
  - a neutral refusal that does not reveal which phones belong to admins;
  - a safe stop command;
  - one active binding per admin, with rebind needing fresh verification;
  - accepting only expected update types;
  - rate-limited subscription attempts;
  - webhook authentication "if used";
  - a token that never appears in logs, URLs or audit records;
  - permission-scoped fan-out.

## 2. Receiving updates: webhook or `getUpdates`

### Facts

- There are "two mutually exclusive ways of receiving updates": `getUpdates` long polling or an outgoing webhook. `getUpdates` "will not work if an outgoing webhook is set up". `deleteWebhook` switches back. [api]
- Telegram keeps unconfirmed updates for up to 24 hours. [api]
- `getUpdates` [api]:
  - An update is confirmed once `getUpdates` is called with an `offset` higher than its `update_id`. To avoid duplicates, "recalculate offset after each server response".
  - `limit` is 1–100 (default 100).
  - `timeout` is the long-poll timeout in seconds. The default 0 means short polling, which is "for testing purposes only".
  - `allowed_updates` filters update types. Leaving it out excludes `chat_member`, `message_reaction` and `message_reaction_count`.
- `setWebhook` [api, tg `/bots/webhooks`]:
  - It needs an **HTTPS** URL. Plain HTTP webhooks are impossible.
  - Ports: 443, 80, 88 or 8443 only.
  - TLS 1.2 or later. SNI routing is supported.
  - "IPv6 is currently not supported for webhooks."
  - Requests come from `149.154.160.0/20` and `91.108.4.0/22`, and "Our IP-range might change".
  - The certificate CN or SAN must match the domain, and the intermediate chain must be served.
  - A non-2xx response makes Telegram "repeat the request and give up after a reasonable amount of attempts".
  - `max_connections` is 1–100 (default 40). `drop_pending_updates` discards the backlog. `ip_address` pins the IP Telegram connects to.
- `getWebhookInfo` returns `url`, `pending_update_count`, `last_error_date`, `last_error_message`, `last_synchronization_error_date`, `max_connections` and `ip_address`. This is useful for a health or status surface. [api]
- Requests can use GET or POST, with a query string, form-urlencoded, multipart or **JSON** body. JSON works for everything except file uploads. [api]

### What the Iran hosting context changes

- A **forward proxy only helps outbound traffic.** Polling is entirely outbound: the server calls `api.telegram.org` and holds the request open. It therefore works through any HTTP(S) or SOCKS5 proxy, with no public endpoint needed. [api + node/undici, see §8]
- A **webhook needs Telegram's servers to open inbound HTTPS connections to the VPS** (from the IPv4 ranges above). An outbound proxy does nothing for that leg. Only the `setWebhook` call itself would go out through the proxy. [api, tg]
- Whether traffic from Telegram's IP ranges can reach an Iranian VPS reliably is **not documentable from primary sources**. The owner expects `api.telegram.org` to be filtered, and the reverse direction is likely unreliable too. [owner] [gap]
- Making a webhook work would need an extra hop outside Iran: a relay or reverse tunnel, or a Local Bot API server hosted abroad. That is new infrastructure. [tg: the Local Bot API server is documented as a way to "send the requests to your own server"]

### Trade-offs

| | Long polling (`getUpdates`) | Webhook (`setWebhook`) |
|---|---|---|
| Needs inbound from Telegram | No | Yes, IPv4, 443/80/88/8443, valid TLS (Caddy already provides TLS on 443) |
| Works behind an outbound-only proxy | Yes | Only with an extra relay outside Iran |
| Authentication of incoming updates | Not needed: the server pulls over TLS using its token | `secret_token` header check (§3) plus optional IP-range filtering |
| Process model | Exactly one long-running consumer per bot token. The worker's 2 s synchronous loop would need a separate concurrent loop, because a `getUpdates` call with `timeout=N` blocks for up to N seconds. The HTTP timeout must exceed N. | A Nitro route in `app`. No extra loop. |
| Duplicates | A crash after handling but before the next `offset` re-delivers the update, so handlers must be idempotent (for example, dedupe on `update_id` or keep the last offset in the DB) | Telegram retries non-2xx responses, so handlers must be idempotent in this case too |
| Two consumers | Running two pollers on one token is a conflict (commonly reported as HTTP 409) [gap: not in the API reference] | Not applicable |
| Latency | Near-instant with long polling | Instant |

## 3. `secret_token` (webhook mode only)

- `setWebhook.secret_token` is 1–256 characters from `A–Z a–z 0–9 _ -`. Telegram sends it "in a header `X-Telegram-Bot-Api-Secret-Token` in every webhook request", so the server can confirm "the webhook was set by you". [api]
- The repo already has `NUXT_TELEGRAM_WEBHOOK_SECRET`, but there is no format validation for it. [repo]
- [rec] If a webhook is ever used:
  - compare the header in constant time;
  - validate the 1–256 character set at startup;
  - do not put the bot token in the webhook path.
- With polling, the variable is unused.

## 4. Contact sharing, `/start` payloads and commands

### `request_contact`

- `KeyboardButton.request_contact`: "If True, the user's phone number will be sent as a contact when the button is pressed. Available in private chats only." [api]
- `ReplyKeyboardMarkup` [api]:
  - `one_time_keyboard` hides the keyboard after use;
  - `resize_keyboard`;
  - `is_persistent`;
  - `input_field_placeholder` (1–64 characters).
- `ReplyKeyboardRemove` removes the keyboard. [api]
- The shared contact arrives as `Message.contact`, a `Contact` object [api]:
  - `phone_number` and `first_name` are always present;
  - `last_name`, **`user_id` ("Contact's user identifier in Telegram", optional)** and `vcard` are optional.
- Facts behind the own-contact check:
  - `contact.user_id` is **optional**, so a missing value has to count as "not own contact".
  - A user can also send someone else's contact through the attachment menu. That contact carries the *other* person's `user_id`, which is exactly what the `user_id === message.from.id` check rejects. [api fields; reasoning]
- Also check `chat.type === "private"`. The possible values are `private`, `group`, `supergroup` and `channel`. [api]
- The format of `phone_number` (with or without a leading `+`) is **not specified**. Clients are commonly reported to send it without `+`. [gap]
  - [rec] Normalize with the existing `normalizeIranianMobile` (`shared/utils/phone.ts`, used by `phoneSchema`) before matching against `+989XXXXXXXXX`. Check that it accepts the `989…` form without `+`.

### `/start` deep links

- `https://t.me/<bot_username>?start=<parameter>` delivers `/start <parameter>` in the private chat. [tg `/bots/features`]
  - Allowed characters: `A–Z a–z 0–9 _ -`.
  - Maximum length: **64 characters**.
  - base64url is recommended for binary content.
  - `?startgroup=` adds the bot to a group instead.
- Users see a Start button the first time they open the bot. [tg]
- Possible use for #230 [rec, not a decision]: an authenticated admin page could show the admin a short-lived, single-use nonce link. That gives a second ownership factor, or an alternative "separate verified challenge" path the spec allows when contact sharing is unavailable. It needs the bot username, either from config or from `getMe`.

### Commands

- `BotCommand.command`: "1-32 characters. Can contain only lowercase English letters, digits and underscores." `description`: 1–256 characters. [api]
- `setMyCommands` [api]:
  - at most 100 commands;
  - an optional `scope` (7 scope types, including `BotCommandScopeAllPrivateChats` and `BotCommandScopeChat`);
  - an optional `language_code`, so commands can be localized as `fa`/`en`.
- `deleteMyCommands` exists. [api]
- The conventional global commands are `/start`, `/help` and `/settings`. [tg]
- Updates "will not contain any information about the scope of a command", so the backend must check every command itself. [tg]
- `/stop` is not reserved by Telegram. It is simply a command the bot implements to meet the spec's "safe stop/unsubscribe".
- In private chats a bot receives all messages, whatever its privacy mode. [tg]
- Keeping the bot out of groups is a BotFather setting, not something the API controls. [gap: BotFather docs]

## 5. Message formatting and URL buttons

- `sendMessage.text`: **1–4096 characters after entities parsing**. `parse_mode` is `HTML`, `MarkdownV2` or legacy `Markdown` ("retained for backward compatibility"). `entities` "can be specified instead of parse_mode". [api]
- **HTML** [api]:
  - Every `<`, `>` and `&` that is not part of a tag or entity must be escaped.
  - The only named entities are `&lt; &gt; &amp; &quot;`. All numeric entities are supported.
  - Only the documented tags work: `b/strong`, `i/em`, `u/ins`, `s/strike/del`, `tg-spoiler`, `a href`, `tg-emoji`, `code`, `pre` (with `language-*`) and `blockquote [expandable]`.
  - `<a href="tg://user?id=…">` mentions a user.
  - [rec] Escape `"` as `&quot;` inside `href` values.
- **MarkdownV2** [api]:
  - Outside code, these 18 characters must be escaped with `\`: `_ * [ ] ( ) ~ \` > # + - = | { } . !`
  - Inside `pre`/`code`, escape `` ` `` and `\`. Inside the `(...)` of a link, escape `)` and `\`.
  - Any character with code 1–126 may be escaped anywhere.
  - Practical consequence: Persian text with `.`, `-` or `!`, order numbers with `-`, and amounts are all escape-heavy in MarkdownV2. HTML needs only three escapes.
- `link_preview_options.is_disabled` turns link previews off. [api]
  - [rec] Turn previews off for admin deep links. Otherwise Telegram's servers fetch the URL to build a preview, and an authenticated admin URL gains nothing from that.
- `protect_content` blocks forwarding and saving. [api]
- **Inline URL buttons** [api]:
  - `InlineKeyboardButton.url` is an "HTTP or tg:// URL".
  - Exactly one type field must be set besides `text`, `icon_custom_emoji_id` and `style`.
  - The API documents **no host restriction** for `url`.
  - The only documented domain rule is for `LoginUrl`, which must be HTTPS on the domain linked with the bot. Login buttons are not needed: the spec says Telegram must not grant authorization.
- `http://localhost:3000/...` or IP-literal button URLs are commonly reported to be rejected (for example `BUTTON_URL_INVALID`). [gap]
  - Consequence for local and test: a production-shaped `NUXT_PUBLIC_SITE_URL` gives a valid button. A localhost one may make `sendMessage` fail with 400.
  - Options: omit the button, or put the link in the message text, when the site URL is not public HTTPS.
- The DB limits a Telegram outbox row to **3 tokens**, and the `tokens` array is the only per-row payload. Any message that needs more variables (event type, entity reference, short label, link) has to render them from the source entity at send time, or the check has to become channel-specific. [repo]

## 6. Rate limits and errors

- Limits [tg FAQ]:
  - Per chat: "avoid sending more than one message per second".
  - Groups: 20 messages per minute.
  - Broadcast: "about 30 messages per second". Paid broadcasts in BotFather allow up to 1000/s.
  - "We may allow short bursts … but eventually you'll begin receiving 429 errors."
- Failed responses carry `ok: false`, `description` and `error_code`. The docs say "its contents are subject to change". Some responses add `parameters: ResponseParameters` [api]:
  - `retry_after` is "the number of seconds left to wait before the request can be repeated", sent when flood control is exceeded;
  - `migrate_to_chat_id` applies to groups only.
- The specific `description` strings are **not documented**: `Forbidden: bot was blocked by the user` (403), `bot can't initiate conversation with a user` (403), `chat not found` (400), `Unauthorized` (401) and the 409 polling conflict. Classify by HTTP status and `error_code`. Do not match on text. [gap]
- How this maps onto the existing worker [repo + reasoning]:

| Response | Retry? | Worker today | Note |
|---|---|---|---|
| 2xx `ok: true` | No | `delivered` | None |
| 429 with `retry_after` | Yes | Fixed backoff of at least 60 s, which is longer than typical `retry_after` values | `DeliveryResult` has no `retryAfter` field. Honoring the value exactly would need one. |
| 403 (blocked, deactivated or kicked) | No | It would burn 5 attempts unless mapped to `permanent` | Whether to also end the binding automatically (as a de facto stop) is a product choice. It is not specified. |
| 400 (bad markup, invalid button URL, chat not found) | No | Should be `permanent` | Do not persist `description`: it can echo content |
| 401 (bad or revoked token) | No for the row, but it is a configuration fault | Should be `permanent` | Every row fails. Worth a config-health signal. |
| 5xx, network, proxy tunnel failure, timeout | Yes | Transient | `Promise.race` does not abort the request. Use `AbortSignal.timeout`. |

- Fan-out size: admins are few, so the 30/s global limit is far away. The per-chat 1 message/s limit **can** be hit when a batch of up to 20 due rows goes to the same admin chat back to back (for example, several attention events in one second). 429 handling covers that, or per-chat spacing could prevent it. [tg + repo]
- Bots cannot message a user who has never started them. The bind flow always starts from the user, so this only affects stale chats. [tg: Start button; gap: exact error text]

## 7. Data and privacy facts that bear on #230

- With HTTPS through a CONNECT proxy, the proxy sees only `api.telegram.org:443`. The bot token in the request path stays inside TLS, unless the proxy intercepts TLS, which Node does not do by default. [node: "for plain HTTP requests, or when TLS is terminated or intercepted by the proxy, it can also observe request and response contents"]
- Proxy credentials in an `http://user:pass@proxy` URL go to the proxy in cleartext (`Proxy-Authorization: Basic`). An `https://` proxy URL encrypts that hop. [node] [probe: `Proxy-Authorization` header present]
- Node's own warning: built-in proxy support "is not an anonymity or traffic-hiding feature … Configure only proxies that are trusted and authorized for the deployment". [node]
- The proxy URL can hold credentials, so treat it as a secret: never log it, and name only the key in validation errors. That matches the existing pattern in `runtime-config-schema.ts`. [repo]

## 8. Outbound proxy support in Node 24 and the repo's packages

### Node 24 built-in (no dependency)

- **Built-in proxy support**, added in **v24.5.0**, Stability **1.1 (active development)** [node `http.html#built-in-proxy-support`]:
  - It covers `fetch()` and `http`/`https.request()`.
  - Proxy URLs may be **`http://` or `https://`**, with `user:pass@` authentication.
  - **SOCKS is not supported.**
- Three ways to enable it [node]:
  1. **Globally:** `NODE_USE_ENV_PROXY=1` or `--use-env-proxy`. This reads `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` (and their lowercase forms, which win).
  2. **Globally at runtime:** `http.setGlobalProxyFromEnv(proxyEnv?)` (added in **v24.14.0**). It replaces `http.globalAgent`, `https.globalAgent` **and the undici global dispatcher used by `fetch`**.
  3. **Per agent:** `new https.Agent({ proxyEnv: { HTTPS_PROXY: url } })`, passed to `https.request`. This is the only built-in way to scope a proxy to Telegram alone. **It does not apply to `fetch()`**, which has no `agent` option.
- `NO_PROXY` is a **deny list** (`*`, exact host, `.suffix`, `*.wildcard`, IP, IP range, `host:port`). You cannot write "proxy only `api.telegram.org`" except as `NO_PROXY` listing every other host, which is fragile. Both global modes would also proxy Zarinpal, GlitchTip and any other outbound `fetch`. [node]
- [probe] On v24.22.0, `new https.Agent({ proxyEnv: { HTTPS_PROXY: "http://u:p@127.0.0.1:PORT" } })` produced `CONNECT api.telegram.org:443` with a `Proxy-Authorization` header. When the proxy refused, the request failed with `ERR_PROXY_TUNNEL`. In the same process, global `fetch` with `HTTPS_PROXY` set but **no** `NODE_USE_ENV_PROXY` did **not** go through the proxy.
- Version floor: `engines.node` is `>=24.0.0`. The per-agent `proxyEnv` needs ≥24.5.0, and `setGlobalProxyFromEnv` needs ≥24.14.0. The Docker tag floats to the latest 24.x, but the declared floor would need raising to rely on either. [repo + node]

### undici (npm package)

- `ProxyAgent` [undici]:
  - Proxies over **HTTP or HTTPS**. HTTPS targets go through a **CONNECT tunnel**.
  - Authenticates with `token` (a pre-formatted `proxy-authorization`). `auth` is deprecated.
  - Options include `proxyTls`, `requestTls` and `headers`.
  - Current docs say `socks5:`/`socks:` URIs are handed to `Socks5ProxyAgent`.
- `Socks5ProxyAgent` [undici]:
  - Introduced in **v7.23.0**.
  - URL schemes `socks5://` or `socks://`, with optional `user:pass`.
  - **DNS is resolved by the proxy** (remote DNS), which helps where local DNS for Telegram is poisoned.
  - **Stability 1, Experimental.** It emits a one-time `ExperimentalWarning`.
- `EnvHttpProxyAgent` reads `http(s)_proxy`/`no_proxy`, can be overridden with `httpProxy`/`httpsProxy`/`noProxy`, and does not document SOCKS. [undici]
- Per-request scoping uses `fetch(url, { dispatcher })` from **undici's own `fetch`**. The docs' dispatcher examples always use undici's `fetch`. [undici]
  - undici 8 uses a new handler API. Node's built-in fetch keeps a "legacy handler contract" that `setGlobalDispatcher()` bridges through `Symbol.for('undici.globalDispatcher.1')`. Passing an npm-undici-8 dispatcher to Node 24's built-in `fetch` (bundled undici 7.x) per request is undocumented and should not be assumed to work. [undici] [gap]
- undici versions: 7.x ships in Node 24, and 8.x needs Node ≥22.19.0. [undici]

### What `package.json` already provides

- **Nothing declared provides a proxy-capable HTTP client.** `package.json` lists no `undici`, `socks-proxy-agent`, `https-proxy-agent`, `proxy-agent`, `grammy`, `telegraf` or `node-telegram-bot-api`. [repo]
- Transitive only, so not importable under AGENTS.md ("Do not import a package that is not declared in `package.json`"), and not resolvable under pnpm's strict layout anyway [repo `pnpm-lock.yaml`]:
  - `undici@8.12.2` comes in via `nuxt`;
  - `https-proxy-agent@7.0.6` comes in via `@mapbox/node-pre-gyp`;
  - `ofetch@1.5.1` (Nuxt's `$fetch`) wraps global `fetch`.
- So there are two paths:
  - **(a)** the Node built-in per-agent `proxyEnv` with `node:https`: zero dependencies, HTTP(S) proxies only;
  - **(b)** declaring `undici` (or a SOCKS agent package) explicitly, with a lockfile update, for SOCKS5.

### Options compared

| Option | Proxy kinds | Dependency | Telegram-only scope | Notes |
|---|---|---|---|---|
| A. `node:https` + `https.Agent({ proxyEnv })` | HTTP, HTTPS (CONNECT) | None | Yes | Needs Node ≥24.5. Stability 1.1. Means a small JSON-over-`https.request` client instead of `fetch`. Verified by probe. |
| B. `undici` dependency: `undici.fetch` + `ProxyAgent` / `Socks5ProxyAgent` | HTTP, HTTPS, SOCKS5 (remote DNS) | Add `undici` | Yes | SOCKS5 is experimental and warns. Keep undici's `fetch` and dispatcher together. |
| C. `NODE_USE_ENV_PROXY` / `setGlobalProxyFromEnv` | HTTP, HTTPS | None | **No**: proxies all outbound `fetch`/`http`, and `NO_PROXY` is a deny list | It would also send Zarinpal and GlitchTip through the proxy. `HTTP(S)_PROXY` in a container is also read by other tools (for example corepack and pnpm in `notification-worker`'s `corepack pnpm worker:start`). |
| D. Configurable API base URL (`https://<relay>/bot<token>/…`) pointing at a relay or Local Bot API server outside Iran | Not a proxy | None | Yes | The relay operator sees the token in the path. New infrastructure. Can sit alongside A or B. |
| E. Telegram SDK (grammY, Telegraf) | Through its own agent or fetch hooks | Add the SDK | Yes | Not researched in depth. The bot's surface is small (`getUpdates`, `sendMessage`, `setMyCommands`, maybe `getMe` and `deleteWebhook`). |

## 9. Proposed env-variable shape (proposal, not a decision)

These names stay in the existing `NUXT_TELEGRAM_*` namespace. The worker reads them from `process.env` and the app reads them through `runtimeConfig.telegram`. The standard `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` names are **deliberately avoided**, so that turning on `NODE_USE_ENV_PROXY`, or tools such as corepack, can never route non-Telegram traffic through the proxy (option C above).

```dotenv
# Telegram admin alerts. Blank token = Telegram channel disabled (rows fail permanently as channel_not_configured).
NUXT_TELEGRAM_BOT_TOKEN=
# Bot username (without @) for t.me deep links; optional if resolved with getMe at startup.
NUXT_TELEGRAM_BOT_USERNAME=
# How updates are received: polling (outbound only; works behind the proxy) | webhook (needs inbound HTTPS from Telegram).
NUXT_TELEGRAM_UPDATES_MODE=polling
# Webhook mode only: 1-256 chars of A-Z a-z 0-9 _ - ; sent back by Telegram in X-Telegram-Bot-Api-Secret-Token.
NUXT_TELEGRAM_WEBHOOK_SECRET=
# Optional outbound proxy for Telegram Bot API traffic ONLY. Blank = direct connection.
# Accepted schemes: http://, https:// (and socks5:// only if the chosen client supports it). May contain user:pass; secret.
NUXT_TELEGRAM_PROXY_URL=
# Optional override of https://api.telegram.org (relay or Local Bot API server). Must be https.
NUXT_TELEGRAM_API_BASE_URL=
# Per-request timeout for sends; the long-poll HTTP timeout must exceed the getUpdates timeout below.
NUXT_TELEGRAM_TIMEOUT_MS=10000
NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS=30
```

Validation facts and options for #230 [rec]:

- Check `NUXT_TELEGRAM_PROXY_URL` with a scheme allowlist. If the built-in client is used and `socks5://` is set, reject it with a clear message rather than ignoring it silently.
- Name only the key in error messages. Never echo the value.
- `NUXT_TELEGRAM_WEBHOOK_SECRET` should match `^[A-Za-z0-9_-]{1,256}$` when the mode is `webhook`.
- Whether a missing token in production is an error or a warning is a product choice. The spec calls Telegram opt-in for admins and says the bot "MUST" exist. ADR-0014's pattern so far: SMS is required in production, while backups and GlitchTip only warn.
- Compose would pass the new keys to whichever service talks to Telegram. Today both `app` and `notification-worker` receive the token.
- Keep proxy reachability out of readiness checks, in line with the GlitchTip and backup rule.

## 10. Things that could change #230

1. **Webhook mode is very likely unusable on an Iran-hosted VPS without an extra relay abroad.** Long polling through the proxy is the only purely outbound option. That puts a long-running `getUpdates` loop inside a process. The current worker loop is synchronous on a 2 s cadence, so it needs a concurrent loop, a separate process, or a short-timeout poll. It also means a single consumer per token.
2. **Node's built-in proxy cannot do SOCKS5, and cannot scope `fetch` per request.** Telegram-only scoping without a new dependency means `node:https` + `https.Agent({ proxyEnv })` (HTTP/HTTPS CONNECT only) and raising `engines.node` to ≥24.5.0. SOCKS5 needs `undici` (experimental `Socks5ProxyAgent`) or another agent package added explicitly. Which proxy kind the owner's network actually offers is unknown.
3. **The DB limits Telegram outbox rows to 3 tokens** (a channel-agnostic check). Richer admin messages must be rendered from the source entity at send time, or the constraint changed.
4. **`contact.user_id` is optional**, and `phone_number` formatting is unspecified. Both must be handled defensively.
5. **Error `description` strings are undocumented**, so classify by status. 403 handling (permanent, and possibly an automatic stop) is an open product choice. `DeliveryResult` cannot carry `retry_after` today.
6. **Localhost button URLs may be rejected** [gap], which matters for dev and test messages that carry admin links.

## Sources

- Telegram Bot API reference (v10.3): https://core.telegram.org/bots/api (sections: Making requests, Getting updates, getUpdates, setWebhook, WebhookInfo, User, Chat, Message, Contact, KeyboardButton, ReplyKeyboardMarkup, ReplyKeyboardRemove, InlineKeyboardButton, LoginUrl, ResponseParameters, Formatting options, sendMessage, LinkPreviewOptions, BotCommand, BotCommandScope, setMyCommands, deleteMyCommands, Using a Local Bot API Server)
- Telegram Bot features (deep linking, commands, privacy mode): https://core.telegram.org/bots/features
- Telegram Bots FAQ (rate limits, 429, webhook troubleshooting): https://core.telegram.org/bots/faq
- Telegram webhook guide (IP ranges, ports, TLS, IPv4 only): https://core.telegram.org/bots/webhooks
- Node.js v24 HTTP docs, "Built-in Proxy Support", `http.setGlobalProxyFromEnv`, `Agent` `proxyEnv`: https://nodejs.org/docs/latest-v24.x/api/http.html#built-in-proxy-support
- undici `ProxyAgent`: https://github.com/nodejs/undici/blob/main/docs/docs/api/ProxyAgent.md
- undici `Socks5ProxyAgent`: https://github.com/nodejs/undici/blob/main/docs/docs/api/Socks5ProxyAgent.md
- undici `EnvHttpProxyAgent`: https://github.com/nodejs/undici/blob/main/docs/docs/api/EnvHttpProxyAgent.md
- undici README (bundled versions per Node line, global dispatcher mirroring, when to use the module): https://github.com/nodejs/undici/blob/main/README.md
- Repo: `docs/adr/0022-notification-delivery-and-telegram-admin-alerts.md`, `.specs/notifications/spec.md`, `server/database/schema/notifications.ts`, `server/repositories/admin-telegram-bindings.repository.ts`, `server/notifications/outbox.ts`, `server/notifications/providers.ts`, `server/workers/notification-worker.ts`, `server/utils/runtime-config-schema.ts`, `nuxt.config.ts`, `.env.example`, `compose.yaml`, `compose.prod.yaml`, `Caddyfile`, `Dockerfile`, `package.json`, `pnpm-lock.yaml`
