# Admin-only, no-cache PWA with push and app badge in Nuxt 4

- **Ticket:** issue #425 (child of map #422). Blocks #426, #427, #428 and #431.
- **Researched:** 2026-11-07. URLs were read on that date.
- **Question:** how a Nuxt 4 app adds an installable admin PWA (manifest, install, a service worker for push, the Badging API) without caching admin pages or API data and without touching the storefront. The admin lives at `/admin/**` (fa, unprefixed) and `/en/admin/**` (en).
- **Scope:** facts, options and their consequences. Nothing here is a design decision.

## How to read this

- **[spec]** The W3C/WHATWG specification text (Service Workers, Web App Manifest, Push API, Badging, CSP3, HTML). The editor's drafts were downloaded and read in full where cited.
- **[mdn]** MDN Web Docs.
- **[vendor]** A browser vendor's own page: the WebKit blog, a W3C explainer written by the Chrome team, Chrome docs.
- **[chrome-docs via search]** `web.dev` and `developer.chrome.com` returned **HTTP 403** to this environment (Google blocks Iranian IPs). These facts come from search-engine summaries of those pages, not from reading the pages. Treat them as likely but re-check in a browser outside Iran before relying on version numbers.
- **[repo]** Read from this repository or from an installed package's source.
- **[gap]** Could not be established from a primary source.

## Summary

| Topic | Fact | Source |
|---|---|---|
| Service worker needed to install? | No. Chrome dropped the fetch-handler requirement for menu install (Chrome 108 Android, 112 desktop). Chrome desktop and Android also let users install **any** site. A `fetch` handler is still needed for Chrome's **automatic** install prompt. | [chrome-docs via search] "Revisiting Chrome's installability criteria"; [mdn] Making PWAs installable |
| Manifest needed for install (Chromium) | `name` or `short_name`; `icons` with a 192px and a 512px icon; `start_url`; `display` and/or `display_override`; `prefer_related_applications` absent or `false`; HTTPS. | [mdn] Making PWAs installable |
| iOS push | iOS/iPadOS 16.4+: only for a Home Screen web app whose manifest has `display` `standalone` or `fullscreen`. Permission only from a direct user interaction. Uses APNs (`*.push.apple.com`). | [vendor] WebKit blog 13878 |
| Badge platforms | Windows and macOS (installed from Chrome/Edge): shown. **Linux: API exists, badge not displayed.** Android Chrome: **not supported** (Android shows its own dot for unread notifications). iOS/iPadOS 16.4+: supported for Home Screen apps, and needs notification permission before a badge appears. | [mdn] Display a badge on the app icon; [vendor] WebKit blog 13878 |
| Badge from a push | Yes. `setAppBadge` exists on `WorkerNavigator`. From a service worker it badges **every installed app whose scope is inside the service worker's scope**. | [spec] Badging API; [vendor] w3c/badging explainer |
| Silent push (badge only) | Not possible. Chrome rejects `subscribe()` unless `userVisibleOnly: true`, and shows its own "site has been updated in the background" notification if the push handler does not show one. Safari revokes the subscription when the promise is broken. | [mdn] PushManager.subscribe; [vendor] WebKit "Meet Web Push"; community (Pushpad, web-push-book) |
| One manifest for both `/admin/` and `/en/admin/` | Only with `scope: "/"`, which puts the whole storefront in the app's scope. `scope_extensions` adds **other origins**, not extra paths. | [spec] Manifest "within scope"; [mdn] scope_extensions |
| One service worker for both | A registration has **one** scope, matched by string prefix. The only common prefix of `/admin/` and `/en/admin/` is `/`. | [spec] Service Workers |
| Push without controlling pages | Push and badge need a **registration**, not control of the page. Any same-origin page can register or subscribe a worker for a scope that does not contain the page. | [spec] Service Workers, Push API |
| CSP today | No `worker-src` or `manifest-src`, and no `default-src`. Worker requests fall back to `script-src`, where `'strict-dynamic'` allows non-parser-inserted requests such as `register()`. The manifest is unrestricted. | [repo] `server/utils/csp.ts`; [spec] CSP3 |
| Admin gate | Manifest fetches send no credentials in Chromium unless the link has `crossorigin="use-credentials"`. Service worker script fetches send same-origin cookies. Nitro serves `public/` files **before** `server/middleware`, so a file in `public/admin/` bypasses the 404 gate. | [mdn] Web app manifest; [spec] HTML; [repo] nitropack 2.13.4 |
| Updates | Update checks bypass the HTTP cache for the main script by default (`updateViaCache: "imports"`). A check runs on every in-scope navigation, even without a fetch handler. A failed update (for example a 404) keeps the existing worker. | [spec] Service Workers; [chrome-docs via search] "Fresher service workers" |
| `@vite-pwa/nuxt` | v1.1.1 (2026-02-06), declares `nuxt >=3.6.5`, depends on `@nuxt/kit ^3.9`. Its Nuxt 4 issue (#222) is open, but users and a maintainer report it works. It is built for one app-wide PWA: one manifest, one worker at the site root, and a client plugin that registers on **every** page. Default `generateSW` precaches with Workbox. | [repo] vite-pwa/nuxt source and releases |

## 1. Current setup that constrains the PWA [repo]

- **Routing.** `@nuxtjs/i18n` `prefix_except_default`: fa is unprefixed, en is under `/en/` (`nuxt.config.ts`). The admin dashboard is `app/pages/admin/index.vue`, served at `/admin` and `/en/admin` with **no trailing slash**. `isAdminAddress` (`shared/utils/admin-access.ts`) is `/^\/(en\/)?admin(\/|$)/i`.
- **Admin gate.** `server/middleware/30.admin-gate.ts` → `server/utils/admin-gate.ts`. Any admin address returns a plain `404` with `private, no-store` and `noindex` unless the request has a live session of an enabled account that holds a role. It never redirects and never returns 401 or 403.
- **Cache rules.** `shared/utils/route-rules.ts` (ADR-0023) makes `/admin/**` and `/en/admin/**` SSR with `cache: false`, `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`. All `/api/v1/**` responses are `private, no-store` unless allowlisted. `server/plugins/http-policy.ts` re-applies these on `beforeResponse`.
- **CSP.** `server/plugins/csp.ts` + `server/utils/csp.ts` (ADR-0025) add a hash-based CSP **only to `text/html` responses**. Directives: `base-uri`, `font-src`, `form-action`, `frame-ancestors`, `img-src`, `media-src`, `object-src`, `connect-src`, `script-src 'self' 'strict-dynamic' <hashes>`, `script-src-attr 'none'`, `style-src`, `style-src-attr`. There is **no `default-src`, `worker-src`, `child-src` or `manifest-src`**. `nuxt-security`'s own CSP is off.
- **Other `nuxt-security` 2.6.0 headers** (defaults, `node_modules/nuxt-security/dist/defaultConfig.mjs`): `Cross-Origin-Resource-Policy: same-origin`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless` (outside dev), and `Permissions-Policy` for camera, display-capture, fullscreen, geolocation and microphone. Notifications and push are not Permissions-Policy features in that list.
- **Caddy** (`Caddyfile`) only does `encode` and `reverse_proxy app:3000`. It sets no cache or security headers, so every header comes from the app.
- **No PWA module** in `package.json`. Nuxt 4.6.1 and Vite 8.3.4 are locked in `pnpm-lock.yaml`.
- **Static files come before middleware.** In nitropack 2.13.4 (`dist/rollup/index.mjs`), with `serveStatic` on (the node-server preset), the static-asset handler is `unshift`ed as the **first** middleware, ahead of `server/middleware/*`. A file in `public/` is served without passing the admin gate. Nuxt serves `public/` "at the root" and unmodified ([Nuxt docs: public/](https://nuxt.com/docs/4.x/directory-structure/public)).

## 2. Scope: covering `/admin/**` and `/en/admin/**` without the storefront

### 2.1 Rules that decide this

- **Manifest scope is a string-prefix match** [spec, Manifest "Navigation scope"]. A target is within scope if it is same-origin and its path starts with the scope path. The spec warns that `/prefix` matches `/prefix-of/…`, and advises: "use a scope ending in a `/`". The default scope is the `start_url` with its filename removed. If `start_url` is not within the declared `scope`, the scope falls back to that default.
- **Consequence for our URLs:** a scope of `/admin/` does **not** contain `/admin` (the dashboard). A scope of `/admin` with no slash contains `/admin`, `/admin/…`, and any other path starting with `/admin` (none exist in `app/pages` today).
- **Out-of-scope navigation in an app window** [spec]: the user agent SHOULD show prominent UI with the URL or origin. User agents "are no longer required or allowed to block off-scope navigations, or open them in a new top-level traversable". Chrome shows an "out of scope" bar with the URL [chrome-docs via search, Scope Extensions page]. So an fa app window that navigates to `/en/admin/…` keeps working, but shows that bar.
- **`scope_extensions` only adds other origins.** Its only `type` is `origin`, it needs a `/.well-known/web-app-origin-association` file on each extra origin, and MDN marks it experimental [mdn]. It cannot add a second path on the same origin.
- **App identity (`id`)** [spec]: it defaults to `start_url`. A manifest with the same `id` as an installed app "SHOULD be used as a signal that this manifest is a replacement" for that app. Two locale manifests with different `id`s (or different `start_url`s and no `id`) are two separate apps. If one browser installs both, they get two icons and two badges.
- **Manifest localisation** [spec]: `lang` and `dir` members exist. `name_localized`, `short_name_localized` and `icons_localized` also exist, but MDN marks `*_localized` experimental. Browser support was not checked [gap].
- **Service worker scope** [spec, Service Workers Update algorithm]: the default **max scope** is the script's own directory. A scope outside it is a `SecurityError`. A `Service-Worker-Allowed` response header on the script can widen the max scope, and it takes **one** path. The spec says the path restriction "is not considered a hard security boundary, as only origins are".
- **A registration has one scope.** Scope matching for clients is also a prefix match.
- **Push and badge do not need the page to be controlled.** `PushManager` lives on a `ServiceWorkerRegistration` [spec, Push API]. Push messages go to the registration's active worker. A page can `navigator.serviceWorker.register(script, { scope })` for any scope inside the max scope, including one that does not contain the page itself. One subscription per registration and per `applicationServerKey`.
- **Which app a badge lands on** [vendor, w3c/badging explainer, written by the Chrome team]:
  - From a document, it is the installed app whose scope contains the document. If several match, the most specific one.
  - From a service worker, it is **all installed apps whose scope is inside the worker's scope**.
  - So a worker scoped `/admin/` can badge an app scoped `/admin/` but **not** one scoped `/en/admin/`.

### 2.2 Options and what each implies

| Option | Storefront captured? | Admin coverage | Push / badge consequence | Notes |
|---|---|---|---|---|
| **A. Two manifests + two worker registrations (per locale).** fa manifest `scope: /admin` (or `/admin/`), en manifest `scope: /en/admin` (or `/en/admin/`). One script registered twice (e.g. a script whose directory is `/`, or `/admin/sw.js` with `Service-Worker-Allowed: /`), or one script per locale directory. | No | Each locale's pages are in scope of their own app | A browser that uses both locales has **two** registrations and **two** push subscriptions, so the server sends twice. Each worker badges only its own locale's app. | Two installable apps exist if an admin installs both. The `/admin` vs `/admin/` trailing-slash rule applies to each. |
| **B. One manifest and one worker with `scope: "/"`**, `start_url` under the admin. | **Yes** | Both locales | One subscription. The worker's badge reaches both locales' apps. | Every storefront page is in the app's scope: it renders in the admin app window with no out-of-scope bar. From Chrome 139 (Windows/Mac/Linux), in-scope link clicks open in the installed app by default [chrome-docs via search, "Navigation management into installed PWAs"], so storefront links clicked on that admin's computer could open in the admin app. The worker becomes the controller of storefront pages. Without a `fetch` listener their requests skip it, but **each storefront navigation still triggers an update check** of the worker script (§5). This conflicts with the map's "the storefront gets no service worker". |
| **C. One app for one locale + a narrow worker used from both.** For example a manifest and worker scoped `/admin`. The en admin page also calls `register(script, { scope: "/admin" })` and subscribes through that registration. | No | en admin pages open as out-of-scope (bar shown) inside the fa app window | One subscription per browser. The worker badges only the `/admin` app. An en-only admin who installs from `/en/admin` would install a different app (if an en manifest exists), which this worker cannot badge. | Push works from en pages because subscription needs no control. |
| **D. Re-route the admin to one locale-neutral path prefix.** | No | One scope | One subscription, one badge | Requires changing `@nuxtjs/i18n` routing for admin pages. Whether `prefix_except_default` can emit an unprefixed en admin path was **not verified** [gap]. |

Also relevant to every option:

- The installed app's `start_url` is an admin address. When the admin is signed out, launching the app shows the gate's **404** in the app window. That is the existing behaviour of `server/utils/admin-gate.ts`, not a PWA rule.
- `navigator.setAppBadge()` from a page applies to an app only if that page is within the app's scope. An fa page shown inside an en app window badges the fa app, if one is installed, not the window it is in.

## 3. Install criteria and manifest fields (2026)

- **Chromium (Chrome, Edge, Samsung)** [mdn, Making PWAs installable]: `name` or `short_name`; `icons` with **192px and 512px**; `start_url`; `display` and/or `display_override`; `prefer_related_applications` false or absent; served over HTTPS (localhost is exempt).
- **No service worker needed to install.** MDN: "While not a requirement for a PWA to be installable…". Chrome removed the requirement for a `fetch()` handler for install from the menu "since version 108 on mobile and 112 on Desktop". Chrome's **automatic install prompt** "still requires the presence of a fetch() handler" [chrome-docs via search, "Revisiting Chrome's installability criteria"].
- **Any site is installable** from Chrome desktop and Android, Safari desktop and Edge desktop, "whether or not it has a manifest file". The manifest controls promotion and customisation [mdn].
- **`beforeinstallprompt` is not supported on iOS** [mdn].
- **Maskable icons** [chrome-docs via search, web.dev "maskable icon"]:
  - `purpose: "maskable"`. The default purpose is `"any"`, and `"any maskable"` is allowed.
  - Keep the important content inside a centred circle with a radius of 40% of the width. "The outer 10% edge might be cropped on some platforms."
  - DevTools → Application → Manifest can preview the safe area.
- **`display`**: iOS needs `standalone` or `fullscreen` for push. Without it, Add to Home Screen saves only a bookmark [vendor, WebKit 13878].
- **`id`**: defaults to `start_url` [spec]. Set it explicitly if `start_url` might change later, because `id` is the app's identity across manifest updates.
- **Manifest fetch** [spec, HTML "Link type manifest"]:
  - Mode is `cors`. Credentials mode follows the `crossorigin` attribute. With no attribute the spec value is `same-origin`.
  - In practice, Chromium has long fetched manifests **without credentials** unless the link has `crossorigin="use-credentials"`. MDN says the attribute is needed "even if the manifest file is in the same origin as the current page" [mdn, Web app manifest; community Chromium threads].
  - The response must have a JSON MIME type (`application/manifest+json` is preferred).
  - The spec says it "is fetched and processed on every page load". Updates to `name`, `short_name` and `icons` are "security-sensitive" and may ask the user [spec, "Updating the manifest"].
- **iOS Home Screen** [mdn]: from iOS 16.4, Add to Home Screen also works from the Share menu in Chrome, Edge, Firefox and Orion, not only Safari.

## 4. Push and Badging

- **Subscribe** [spec + mdn]:
  - `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`. Chrome and Edge reject `userVisibleOnly: false`. `applicationServerKey` is the VAPID P-256 public key.
  - Call it from a user gesture. iOS requires that strictly ("in response to direct user interaction") [vendor].
  - HTTPS only, and the registration needs an active worker.
- **Every push must show a notification.**
  - Chrome shows its own "This site has been updated in the background" notification when the push handler's `waitUntil` promise settles without one (community sources: Pushpad, web-push-book FAQ; no Chrome page was read).
  - WebKit: "Violations of the `userVisibleOnly` promise will result in a push subscription being revoked" [vendor, Meet Web Push].
  - MDN: this "makes it impossible to subtly update the badge without displaying a notification" [mdn].
  - **Consequence:** a push sent only to clear or lower the badge (for example after an item is resolved) still needs a visible notification. Otherwise the badge has to be updated from an open admin page.
- **Badging** [spec Badging + mdn + vendor]:
  - API: `navigator.setAppBadge(n)` and `clearAppBadge()` in windows and workers. `setAppBadge()` with no argument shows a "flag"; `0` clears. The value is write-only (it cannot be read back).
  - The user agent may require the notifications permission. If it does and the permission is not granted, the call rejects with `NotAllowedError`.
  - Windows and macOS: displayed, with Chrome/Edge installs only. Chrome 81+ [chrome-docs via search].
  - **Linux: "badges are not displayed"** [mdn]. The admins' Linux machines get no badge.
  - **Android Chrome: not supported.** Android shows its own badge when an unread notification exists [mdn].
  - **iOS/iPadOS 16.4+:** works for Home Screen apps in the foreground and in push handlers. WebKit says this works "even before display permission is granted", but MDN says badges "will not appear until the application is granted notification permissions". Treat the badge as visible only after the permission is granted.
  - ChromeOS: the Chrome article (via search) said "in development". Not re-verified [gap].
  - From a worker, the badge applies to all installed apps whose scope is inside the worker's scope (§2.1).
- **Push service endpoints the server talks to**: Chrome → FCM; Safari/iOS → `*.push.apple.com` [vendor]; Firefox → Mozilla autopush. Whether these can be reached from the VPS and from admins' networks is a separate research ticket on the map. Nothing here tested it.
- **`notificationclick` → `clients.openWindow(url)`**: Chrome on Android and Windows may open the URL in an installed app's window [mdn]. Rejected without transient activation, which a notification click supplies. A WebKit bug reports iOS opening the app's root instead of the deep link (bug 263687) [community: WebKit Bugzilla].

## 5. Updates, rollout and stale workers [spec unless noted]

- **Byte-for-byte check.** An update installs a new worker only if the main script (or, for classic workers, an `importScripts` script) differs byte-for-byte. A new deploy that changes the worker file starts an install.
- **HTTP cache.**
  - The registration default `updateViaCache: "imports"` makes the main-script update fetch use cache mode `no-cache`.
  - The fetch is also `no-cache` whenever the registration is **stale**: more than 86,400 s since the last check.
  - Chrome made this the default in Chrome 68 and still recommends `Cache-Control: max-age=0` on the script for older browsers [chrome-docs via search, "Fresher service workers"].
  - The repo's `/admin/**` route rule already sends `private, no-store` if the script lives under that path.
- **When checks happen.**
  - Every **navigation** within the registration's scope triggers a Soft Update, also when the worker has **no fetch listener**. Handle Fetch runs Soft Update before returning "skip".
  - Functional events such as `push` trigger one when the registration is stale.
  - So under `scope: "/"`, every storefront navigation fetches the worker script (§2.2 B).
- **No fetch handler means no fetch interception.** With no `fetch` listener, "Should Skip Event" is true and requests go to the network. A stale or broken worker of this kind cannot break page loads or API calls. It can only break push handling, notification clicks and badge updates.
- **Script fetch rules.**
  - Same-origin mode, **credentials `same-origin`**, so the session cookie is sent.
  - `Service-Worker: script` request header.
  - **Redirects are an error.**
  - The response must have a JavaScript MIME type.
- **Failed update keeps the old worker.** If the update fetch fails, for example with a 404 because the admin gate saw no session, the job rejects. The registration is removed only when there is no existing worker ("If newestWorker is null…"). Implementations were not tested here [gap].
- **Activation.**
  - A new worker waits until no client uses the old one, unless it calls `skipWaiting()`.
  - `clients.claim()` takes control of open pages. That only matters for fetch interception, which this design does not use.
  - Push events go to the registration's active worker.
- **Removing a worker.**
  - (a) `registration.unregister()` from a page.
  - (b) Deploy a script that unregisters itself.
  - (c) `Clear-Site-Data: "storage"`, which unregisters service workers but **also clears all origin storage**, including the storefront's browser-local cart in `localStorage` [mdn].
- **`@vite-pwa/nuxt` periodic checks** fetch the worker URL with `cache: 'no-store'` on an interval and call `r.update()` [repo, `src/runtime/plugins/pwa.client.ts`]. A hand-written page can do the same, or rely on the navigation-triggered checks above.

## 6. CSP, same-origin and headers

- **`worker-src` fallback** [spec CSP3]:
  - The fallback list for `serviceworker`/`worker`/`sharedworker` requests is `worker-src` → `child-src` → `script-src` → `default-src`.
  - Our policy has only `script-src`, so `script-src` governs `register()`.
  - In the script-directive pre-request check, `serviceworker` is "script-like". When `'strict-dynamic'` is present, a request whose parser metadata is not `parser-inserted` is **Allowed**, and `register()` fetches are "not parser-inserted".
  - Under the spec, today's policy therefore allows registration, but via `'strict-dynamic'` rather than an explicit rule. An explicit `worker-src 'self'` uses a plain source-list match and removes the dependence on the `strict-dynamic` path.
  - Browser behaviour for this exact combination was not tested [gap]. The ADR-0025 CI already has a Playwright `securitypolicyviolation` listener that would catch a block.
- **`manifest-src`** falls back only to `default-src`. Our policy has neither, so manifests are unrestricted. Adding `manifest-src 'self'` would be a narrowing, not a requirement.
- **The worker's own CSP** comes from the **script response's** headers (policy container created from the fetch response). `csp.ts` only touches `text/html`, so a JS worker gets no CSP header from it.
- **Same-origin only.**
  - The worker script must be same-origin with the page. `register()` with another origin fails before any network fetch.
  - With `crossorigin="use-credentials"`, a same-origin manifest is fetched with cookies; the session cookie is `SameSite` same-site in any case.
  - `connect-src` does not govern the browser's own call to the push service during `subscribe()`. The page only POSTs the subscription to our own `/api/v1/…`, which is `'self'`.
- **CSRF**: `server/middleware/10.csrf.ts` checks `Origin` on state-changing `/api/v1` requests (ADR-0026). Requests from the admin page carry the site origin.
- **No-cache requirement** [repo + spec]:
  - A worker with **no `fetch` listener and no Cache Storage use** never stores or serves admin pages or API data. Push, `notificationclick` and the badge need neither.
  - The admin route rules (`private, no-store`) are unchanged by a worker.
  - Workbox's `generateSW` (the `vite-plugin-pwa` default) precaches build output and adds a `fetch` route by design. That is the opposite of this requirement, so with that module only `injectManifest` plus a hand-written worker fits (§7).
- **Gate interaction** [repo + spec]:
  - **Manifest:** Chromium omits credentials unless `crossorigin="use-credentials"`. A manifest served at an admin address without that attribute would get the gate's 404. With it, the session cookie is sent. If the admin is signed out when the browser re-fetches it, the fetch fails. What Chrome then does with an installed app's stored manifest was not verified [gap].
  - **Worker script:** sent with cookies (credentials `same-origin`). At an admin address it is gated. Signed out, updates fail and the old worker stays.
  - **Static files:** a file placed in `public/admin/...` is served by Nitro's static handler **before** the gate, so it is public. A server route (`server/routes/...`) or a handler behind the gate is needed to keep it gated. A worker or manifest **outside** an admin address (e.g. `/sw.js`) is public and shows the panel's name and icons to anyone.
- **Other headers**: `Cross-Origin-Embedder-Policy: credentialless` and `Cross-Origin-Resource-Policy: same-origin` from `nuxt-security` also apply to the worker script and icons. Same-origin notification icons are unaffected. Caddy adds no headers.

## 7. `@vite-pwa/nuxt` versus a hand-written worker

### `@vite-pwa/nuxt` [repo: vite-pwa/nuxt on GitHub]

- **Maintenance:**
  - Latest release **v1.1.1 (2026-02-06)**. Earlier: v1.1.0 (2025-11-27) and v1.0.7 (2025-10-18). Repo last pushed 2026-05-07, about 80 open issues.
  - `package.json` depends on `@nuxt/kit ^3.9.0` and `vite-plugin-pwa ^1.2.0`. `vite-plugin-pwa` v1.3.0 accepts Vite `^8`; its latest is v2.0.0 (2026-10-03).
  - `module.ts` declares `compatibility: { nuxt: '>=3.6.5' }`.
  - The README still says "Zero-config PWA Plugin for Nuxt 3".
- **Nuxt 4 status:**
  - No release note claims Nuxt 4 support. Issue #222 "Nuxt 4 friendly?" (2025-12-20) is open; users report it works and a maintainer points at the `>=3.6.5` compatibility range.
  - #204 (closed) fixed a Nuxt 4 `app/public` path bug.
  - #228 (open, 2026-05-28) reports PWA assets not served on Nuxt 4 with the **node-server** preset, which is our preset. The maintainer asked the reporter to retry on v1.1.1, and there is no resolution yet.
- **Shape:**
  - One `pwa` config, so **one** manifest and **one** worker.
  - Both are emitted as Nitro public assets at `${app.baseURL}<name>` with `maxAge: 0`. The optional `registerWebManifestInRouteRules` adds `Cache-Control: public, max-age=0, must-revalidate`.
  - A client plugin (`client.registerPlugin`, default on) calls `useRegisterSW({ immediate: true })` on **every page**, storefront included, unless it is turned off.
  - `<VitePwaManifest />` adds the manifest link and supports `useCredentials`.
- **Strategies:**
  - `generateSW` (default): a Workbox-generated worker with precache and runtime routes. This conflicts with no-cache.
  - `injectManifest`: you write the worker, and the plugin compiles it and injects the precache list at `self.__WB_MANIFEST`.
- **What it would cost here:**
  - A new dependency tree (Workbox build tooling).
  - Config to stop the app-wide registration and the precache.
  - Its static-asset serving puts the files outside the admin gate (§6).
  - It has no notion of two locale scopes.

### Hand-written worker + manifest

- A plain JS file served with a JavaScript MIME type: push, `notificationclick` and badge handlers, no `fetch` listener.
- Registered from admin pages only (an admin-layout client plugin or composable).
- The manifest(s) can be static JSON, or a server route that returns `application/manifest+json`. A server route can sit behind the admin gate, set `Service-Worker-Allowed`, and produce per-locale `name`/`lang`/`dir`.
- Costs:
  - Code to maintain.
  - Icons generated by hand (the separate Peyda-icon ticket).
  - No Workbox, so no offline support, which is excluded anyway.
- The service-worker, push and badge APIs used are all platform APIs (§4 and §5). No package is needed.

## 8. Sources

- Service Workers (W3C Editor's Draft): https://w3c.github.io/ServiceWorker/ (Update algorithm, Handle Fetch, Soft Update, "Path restriction", `Service-Worker-Allowed`)
- Web Application Manifest (W3C): https://w3c.github.io/manifest/ ("Navigation scope", `scope`, `id`, `*_localized`, "Updating the manifest")
- HTML Standard, Link type "manifest": https://html.spec.whatwg.org/multipage/links.html#link-type-manifest; "fetch a classic worker script": https://html.spec.whatwg.org/multipage/webappapis.html
- Push API: https://w3c.github.io/push-api/
- Badging API: https://w3c.github.io/badging/; explainer: https://github.com/w3c/badging/blob/main/explainer.md
- CSP Level 3: https://w3c.github.io/webappsec-csp/ (fallback lists, script-directive pre-request check, `worker-src`, `manifest-src`)
- MDN: Making PWAs installable https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable; Web app manifest https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest; scope_extensions https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/scope_extensions; Display a badge on the app icon https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Display_badge_on_app_icon; Badging API https://developer.mozilla.org/en-US/docs/Web/API/Badging_API; PushManager.subscribe https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe; Clients.openWindow https://developer.mozilla.org/en-US/docs/Web/API/Clients/openWindow; Clear-Site-Data https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Clear-Site-Data
- WebKit: Web Push for Web Apps on iOS and iPadOS https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/; Meet Web Push https://webkit.org/blog/12945/meet-web-push/
- Chrome (403 from here; via search summaries): https://developer.chrome.com/blog/update-install-criteria; https://developer.chrome.com/docs/capabilities/web-apis/badging-api; https://developer.chrome.com/blog/fresher-sw; https://developer.chrome.com/docs/capabilities/pwa-navigation-management; https://developer.chrome.com/docs/capabilities/scope-extensions; https://web.dev/articles/maskable-icon
- `@vite-pwa/nuxt`: https://github.com/vite-pwa/nuxt (releases, `package.json`, `src/module.ts`, `src/utils/module.ts`, `src/runtime/plugins/pwa.client.ts`, `src/runtime/components/VitePwaManifest.ts`, issues #204, #222, #228); `vite-plugin-pwa`: https://github.com/vite-pwa/vite-plugin-pwa (releases, peer ranges at v1.2.0/v1.3.0/v2.0.0)
- Nuxt `public/`: https://nuxt.com/docs/4.x/directory-structure/public
- Repo: `nuxt.config.ts`, `shared/utils/route-rules.ts`, `shared/utils/admin-access.ts`, `server/utils/admin-gate.ts`, `server/plugins/csp.ts`, `server/utils/csp.ts`, `server/plugins/http-policy.ts`, `Caddyfile`, `docs/adr/0023-…`, `docs/adr/0025-…`; `nuxt-security@2.6.0` `dist/defaultConfig.mjs`; `nitropack@2.13.4` `dist/rollup/index.mjs`

## 9. Open uncertainties

1. Chrome's exact behaviour when an installed app's manifest re-fetch fails (signed out → 404). Spec: the user agent "MAY" apply updates; failures are not specified. [gap]
2. Real-browser confirmation that `register()` passes under `script-src 'self' 'strict-dynamic' <hashes>` with no `worker-src`. The spec says it is allowed. [gap]
3. Whether a 404 on a worker update keeps the worker in Chrome, Firefox and Safari, as the spec says. [gap]
4. Chrome 139 navigation capturing: exactly which clicks are captured (same-tab vs new-tab, omnibox) and the per-app opt-out. This only matters for a `/`-scoped app. [chrome-docs via search]
5. `*_localized` manifest members' browser support. [gap]
6. Whether `@nuxtjs/i18n` 10 can serve the en admin under a locale-neutral prefix (option D). [gap]
7. `@vite-pwa/nuxt` on Nuxt 4 + node-server (issue #228) is unresolved.
8. Push-service reachability from Iran (VPS → FCM/APNs/Mozilla; admins' browsers → FCM) is outside this ticket. See the map's reachability research and probe.
