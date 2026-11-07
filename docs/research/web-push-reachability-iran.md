# Browser Web Push from an Iran VPS to admins' browsers in Iran

- **Ticket:** issue #423 (child of map #422). Feeds the reachability probe ticket #424.
- **Researched:** 2026-11-07. All URLs below were accessed on 2026-11-07 unless a different date is given.
- **Question:** can our Iran-hosted VPS (Hostiran, AS59441, Mashhad) **send** browser Web Push, and can admins' browsers in Iran (mostly desktop Chrome) **receive** it, for free?
- **Scope:** facts and sources only. Nothing here is a decision.

## How to read this

- **[primary]** Taken from the owner of the fact: an RFC, the browser's own source code, the push-service operator's docs, or the library's published package.
- **[ooni]** OONI measurements made inside Iran (`api.ooni.io` aggregation API), 2026-08-01 to 2026-11-07. These capture government filtering on consumer ISPs, not our datacenter.
- **[iran-ws]** Measured by this research on 2026-11-07 ~13:30 UTC from a developer workstation **inside Iran with no VPN** (Cloudflare trace `loc=IR`, `colo=FRA`; no proxy variables set; ISP/ASN not recorded). One observation from one network. **This is not the VPS**, and it is a point-in-time check, not a long-running delivery test.
- **[community]** Third-party write-ups and papers. Plausible, not authoritative.
- **[gap]** Could not be established. The probe (#424) must answer it.

Side observation: from the same Iranian workstation, Google's developer sites (`firebase.google.com`, `firebase.google.cn`, `developer.chrome.com`, `developer.android.com`, `web.dev`) all returned **HTTP 403**. Google geo-blocks its developer documentation for Iranian IPs. The Firebase pages below were therefore read from Wayback Machine snapshots (dates given).

## Short answer

| Question | Answer | Confidence |
|---|---|---|
| Is Web Push free? | **Yes.** VAPID Web Push needs no account, project, or payment with Google, Mozilla, or Apple. Google: "There's no cost to using Cloud Messaging." Apple: no Developer Program membership needed. | Verified [primary] |
| Do we need a Firebase project (which Iranians cannot use)? | **No.** Chrome VAPID subscriptions need no Google or Firebase project. The server signs with its own P-256 key (RFC 8292). | Verified [primary] |
| Do the push services refuse requests from Iranian IPs? | **No sign of it at the HTTP layer.** From an Iranian IP, a correctly VAPID-signed push to a fake subscription got the expected "subscription not found" answer from FCM (410), Mozilla (404), and Apple (400 `BadWebPushToken`). Auth was accepted in each case, with no geo-403. | Observed [iran-ws], not on the VPS [gap] |
| Does Iran filter `fcm.googleapis.com`? | **Not on consumer networks.** OONI: 492 of 499 measurements OK (5 anomalies, 0 confirmed blocks) across TCI, MCI, Irancell, Respina, Shatel and others. | [ooni] |
| Can the Chrome browser in Iran hold its push connection (`mtalk.google.com:5228`)? | **The TLS handshake works** on ports 5228, 5229, 5230 and 443, and Chrome's registration host `android.clients.google.com` answers. Whether a long-lived connection survives (idle timeouts, resets, throttling) for hours is **unknown**. | Partly observed [iran-ws]; durability [gap] |
| Is Chrome push delivery in Iran reliable, with or without a VPN? | **No credible report found** either way. One 2025 PoPETs paper says in a single sentence that FCM/APNs are "not present by default (e.g. in Iran)". It gives no measurement. Live probes from Iran contradict it for the HTTP endpoints. | [gap] |
| Library and proxy support | **`web-push` 4.0.0** (released 2026-11-06, maintained, ESM-only, ~13M downloads/week) accepts a per-request `agent` that must be an `https.Agent` instance. It also accepts a `proxy` (it builds an `https-proxy-agent`). The Telegram-style `new https.Agent({ proxyEnv: { HTTPS_PROXY } })` passes its type check. | Verified from source [primary] |

## 1. Which push service each target browser uses

The browser, not the site, picks the push service. The server POSTs to whatever `endpoint` URL the subscription contains.

| Browser | Push service | Server POST endpoint (VPS → service) | Browser's own connection (admin device → service) | Source |
|---|---|---|---|---|
| **Chrome desktop** (Windows, Linux, macOS) | Google FCM (Chrome's built-in GCM client) | `https://fcm.googleapis.com/wp/<token>` (VAPID subscriptions); older form `https://fcm.googleapis.com/fcm/send/<token>` | MCS connection to `mtalk.google.com` port **5228**, fallback **443**. Check-in and registration via `https://android.clients.google.com/checkin` and `/c2dm/register3` | [primary] Chromium `components/push_messaging/push_messaging_constants.cc`, `google_apis/gcm/engine/gservices_settings.cc` |
| **Chrome Android** | Google FCM through Google Play services | Same `fcm.googleapis.com` endpoints | Device-wide FCM connection: TCP 5228, 5229, 5230 and 443 to `mtalk.google.com` and its variants (full list in §6) | [primary] Firebase "Configure your Network for FCM" (Wayback 2026-07-02) |
| **Firefox** (desktop) | Mozilla Autopush | `https://updates.push.services.mozilla.com/wpush/...` | WebSocket `wss://push.services.mozilla.com/` | [primary] Autopush docs |
| **Firefox Android** | Mozilla Autopush, bridged to FCM | Same Mozilla endpoint. Bridged payloads may be limited to **2744 bytes** | Device FCM connection, as for Chrome Android | [primary] Autopush HTTP API docs |
| **Safari macOS 13+ / iOS and iPadOS 16.4+ Home Screen web apps** | Apple Push Notification service (APNs) | `https://web.push.apple.com/...`. Apple says to allow `https://*.push.apple.com` | Device APNs connection: TCP **5223** (also 443), Apple's `17.0.0.0/8` block | [primary] Apple developer docs, WebKit blog, Apple Support 102266 |
| **Chrome on iOS** | APNs, only for a web app added to the Home Screen (iOS 16.4+ lets third-party browsers add web apps to the Home Screen). Regular tabs get no push. | As Safari | As Safari | [primary] WebKit blog 13878 |

Not researched: Microsoft Edge (believed to use Windows Push Notification Services, `*.notify.windows.com`), Brave and Opera. The admins use Chrome.

Facts about Chrome that limit delivery:

- Chrome requires `applicationServerKey` (VAPID) and `userVisibleOnly: true`, or `subscribe()` rejects. Every push must show a notification. [primary] MDN `PushManager.subscribe`.
- Safari does the same and **revokes** push permission if a push is not shown at once. [primary] Apple docs.
- Desktop delivery needs the **browser process running**. Windows may be closed, but the browser must still run in the background. A push sent while Chrome is not running waits at the push service for up to its TTL. [community/Google author] web-push-book FAQ (Matt Gaunt, Chrome team); [primary] RFC 8030 TTL semantics. Chromium compiles background mode on Windows, macOS and Linux (`enable_background_mode = !is_android && !is_chromeos`), but whether it is on by default per platform was not verified [gap].
- Since October 2025, Chrome auto-revokes notification permission for sites with "very low user engagement and a high volume of notifications". It says "This feature does not revoke notifications for any installed web apps." [primary] Google blog, 2025-10-10. This matters for an admin PWA that is not installed.

## 2. Account, project, sanctions and geo-blocks

- **VAPID needs no prior registration.** RFC 8292: the application server makes its own ES256 (P-256) key pair, sends `Authorization: vapid t=<JWT>, k=<public key>`, and the JWT carries `aud` (the push service origin), `exp` (at most 24 h ahead) and an optional `sub` (`mailto:` or `https:` contact). [primary] RFC 8292.
- **Chrome + VAPID needs no Google or Firebase project.** "Chrome and Application Sever Keys **do not** need any kind of project to be set up with Google or Firebase." [community/Google author] web-push-book FAQ. The `web-push` source agrees: it adds a GCM API key header only if one is configured (`isFCM && currentGCMAPIKey`). Otherwise it sends only the VAPID header. [primary] `web-push` 4.0.0 `src/web-push-lib.js`.
- **Apple:** "You don't need to join the Apple Developer Program to send web push notifications." [primary] Apple developer docs; WebKit blog.
- **Mozilla:** "The VAPID key is optional" for Autopush. [primary] Autopush HTTP API docs.
- **Google's sanctions posture:** Google restricts its **business** services (Workspace, Cloud) in Crimea, Cuba, the DPR/LPR regions, Iran, North Korea and Syria. Some services may be available for personal use. [primary, via search summary; the page itself returns 403 from Iran] Google Workspace availability page. Firebase or Google Cloud **projects** are therefore not an option for an Iranian operator. VAPID Web Push does not use one.
- **Observed vendor behaviour toward Iranian IPs** [iran-ws]: Google returns **403 for its developer documentation sites**. But the FCM Web Push endpoint processed requests normally: a request with no auth got `401 Authorization header must be specified`, a bad key got `403 VAPID public key must be on the P-256 curve`, and a valid VAPID JWT to a fake token got `410 push subscription has unsubscribed or expired`. Apple answered `BadVapidPublicKey`, then `BadWebPushToken`. Mozilla answered `404`. **No push service showed a sanctions geo-block on its push API.**
- **Iranian-side filtering:** OONI shows `fcm.googleapis.com` OK in 492 of 499 measurements (5 anomalies, 2 failures, 0 confirmed). By network: Respina AS42337 244/245, TCI AS58224 99/104, AS206065 51/51, Shatel AS31549 22/22, MCI AS197207 21/21, Irancell AS44244 14/14. `www.google.com` was 509/524 OK and `play.google.com` 464/482 (1 confirmed block). OONI has **no** measurements for `mtalk.google.com`, `android.clients.google.com`, the Mozilla push hosts or `web.push.apple.com`. These are not in the test lists. [ooni]
- **The one negative claim found:** the CenPush paper (PoPETs 2025, Sharma et al.) says in one sentence that "the popular notification providers such as Google FCM and APNS are not present by default (e.g. in Iran)". It blames the provider's own decision ("due to sanctions and other regulations"), not the censor. It gives no measurement, date or citation, and it is about native app push for circumvention tools. The live checks above contradict it for the Web Push HTTP endpoints. A plausible reading is that Iranian developers cannot create Firebase projects or ship Play-distributed apps. That reading is not verified. [community]
- **National shutdowns:** during Iran's 2026 international shutdowns (dates in `docs/research/iran-vps-reachability.md` on branch `research/iran-vps-reachability`), no foreign push service would be reachable from either side. The push service keeps a message until its TTL (below) and delivers it on reconnect. [primary] RFC 8030; FCM docs.

## 3. Reliability of Chrome push inside Iran, with and without a VPN

- **No credible primary or measurement report was found** on Chrome Web Push delivery rates in Iran, with or without a VPN. English and Persian searches turned up only generic troubleshooting pages. [gap]
- Known facts that bear on it:
  - The browser's channel is a **long-lived TLS connection to `mtalk.google.com:5228`** (fallback 443). Google advises firewalls and NAT/SPI devices to allow "a 30 minute or longer timeout" for connections on ports 5228–5230. A middlebox that kills idle long-lived flows sooner would delay delivery until Chrome reconnects. [primary] Firebase network page. Whether Iranian ISPs or DPI do this is [gap].
  - China blocks `mtalk.google.com` by name. That shows a censor *can* target this one host without touching the rest of Google. [community] net4people/bbs #476.
  - **VPNs:** with a full-tunnel VPN, Chrome's `mtalk` connection goes through the VPN exit, and a VPN connect or disconnect drops it until Chrome reconnects. This is inference from how TCP works, not a measured Iranian result. [gap]
- **What the browser test must measure:** subscribe success on each admin network; time from send to notification shown, at several points over hours; and behaviour after sleep or wake, after network changes, and with a VPN on and off.

## 4. Cost and limits

| Item | Value | Source |
|---|---|---|
| Cost | Free for Google ("There's no cost to using Cloud Messaging"), Apple (no Developer Program needed) and Mozilla (public service, VAPID optional) | [primary] Firebase product page (Wayback 2026-10-23); Apple docs; Autopush docs |
| Payload size | Push services must accept bodies of at least **4096 bytes**. With `aes128gcm` that leaves at most **3993 bytes of plaintext**. Apple: `PayloadTooLarge` over 4 KB. Mozilla bridged (Firefox Android): about **2744 bytes**. FCM: 4096 bytes. | [primary] RFC 8030 §7.2, RFC 8291 §4, Apple docs, Autopush docs, FCM docs |
| TTL | Required header. The service may keep a message for less than requested. FCM: 0 to 2,419,200 s (28 days). Apple: up to 30 days. `web-push` defaults to 2,419,200 s. TTL 0 = deliver now or drop. | [primary] RFC 8030 §5.2, FCM docs (Wayback 2025-09-15), Apple docs, `web-push` source |
| Urgency | `very-low`, `low`, `normal` (default), `high` | [primary] RFC 8030 §5.3; Apple docs |
| Topic | At most 32 base64url characters. Replaces an outstanding message with the same topic. | [primary] RFC 8030 §5.4; Apple docs |
| Rate limits | The service may return 429 with `Retry-After`. Apple: no more than 100 unacknowledged HTTP/1.1 pipelined requests; HTTP/2 stream limit per `SETTINGS_MAX_CONCURRENT_STREAMS`; refresh the JWT at most once per hour. FCM publishes per-device limits only for native Android (240 messages/min, 5,000/h). **No published limit for the FCM VAPID Web Push endpoint.** | [primary] RFC 8030; Apple docs; FCM docs |
| Gone subscriptions | RFC: 404 for an expired subscription. **FCM returns 410** ("push subscription has unsubscribed or expired"). Apple: 410 for an expired token. | [primary] RFC 8030 §7.3; [iran-ws] FCM response; Apple docs |
| VAPID `sub` | Must be a real `mailto:` or `https:` URI. Apple rejects other subjects with `BadJwtToken`. `web-push` recently added a warning against `localhost` subjects. | [primary] Apple docs; `web-push` commit "docs: warn against localhost VAPID subjects (#988)" |

## 5. Node library: `web-push`

- **Version and maintenance:** latest **4.0.0, published 2026-11-06**. The previous release was 3.6.7 (2024-01-16). The repo `web-push-libs/web-push` is active (commits up to 2026-11-07), not archived, ~13.4M npm downloads in the week to 2026-11-06. [primary] npm registry, GitHub API.
- **4.0.0 changes:** **ESM-only** (`"type": "module"`, #961), class-based refactor (#966), CLI switched to `parseArgs` (#968), refreshed vulnerable dependencies (#999). `engines.node >= 16`. Dependencies: `jws`, `asn1.js`, `http_ece` 1.2.1, `https-proxy-agent` ^9.1.0. The README still shows `require('web-push')`. `@types/web-push` latest is 3.6.4 (typed for 3.x). [primary] npm registry, GitHub commits.
- **Transport:** `sendNotification()` uses `node:https` `request()`, not `fetch`. [primary] `src/web-push-lib.js`.
- **Per-request proxy support** [primary] `src/web-push-lib.js` 4.0.0:
  - `options.agent`: accepted only if `options.agent instanceof https.Agent`. Otherwise it logs a warning and ignores it. It is passed as `httpsOptions.agent`. The Telegram client's `new https.Agent({ keepAlive: true, proxyEnv: { HTTPS_PROXY: proxyUrl } })` (`server/notifications/telegram/client.ts`, Node ≥ 24.5) is an `https.Agent`, so **the same per-agent CONNECT-proxy pattern fits** with no global proxy variables. Not run end-to-end here [gap].
  - `options.proxy`: a string URI or an options object. The library then makes `new HttpsProxyAgent(proxy)` per request, and **`agent` is ignored** if `proxy` is set.
  - `options.timeout`: socket timeout in ms (the request is destroyed on timeout). Default: none.
  - `generateRequestDetails()` returns the endpoint, method, headers and encrypted body without sending. A caller can use its own transport, for example the existing `node:https` client.
- **Alternatives:** not evaluated. `web-push` is the reference Node library in the `web-push-libs` organisation.

## 6. Hosts and ports to probe (input to #424)

### From the VPS (sender): outbound HTTPS, TCP 443

| Host:port | Used for | Expected result from an unblocked network |
|---|---|---|
| `fcm.googleapis.com:443` | Chrome (all platforms), Chrome Android, Firefox Android bridge | Valid VAPID JWT POST to `/wp/<fake>` → **410**. No auth → 401. A 403 HTML page or 000 means blocked. |
| `updates.push.services.mozilla.com:443` | Firefox | Valid VAPID JWT POST to `/wpush/v2/<fake>` → **404** |
| `web.push.apple.com:443` (Apple says allow `*.push.apple.com`) | Safari macOS, iOS/iPadOS Home Screen web apps (incl. Chrome iOS) | Valid VAPID JWT POST to `/<fake>` → **400 `{"reason":"BadWebPushToken"}`** |
| (optional) `*.notify.windows.com:443` | Microsoft Edge | Not researched |

A plain GET `curl -sS -o /dev/null -w '%{http_code}'` against these returns 404/400/403 even when everything works. Only a **VAPID-signed POST** tells "reachable and accepted" apart from a vendor block. The throwaway-key script used for [iran-ws] is in the appendix. The VPS also needs working **DNS** for these names. Telegram is DNS-poisoned there, so compare the resolver's answer with the expected owners (Google `2001:4860::/32` / `216.239.x`, Fastly `151.101.x` for Mozilla, Apple `17.0.0.0/8`).

### From an admin's browser network (receiver)

| Host:port | Used by | Notes |
|---|---|---|
| `mtalk.google.com:5228` | Chrome desktop (main MCS port) | Chromium default `kDefaultMCSMainSecurePort = 5228` |
| `mtalk.google.com:443` | Chrome desktop (fallback) | `kDefaultMCSFallbackSecurePort = 443` |
| `mtalk.google.com:5229`, `:5230` | Android FCM (Chrome Android) | Firebase port list: 5228, 5229, 5230, 443 |
| `android.clients.google.com:443` | Chrome check-in (`/checkin`) and registration (`/c2dm/register3`) at subscribe time | [iran-ws]: POST `/c2dm/register3` → 200 `Error=INVALID_PARAMETERS` (reachable) |
| `mtalk4.google.com`, `alt1-mtalk.google.com` … `alt8-mtalk.google.com`, `android.apis.google.com`, `device-provisioning.googleapis.com`, `firebaseinstallations.googleapis.com` (443 / 5228–5230) | Android FCM (Chrome Android) | Firebase hostname allowlist, "pretty stable but we won't proactively notify you if it changes" |
| `push.services.mozilla.com:443` (WebSocket) | Firefox desktop | |
| `*.push.apple.com` TCP **5223**, fallback 443 (`17.0.0.0/8`) | iPhone/iPad (Chrome iOS or Safari Home Screen web app), Safari macOS | Apple Support 102266 |

The browser test should check more than TCP/TLS. It should run a **real subscribe → send → display** round trip in desktop Chrome on an admin network. It should also measure **send-to-display latency over several hours** to see whether long-lived `mtalk` connections survive Iranian middleboxes, with a VPN off and on.

### What the [iran-ws] check already saw (workstation in Iran, not the VPS)

| Check | Result |
|---|---|
| DNS for `mtalk.google.com`, `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `web.push.apple.com` | Resolved to Google, Fastly (`mozilla.map.fastly.net`) and Apple (`web-vs.push-apple.com.akadns.net`) addresses; no poisoning seen |
| TLS to `mtalk.google.com` on 5228 / 5229 / 5230 / 443 | Handshake and certificate check OK (connect 0.08–0.18 s); server then spoke non-HTTP (MCS), as expected |
| `android.clients.google.com` `/checkin`, `/c2dm/register3` | 400 / 200 `Error=INVALID_PARAMETERS`: reachable, not geo-blocked |
| VAPID POST to fake FCM `/wp/` and `/fcm/send/` tokens | 410 "push subscription has unsubscribed or expired" |
| VAPID POST to fake Mozilla token | 404 |
| VAPID POST to fake Apple token | 400 `BadWebPushToken` |
| `firebase.google.com`, `developer.chrome.com`, `developer.android.com`, `web.dev` | 403 (Google geo-block of developer sites) |

## 7. What could not be determined

- Whether **Hostiran AS59441** (datacenter) reaches the three push APIs. Expected yes, because consumer ISPs do and the national filter applies to both, but it is unmeasured. → #424 VPS probe.
- Whether Chrome's long-lived `mtalk.google.com:5228` connection **stays up** on admins' networks, and what the real delivery latency is. → #424 browser test.
- Chrome desktop **background-mode default** on Windows and Linux. This decides whether pushes arrive when every Chrome window is closed.
- Edge, Brave and Opera push hosts.
- Whether the PoPETs "not present by default in Iran" claim refers to anything that affects Web Push.

## Sources

Standards
- RFC 8030, Generic Event Delivery Using HTTP Push: https://www.rfc-editor.org/rfc/rfc8030.html
- RFC 8291, Message Encryption for Web Push: https://www.rfc-editor.org/rfc/rfc8291.html
- RFC 8292, VAPID: https://www.rfc-editor.org/rfc/rfc8292.html

Browser and push-service owners
- Chromium `components/push_messaging/push_messaging_constants.cc` (GitHub mirror `chromium/chromium`, main, read via the GitHub API)
- Chromium `google_apis/gcm/engine/gservices_settings.cc` (MCS host/ports, check-in and registration URLs)
- Chromium `chrome/common/features.gni` (`enable_background_mode`)
- Firebase, "Configure your Network for FCM" (Wayback snapshot 2026-07-02): https://web.archive.org/web/20260702231949/https://firebase.google.com/docs/cloud-messaging/network-configuration
- Firebase, "FCM message options / concept-options" (Wayback snapshot 2025-09-15): https://web.archive.org/web/20250915064044/https://firebase.google.com/docs/cloud-messaging/concept-options
- Firebase Cloud Messaging product page, pricing line (Wayback snapshot 2026-10-23): https://web.archive.org/web/20261023114934/https://firebase.google.com/products/cloud-messaging/
- Google blog, "Reducing notification overload…" (2025-10-10): https://blog.google/chromium/automatic-notification-permission/
- Google Workspace, countries or regions where Workspace is available: https://support.google.com/a/answer/2891389 (403 from Iran; content taken from a search summary)
- Mozilla Autopush docs: https://mozilla-services.github.io/autopush-rs/ and https://mozilla-services.github.io/autopush-rs/http.html
- Apple, "Sending web push notifications in web apps and browsers": https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers (read via its DocC JSON)
- WebKit blog, "Web Push for Web Apps on iOS and iPadOS": https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- Apple Support 102266, "If your Apple devices aren't getting Apple push notifications": https://support.apple.com/en-us/102266
- MDN, `PushManager.subscribe()`: https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe

Library
- `web-push` on npm (registry metadata, 4.0.0 tarball source): https://www.npmjs.com/package/web-push
- `web-push-libs/web-push` on GitHub (README, commits, `src/web-push-lib.js`): https://github.com/web-push-libs/web-push
- Matt Gaunt (Chrome team), Web Push Book FAQ: https://web-push-book.gauntface.com/faq/

Measurements and reports
- OONI aggregation API, `probe_cc=IR`, 2026-08-01 to 2026-11-07, domains `fcm.googleapis.com`, `www.google.com`, `play.google.com`, `mtalk.google.com` (no data), and others: https://api.ooni.io/api/v1/aggregation
- Sharma et al., "CenPush: Blocking-Resistant Control Channel Using Push Notifications", PoPETs 2025: https://petsymposium.org/popets/2025/popets-2025-0153.pdf
- net4people/bbs #476 (China blocking `mtalk.google.com`): https://github.com/net4people/bbs/issues/476
- Existing repo research: `docs/research/iran-vps-reachability.md` on branch `research/iran-vps-reachability` (#382)
- Telegram per-agent proxy in this repo: `server/notifications/telegram/client.ts`, ADR-0022, ADR-0019

## Appendix: the VAPID probe used for [iran-ws]

It needs Node ≥ 18 and has no dependencies. It makes a throwaway key, sends nothing to any real subscriber, and prints only status codes.

```js
// Sends an empty, VAPID-signed push to a non-existent subscription on each push service, with a throwaway key.
// Expected from an unblocked network: auth accepted, then a "subscription not found" style status (400/404/410).
import { generateKeyPairSync, sign } from "node:crypto";
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = publicKey.export({ format: "jwk" });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(aud) {
  const input = `${b64({ typ: "JWT", alg: "ES256" })}.${b64({ aud, exp: Math.floor(Date.now() / 1000) + 3600, sub: "mailto:probe@example.com" })}`;
  const sig = sign("sha256", Buffer.from(input), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${input}.${sig}`;
}
const targets = [
  "https://fcm.googleapis.com/wp/probe-nonexistent-token",
  "https://fcm.googleapis.com/fcm/send/probe-nonexistent-token",
  "https://updates.push.services.mozilla.com/wpush/v2/gAAAAABprobe",
  "https://web.push.apple.com/QProbeNonexistentToken",
];
for (const url of targets) {
  const { origin } = new URL(url);
  try {
    const res = await fetch(url, { method: "POST", headers: { TTL: "60", Authorization: `vapid t=${jwt(origin)}, k=${raw}` }, signal: AbortSignal.timeout(15000) });
    console.log(url, res.status, (await res.text()).slice(0, 160).replace(/\s+/g, " "));
  } catch (e) { console.log(url, "ERROR", e.cause?.code ?? e.name); }
}
```

Output on 2026-11-07 from the Iranian workstation (Node 22.23.2):

```
https://fcm.googleapis.com/wp/probe-nonexistent-token 410 push subscription has unsubscribed or expired.
https://fcm.googleapis.com/fcm/send/probe-nonexistent-token 410 push subscription has unsubscribed or expired.
https://updates.push.services.mozilla.com/wpush/v2/gAAAAABprobe 404
https://web.push.apple.com/QProbeNonexistentToken 400 {"reason":"BadWebPushToken"}
```
