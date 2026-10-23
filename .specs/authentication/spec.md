# authentication

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Phone-number sign-in for guests becoming normal users or admins, with a short-lived SMS code, a swappable SMS provider, and a seeded admin. Sessions are managed by the server, use protected cookies, and are backed by revocable server-side session records so disablement/logout and expiration policies can be enforced. Password hashing from the earlier draft is withdrawn: sign-in is phone and OTP only.

## Requirements

### Requirement: Authenticated checkout

Initiating checkout — selecting an address and being redirected to payment — MUST require an authenticated session.

#### Scenario: Guest starts checkout

- **WHEN** a shopper without an authenticated session continues to checkout
- **THEN** checkout does not start until the shopper has an authenticated session; the global sign-in dialog opens with a `checkout` sign-in intent (see "Sign-in intent executes once after sign-in"), and the browser-local cart is untouched

### Requirement: Protected cookie sessions with revocable server-side records

Auth MUST use `nuxt-auth-utils` to issue and verify protected session cookies with `httpOnly`, `secure` on every HTTPS deployment, and `sameSite=lax` at minimum. The module and h3 mark the cookie `Secure` in every environment by default, which browsers such as Safari drop over plain `http://` in local development; therefore the `Secure` flag MUST be environment-dependent (`session.cookie.secure` from runtime config: on for staging and production, off only for local `http`). The cookie MUST contain only `{ secure: { token }, user: { id } }` (an opaque reference plus the user id), never authoritative roles, permissions, wallet values, or sensitive personal data. The module's own `/api/_auth/session` GET/DELETE routes MUST be neutralised (404, or the same handler as `GET /api/v1/auth/session`) so they can neither sign out nor leak anything; `auth.loadStrategy` is `'none'` and `sessionHeader` is `false`. A server-side session record MUST be persisted in PostgreSQL and checked on every authenticated request to enforce idle expiry, absolute expiry, revocation, user enabled status, and current authorization. This supports immediate session revocation and is intentionally distinct from relying on a sealed cookie alone. `nuxt-auth-utils` is declared in `package.json`. The dependency installation and lockfile are not verified in this documentation handoff; complete the frozen install and compatibility checks before implementation or release.

#### Scenario: Session cookie is issued

- **WHEN** a phone OTP is accepted and a session is created
- **THEN** the cookie is `httpOnly`, `Secure` on HTTPS deployments, and at least `sameSite=lax`, while the corresponding server-side session record is active

#### Scenario: Local development over plain HTTP

- **GIVEN** `APP_ENV=local` served over `http://localhost`
- **WHEN** a session is created
- **THEN** the cookie is issued without `Secure` so the browser keeps it, and staging/production configuration cannot disable `Secure`

### Requirement: Guest and authenticated accounts

There are two general kinds of visitor: guests and authenticated users. An authenticated user MUST be either a normal user or an admin.

#### Scenario: Visitor has no session

- **WHEN** a visitor has no authenticated session
- **THEN** the system treats that visitor as a guest

#### Scenario: Signed-in role

- **WHEN** an authenticated session exists
- **THEN** that account is either a normal user or an admin

### Requirement: One sign-in dialog for normal users and admins, with a `/sign-in` fallback page

Login and registration for normal users and admins MUST use the same component, the global `SignInDialog`, mounted once in the storefront `default` layout and opened only through `useSignInDialog().open({ intent? })` (header Login, mobile Login tab, footer Sign in, guest Favorite, review composition, checkout continue). The thin pages `/sign-in` and `/en/sign-in` render the same component inline as a card (see "The `/sign-in` page"). There is no separate admin login: an admin signs in through the same dialog, stays on the storefront, and is never redirected to the admin panel. The word "page" in earlier drafts ("shared sign-in page", "shared auth page") means this dialog/page pair. Where the dialog is hosted and triggered is specified in `.specs/storefront-shell/spec.md`; the states, input handling, intent and `/sign-in` behavior are specified here.

#### Scenario: Admin and normal user sign in

- **WHEN** a normal user or an admin signs in
- **THEN** both use the same dialog (or the same component on `/sign-in`), see the same states, and remain on the page they were on

#### Scenario: Dialog is opened while already signed in

- **GIVEN** the session read already reports a signed-in user (for example after signing in from another tab)
- **WHEN** `open({ intent })` is called
- **THEN** no dialog is shown and the intent, if any, executes immediately

#### Scenario: Dialog dismissal

- **WHEN** a visitor presses Esc or the close button, on any step
- **THEN** the dialog closes and any pending intent is discarded
- **AND WHEN** a visitor clicks outside the dialog
- **THEN** it closes only on the phone step and never on the code step, so a half-typed code is not lost

#### Scenario: Focus return

- **WHEN** the dialog closes by dismissal or success
- **THEN** focus returns to the element that opened it (the app records `document.activeElement` on open and restores it in `@close-auto-focus`, because Reka restores focus only for a `DialogTrigger`), or to where the executed intent lands

### Requirement: Admins can shop

An admin MUST be able to act as a normal user, including submitting orders.

#### Scenario: Admin places an order

- **WHEN** an admin submits an order through the shop
- **THEN** the order is accepted the same way as an order from a normal user

### Requirement: Admin panel is hidden from non-admins

A normal user or an unauthenticated visitor MUST NOT be able to access the admin panel. If either opens the admin panel address, the system MUST show the 404 error page.

#### Scenario: Normal user opens the admin address

- **WHEN** a normal user requests the admin panel address
- **THEN** the response is the 404 error page and the admin panel is not shown

#### Scenario: Guest opens the admin address

- **WHEN** an unauthenticated visitor requests the admin panel address
- **THEN** the response is the 404 error page and the admin panel is not shown

### Requirement: New phone numbers register as normal users

An unregistered phone number MUST become a normal user by completing OTP verification in the sign-in dialog (or `/sign-in` page); there is no separate registration step and no name field at sign-in. That registration MUST NOT make the account an admin. The user row is created in the same transaction that consumes the challenge and creates the session.

#### Scenario: Unknown phone completes registration

- **WHEN** someone verifies a correct code for a phone number that has no account
- **THEN** the system creates a normal user for that phone number with unset given/family names and signs them in

### Requirement: OTP attempts are limited to ten

A code MUST accept at most 10 attempts. After 10 failed attempts the code MUST be rejected and the user MUST request a new code. Resending the same code MUST NOT reset the attempt count.

#### Scenario: Tenth wrong code

- **WHEN** a user submits a wrong code for the tenth time for the current code
- **THEN** the code is rejected and the user must request a new code

#### Scenario: Correct code within the limit

- **WHEN** a user submits the correct code on an attempt at or before the tenth
- **THEN** the code is accepted

### Requirement: Phone OTP sign-in

Authentication for every user MUST be done with a phone number and a one-time numeric code sent through the provider-agnostic SMS service. The system MUST NOT use passwords. The code is exactly five digits, generated with a cryptographically secure random generator, and may start with zero. For v1, the active code MUST be stored as plaintext in the server-side OTP challenge record so the same active code can be resent within the valid window. This is an explicitly accepted v1 trade-off; the challenge record must be access-restricted and the code MUST be cleared when consumed, expired, or invalidated. OTP codes MUST never be written to application logs, audit events, error monitoring, notification outbox payloads, or client-readable session fields. SMS sending MUST use the internal provider-agnostic `SmsProvider` interface and a semantic event key for locale `fa` or `en`. An external provider adapter may map the event/locale to a provider-managed template and supply at most three token values; an in-house adapter may render the approved localized message content itself. Provider-specific details MUST stay behind the adapter. The SMS provider choice remains deferred, and production MUST fail configuration validation until a real adapter and required locale/event configuration are supplied.

#### Scenario: User signs in

- **WHEN** a user completes sign-in
- **THEN** they prove the phone number with an OTP delivered by the SMS service, and no password is requested or stored

### Requirement: OTP has five numeric digits and limited plaintext lifetime

The OTP MUST contain exactly five ASCII numeric digits; a leading zero is valid and MUST be preserved as part of the string. Generate it using a cryptographically secure random generator. For v1, store the active OTP code in plaintext only in its protected server-side challenge record while it is valid. Clear the stored value when it is consumed, expires, or is invalidated by replacement. The application MUST NOT log it or persist it in audit records, error telemetry, notification outbox/payloads, or client-readable session state. Do not display the real OTP in the production UI or provide a test-mode code autofill outside explicitly configured local/test mode.

#### Scenario: OTP has a leading zero

- **WHEN** the secure generator produces a value such as `01234`
- **THEN** the application sends and verifies the exact five-character string without dropping the leading zero

#### Scenario: OTP is consumed or expires

- **WHEN** an OTP is successfully consumed, expires, or is invalidated
- **THEN** its plaintext code is cleared from the active challenge record and cannot be reused

### Requirement: OTP expires after two minutes

The time allowed to enter the code MUST be 2 minutes. After that the code expires and the user MUST request a new code.

#### Scenario: Code is entered too late

- **WHEN** a user submits a code more than 2 minutes after it was issued
- **THEN** the code is rejected and the user must request a new code

### Requirement: Resend keeps the same code until expiry

A user MAY request the code again before 2 minutes have passed. Until the code expires, that request MUST send the same code again.

#### Scenario: User asks for the code again inside the window

- **WHEN** a user requests another SMS before the current code expires
- **THEN** the SMS contains the same code

### Requirement: SMS send interval is 30 seconds

A user MUST be able to request an SMS only every 30 seconds. A request sooner than 30 seconds after the previous send MUST NOT send another SMS.

#### Scenario: User requests a code too soon

- **WHEN** a user requests an SMS fewer than 30 seconds after the previous send
- **THEN** no SMS is sent

#### Scenario: User requests a code after the interval

- **WHEN** a user requests an SMS at least 30 seconds after the previous send and the current code is still valid
- **THEN** the same code is sent again

### Requirement: Normalize Iranian phone numbers before identity and throttling operations

The auth boundary MUST accept and validate Iranian mobile numbers entered in common local/international forms such as `09XXXXXXXXX`, `989XXXXXXXXX`, `+989XXXXXXXXX`, or `00989XXXXXXXXX`, allowing reasonable input whitespace/separators where unambiguous, then normalize them to canonical `+989XXXXXXXXX` form before storage, account lookup, uniqueness checks, or rate-limit accounting. Equivalent phone representations MUST resolve to the same account and the same rate-limit bucket. Non-Iranian phone numbers are out of v1 scope.

#### Scenario: Equivalent phone formats are submitted

- **WHEN** a valid Iranian mobile number is submitted in two supported textual formats
- **THEN** both normalize to the same canonical value and cannot create duplicate accounts or bypass OTP limits

### Requirement: OTP responses do not disclose account existence

The public OTP request response MUST NOT disclose whether the normalized phone number already has an account. An unregistered phone creates a normal user only after successful OTP verification. A phone number MUST never become an admin merely by completing public registration.

#### Scenario: Registered and unregistered phones request OTP

- **WHEN** either a registered or unregistered valid phone requests an OTP
- **THEN** the public response has the same general shape and does not reveal account registration status

### Requirement: Enforce additional OTP send limits by phone and IP

In addition to the 30-second resend interval and the two-minute OTP validity, the server MUST enforce rolling-window SMS-send limits: no more than 5 sends per normalized phone in any rolling 1-hour window and no more than 10 sends per normalized phone in any rolling 24-hour window; no more than 30 sends per source IP in any rolling 1-hour window and no more than 100 sends per source IP in any rolling 24-hour window. Every actual SMS send, including resend of the same active code, counts against these limits. CAPTCHA is not required for v1 initially.

A rate-limited request MUST NOT send an SMS. It MUST return a neutral, localized response and may include a retry-after value. Limits MUST NOT create permanent blocks; rolling counters expire naturally. Implementation MUST consider shared networks/NAT and MUST apply limits server-side, not only in the browser.

#### Scenario: Per-phone hourly limit is reached

- **WHEN** a phone has already caused 5 OTP SMS sends in the previous rolling hour
- **THEN** another request sends no SMS and returns a neutral rate-limit response

#### Scenario: Per-IP daily limit is reached

- **WHEN** a source IP has already caused 100 OTP SMS sends in the previous rolling 24 hours
- **THEN** another request sends no SMS and returns a neutral rate-limit response

### Requirement: Logout revokes the current server-side session

A successful logout (`POST /api/v1/auth/logout`, never `DELETE`) MUST revoke the current server-side session record (`revoked_at`, reason `logout`) and clear the browser cookie; it is idempotent and answers 204 even for a guest. Revocation MUST be enforced on the next request even if a copied cookie is presented. Signing out one session MUST NOT automatically sign out other sessions unless the user/account is separately disabled or all sessions are revoked by an authorized administrative action.

#### Scenario: User logs out

- **WHEN** an authenticated user logs out
- **THEN** the current session record is revoked and the same cookie cannot authenticate a later request

### Requirement: User and admin session lifetimes differ

Normal-user sessions MUST expire after 30 days of inactivity and after 90 days from creation, whichever occurs first. Admin sessions MUST expire after 30 minutes of inactivity and after 12 hours from creation, whichever occurs first. The server MUST enforce both inactivity and absolute expiry. Auth cookies MUST remain `httpOnly`, `Secure` on HTTPS deployments, and `sameSite=lax` at minimum.

The policy applied is decided by the account's **current** state: whenever the user currently holds a role, the resolver applies the admin policy (30 minutes idle, 12 hours absolute from `created_at`) even if the session row was created under the 90-day user policy; demotion revokes the account's sessions. Any valid authenticated request, including the session read, extends `idle_expires_at`, written at most once per 60 seconds per session. There is no background polling or focus refetch in v1. The cookie `Max-Age` is set on each issue from the seconds remaining until `absolute_expires_at` so the cookie never outlives the database record; idle expiry is enforced by the database only. Signing in while holding a valid session revokes that browser's current session row and issues a fresh one; other devices stay signed in. An expiry sweep in the existing cleanup job sets `code` to null on expired challenges.

#### Scenario: Inactive normal-user session

- **WHEN** a normal-user session has been inactive for more than 30 days
- **THEN** authenticated requests require sign-in again

#### Scenario: Admin absolute session lifetime

- **WHEN** an admin session reaches 12 hours from creation even if the admin was active
- **THEN** the session expires and sign-in is required again

#### Scenario: Role granted after a user session was created

- **GIVEN** a user session created 2 hours ago under the 90-day user policy
- **WHEN** the account is granted a role and the session was idle for 31 minutes
- **THEN** the next request finds the session expired under the admin policy

#### Scenario: Admin is demoted while signed in

- **GIVEN** an admin with an active session
- **WHEN** another admin demotes the account through the demotion workflow (`.specs/admin-users/spec.md`)
- **THEN** every session of the account is revoked, the next request answers 401 `unauthenticated`, and after signing in again the person is a shopper; a role edit that leaves at least one role revokes nothing and applies on the next request

#### Scenario: Activity writes are throttled

- **WHEN** a session makes ten valid authenticated requests within one minute
- **THEN** `idle_expires_at` is written at most once in that minute

#### Scenario: Sign-in while signed in

- **GIVEN** a browser holding a valid session and a second device holding another
- **WHEN** the browser completes OTP verification (for any phone)
- **THEN** its old session row is revoked, a fresh session is issued, and the second device stays signed in

### Requirement: Disablement and permission changes revoke access promptly

Disabling any non-default account MUST prevent all sign-in and revoke all of its active sessions. Account deletion is unavailable for all actors in v1. A disabled admin cannot sign in as a shopper or access the admin panel. If an admin should retain normal shopper access, an authorized admin MUST demote the account rather than disable it. Role/permission changes MUST take effect no later than the next server request; authorization MUST NOT rely on stale permission caches that preserve revoked privileges.

#### Scenario: Admin is disabled while signed in

- **WHEN** an authorized admin disables another admin
- **THEN** the target's sessions are revoked and all later protected requests fail, including shopper endpoints requiring authentication

#### Scenario: Admin permission is removed

- **WHEN** an admin's last grant for a permission is removed from their effective roles
- **THEN** the next server request using that permission is denied



### Requirement: Default admin from the environment

On application bootstrap, the system MUST create the configured default admin only when that account does not already exist. The admin phone number MUST come from server-only environment configuration. The admin name MAY come from environment configuration and is not mandatory. A user account MUST be able to store a name. Once the default account exists, later changes to environment phone/name values MUST NOT silently change that account's identity, name, role, or status; subsequent changes use the admin workflow. The default admin MUST be assigned the `super` role and MUST NOT be disabled or demoted. Account deletion is unavailable for all accounts in v1.

#### Scenario: Application starts with no admin

- **WHEN** the application runs for the first time and no admin account exists
- **THEN** it creates the default admin with the canonicalized phone number from server-only environment configuration, with the env name only when that value is present, and assigns the `super` role

#### Scenario: Env has no admin name

- **WHEN** the default admin is created and the env file has no admin name
- **THEN** the admin account is still created and its name is empty

#### Scenario: Environment changes after bootstrap

- **WHEN** the configured default-admin environment values change after that admin already exists
- **THEN** startup MUST NOT mutate the existing admin identity, name, role, or enabled status



### Requirement: SMS provider abstraction

The SMS service MAY vary. Sending an OTP MUST go through an internal SMS-provider interface. An environment variable MUST select which implementation is used. Application code MUST NOT call a specific SMS vendor directly.

#### Scenario: OTP is sent

- **WHEN** the system sends an OTP
- **THEN** it calls the SMS-provider interface for the implementation named by the environment variable

### Requirement: SMS test mode auto-fills the code only in local and test environments

A test mode MUST exist for development and Playwright, served by the **dev adapter** (`mock`). It is the default in `local` and `test`: an unset or blank `NUXT_SMS_PROVIDER` resolves to `mock` there and to `disabled` elsewhere, and an explicit value always wins (`disabled` in `local` makes sign-in impossible, so startup logs one warning pointing at `NUXT_SMS_PROVIDER=mock`). When the effective provider is `mock` **and** `APP_ENV` is `local` or `test`, no real SMS is sent and `POST /api/v1/auth/otp/request` returns the active code as `testCode` in the response body so the sign-in form can fill the code boxes. Both conditions collapse into one startup boolean (`authConfig.exposeTestCode`) that the route reads; no other code decides. Staging with the mock adapter exposes no `testCode`; production configuration validation already refuses the mock adapter. `testCode` appears in the response body only: it MUST NOT be logged (auth request/response bodies are never logged), nor placed in the session, cookie, audit record, notification outbox, telemetry or any client store beyond the form state; the client reads it from the mutation result, fills the boxes and clears it. The mock provider never receives or logs the code. The code is still not auto-submitted (see "Code step").

#### Scenario: Developer signs in under test mode

- **GIVEN** `APP_ENV=local` and `NUXT_SMS_PROVIDER` is `mock` or unset
- **WHEN** a developer requests a code
- **THEN** no real SMS is sent, the response contains `testCode`, the five boxes are filled, and a "Test mode: code filled in" notice is shown

#### Scenario: No test code outside local/test

- **GIVEN** any combination other than mock + (`local` or `test`) (for example mock + `staging`)
- **WHEN** a code is requested
- **THEN** the response has no `testCode` key, verified by a contract test across all env/provider combinations

### Requirement: Auth API contract under `/api/v1/auth`

The server MUST expose exactly these public auth endpoints; routes are thin, validate with Zod schemas from `shared/schemas/auth.ts`, and delegate to `server/services/auth.service.ts` (ADR-0005). The service takes plain arguments plus injected `SmsProvider`, clock and RNG; DB access lives in `users`, `otp-challenges`, `otp-send-events` and `auth-sessions` repositories; transactions open in the service. All `/api/v1/auth/**` responses are `Cache-Control: private, no-store`.

| Endpoint | Body | Success |
|---|---|---|
| `POST /api/v1/auth/otp/request` | `{ phone, locale }` | `200 { phone: "+989…", expiresIn, resendIn }` (plus `testCode` only per the test-mode requirement) |
| `POST /api/v1/auth/otp/verify` | `{ phone, code }` (stateless; phone + code identify the challenge, no challenge id and no pending cookie) | `200` session payload + session cookie |
| `POST /api/v1/auth/logout` | `{}` | `204`, idempotent |
| `GET /api/v1/auth/session` | none | `200` session payload, always |

- `otp/request` issues a challenge, or resends the same code while one is active; there is no separate resend endpoint. The success body is identical for registered, unregistered and disabled phones and for new versus reused codes. `expiresIn` and `resendIn` are relative seconds (a deliberate exception to ADR-0009's ISO-timestamp rule for countdown fields); a resend does not extend `expiresIn`; errors carry `retryAfter` seconds in the body and the standard `Retry-After` header.
- The 30-second interval is measured from the last actual send for that phone (`otp_send_events`), not the challenge row, so it holds across invalidation.
- `otp/verify` reaches only purpose `login`; the `phone_change` purpose (profile) gets its own authenticated endpoints, `POST /api/v1/me/phone-change/request` and `/verify`, defined in `.specs/profile/spec.md`; they share the per-phone and per-IP rolling send limits of this spec, reject a number already assigned to another account only at verification, and on success revoke the user's other sessions. On success the challenge is consumed (code cleared), the user row is upserted, and an `auth_sessions` row is inserted, all in one transaction.
- The OTP SMS is sent by `auth.service` calling `SmsProvider.send` directly with `tokens: [code]`, never through the notification outbox. The comment on `SmsMessage.tokens` that says "never an OTP code" MUST be reworded to "never an OTP code in outbox payloads".
- `otp_challenges` keeps one active row per phone and purpose; `otp_send_events` gets one row only after a successful provider send; `verify` increments `attempt_count` atomically.
- Phone and code inputs accept Persian/Arabic-Indic digits, spaces and dashes; one normalizer in `shared/` (used by client and server) produces `+989XXXXXXXXX` and ASCII digits.
- No audit-log rows are written for sign-in or sign-out in v1 (the audit spec covers admin mutations and sensitive actions).
- Every response carries `X-Request-Id` (a well-formed inbound value, otherwise generated) and every log line carries it. Auth logs name only the event, outcome code and `userId` when known; never phone, code, token or request body.
- The coarse per-IP route limiter from `nuxt-security` applies to `otp/request` and `otp/verify` only, never the session read or logout; the per-phone and per-IP rolling limits in this spec are enforced by the service from `otp_send_events`.

#### Scenario: Registered and unregistered phones get identical request responses

- **WHEN** `otp/request` is called for a registered, an unregistered and a disabled phone
- **THEN** each returns `200` with the same keys (`phone`, `expiresIn`, `resendIn`) and same status, and only the registered and unregistered phones receive an SMS

#### Scenario: Resend inside the window

- **GIVEN** a code was sent 40 seconds ago and is still valid
- **WHEN** `otp/request` is called again
- **THEN** the same code is sent, `expiresIn` is unchanged from the original window, `resendIn` is 30, and one more `otp_send_events` row exists

#### Scenario: Equivalent phone formats share a challenge

- **WHEN** `0912 000 0000` and `+989120000000` request codes
- **THEN** both resolve to the same normalized phone, challenge and rate-limit bucket

#### Scenario: Verification registers a new phone atomically

- **WHEN** `otp/verify` receives the correct code for an unknown phone
- **THEN** a normal user, a session row and the cleared challenge are committed together, or none of them

#### Scenario: Logout as a guest

- **WHEN** `POST /api/v1/auth/logout` is called with no session
- **THEN** it returns 204 and changes nothing

### Requirement: Auth error vocabulary

Auth endpoint failures MUST use the ADR-0015 body `{ statusCode, statusMessage, data: { code, retryAfter?, fieldErrors? } }`. The client maps `code` to localized copy; the server sends no localized text.

| `code` | Status | When | Dialog state |
|---|---|---|---|
| `validation_failed` | 400 | malformed phone or code (`fieldErrors`) | field error under the input |
| `otp_resend_too_soon` | 429 | under 30 s since the last send (`retryAfter`) | resend countdown |
| `otp_rate_limited` | 429 | per-phone or per-IP rolling limit (`retryAfter`) | rate-limited message |
| `otp_incorrect` | 422 | wrong code, attempts 1–9 | Wrong code |
| `otp_attempts_exceeded` | 422 | 10th wrong code or any later try; challenge invalidated and code cleared | Too many attempts |
| `otp_expired` | 422 | expired, or no active challenge | Expired |
| `sms_unavailable` | 503 | provider send failed | transport-failure message |
| `csrf_rejected` | 403 | request-origin guard rejected the request | generic error |

Wrong-code, expired and attempts failures MUST use 422, never 401, so a global "401 means session ended" handler never fires on dialog failures. Authenticated (non-auth) endpoints answer a caller without a valid session with `401` and `data.code = "unauthenticated"`; admin endpoints additionally use `403 forbidden` (see `.specs/admin-shell/spec.md`). A failed provider send MUST NOT count against the rolling limits and MUST NOT update the last-sent time; the challenge stays so the user can retry immediately.

**Disabled accounts** MUST be indistinguishable from undelivered SMS: the request path runs identically (same challenge, same counted send event, same 200 shape) but skips the provider call; verification fails with the ordinary `otp_incorrect` or `otp_expired` flow, and the account-status check runs only after a correct code and returns `otp_incorrect`. A small timing difference from skipping the provider call is accepted for v1.

#### Scenario: Tenth wrong code

- **GIVEN** nine wrong codes were submitted
- **WHEN** a tenth wrong (or any later) code is submitted
- **THEN** the response is 422 `otp_attempts_exceeded`, the challenge is invalidated and its code cleared, and a correct code now returns `otp_expired`

#### Scenario: Disabled account tries to sign in

- **GIVEN** the phone belongs to a disabled account
- **WHEN** the person requests a code and later enters the real code they cannot receive
- **THEN** the request returns the normal 200 shape, no SMS is sent, and any code entered returns `otp_incorrect` or `otp_expired`, never a status-revealing code

#### Scenario: Provider failure

- **WHEN** the SMS provider throws during `otp/request`
- **THEN** the response is 503 `sms_unavailable`, no `otp_send_events` row is written, and an immediate retry is allowed

#### Scenario: Rate-limited request

- **WHEN** a phone is over its rolling limit
- **THEN** the response is 429 `otp_rate_limited` with `retryAfter` and a `Retry-After` header, and no SMS is sent

### Requirement: Session read payload

`GET /api/v1/auth/session` is the only way the browser learns who is signed in. It MUST always answer 200 with `private, no-store`, never 401, and MUST be provided by an own `useAuthSession()` Vue Query composable and an `<AuthState>` slot component (nuxt-auth-utils stays only for sealing and cookie helpers). The payload is `{ loggedIn: false }` for a guest, an expired, revoked or disabled session; otherwise `{ loggedIn: true, user: { givenName, familyName, isAdmin, permissions } }`. Names are `null` when unset. `permissions` are the effective permission keys only when `isAdmin`, otherwise `[]`; they are for UX gating only and the server stays authoritative (ADR-0010). The payload MUST NOT contain a user id, phone, wallet, account status or role list; other pages read their own endpoints. On uncached private pages the SSR render calls the same memoized `resolveAuthSession(event)` and seeds the query cache; on shared-cached pages the HTML never contains the session and the client reads it once after hydration, settling silently to the guest state on any failure.

#### Scenario: Guest and revoked sessions

- **WHEN** the session read is called with no cookie, an expired session, a revoked session or a disabled account
- **THEN** the response is 200 `{ loggedIn: false }`

#### Scenario: Signed-in admin

- **WHEN** an admin whose given name is unset reads the session
- **THEN** the response has `givenName: null`, `isAdmin: true` and the effective permission keys, and no id or phone

#### Scenario: Module routes are neutralised

- **WHEN** `GET` or `DELETE /api/_auth/session` is requested
- **THEN** it returns 404 (or the same payload as the own route) and a `DELETE` never revokes or clears anything

### Requirement: State-changing `/api/v1` requests are protected by request-origin checks

Because shared-cached pages cannot carry a CSRF token, the `nuxt-security` CSRF module stays off and one Nitro middleware MUST cover every `POST`/`PUT`/`PATCH`/`DELETE` request under `/api/v1/**`, not only auth. The request is allowed when `Sec-Fetch-Site` is `same-origin` or `none`; when that header is absent, `Origin` must match the configured site origin; when both are absent the response is 403 `csrf_rejected`. A request with a body, and logout (which sends `{}`), MUST send `Content-Type: application/json`. Provider callbacks that must accept cross-site `POST` (payments) are on an explicit allowlist owned by the payment spec. Sign-out is `POST`, never `DELETE`. Tests set `Origin` explicitly.

#### Scenario: Cross-site form post

- **WHEN** a request with `Sec-Fetch-Site: cross-site` posts to `/api/v1/auth/otp/request`
- **THEN** the response is 403 `csrf_rejected` and no SMS is sent

#### Scenario: Same-origin JSON post from a cached page

- **WHEN** the dialog on a shared-cached page posts JSON with `Sec-Fetch-Site: same-origin`
- **THEN** the request passes without any token

#### Scenario: Origin fallback and no headers

- **WHEN** `Sec-Fetch-Site` is absent and `Origin` matches the site origin
- **THEN** the request passes; with neither header it is rejected

### Requirement: Sign-in dialog phone step

The phone step MUST present a `type="tel"` field with `inputmode="tel"`, `autocomplete="tel-national"` and `dir="ltr"` in both locales. It accepts `09…`, `+98…`, `0098…`, `98…`, Persian/Arabic-Indic digits, spaces and dashes; digits are re-rendered live in the locale's digits. The value is normalized on submit with the shared normalizer; the code step shows it as `0912 000 0000` in locale digits. `validation_failed` appears as a `destructive` line under the field after submit or blur, never while typing; Enter submits. An optional context line above the field depends on the intent kind: `checkout` ("Sign in to continue to checkout. Your cart stays as it is."), `favorite` ("Sign in to save this to your favorites."), `review` ("Sign in to write a review."), `account` ("Sign in again to save your changes."); none when no intent. All strings are bilingual i18n keys; Persian is drafted and unapproved until the owner signs off.

#### Scenario: Persian digits typed

- **WHEN** a visitor types `۰۹۱۲ ۰۰۰ ۰۰۰۰` in the `fa` locale
- **THEN** the field shows Persian digits, and submission sends `+989120000000`

#### Scenario: Invalid number

- **WHEN** a visitor submits `12345`
- **THEN** an error line appears under the field, no `otp/request` call is made, and no error was shown while the visitor was still typing

### Requirement: Sign-in dialog code step

The code step MUST show five boxes with `dir="ltr"` in both locales, `autocomplete="one-time-code"` and `inputmode="numeric"`, displaying Persian digits under `fa` over an ASCII model; paste accepts Persian/Arabic-Indic/ASCII digits and ignores spaces. There is no auto-submit: the visitor presses Continue or Enter, so a mistyped paste cannot consume one of the ten attempts. On `otp_incorrect` the boxes clear, focus moves to box 1, boxes get `destructive` borders and "That code is wrong." appears (`role="alert"`, polite), cleared on the next keystroke; no remaining-attempts counter is shown (the server returns none). Resend is a text button disabled with "Send again in N seconds" until the resend time elapses; "Use a different number" returns to the phone step and clears the saved step. Expired and Too-many-attempts states offer "Send a new code", which calls `otp/request`.

#### Scenario: Wrong code

- **WHEN** a visitor submits a wrong code
- **THEN** the boxes clear, focus is on box 1, the error is announced, and it clears on the next keystroke

#### Scenario: Pasted code is not auto-submitted

- **WHEN** a visitor pastes `۰۱۲۳۴`
- **THEN** boxes show the five digits in LTR order and nothing is submitted until Continue or Enter

#### Scenario: Test-mode fill

- **GIVEN** the response contained `testCode`
- **WHEN** the code step renders
- **THEN** the boxes are filled, the "Test mode: code filled in" notice shows, and Playwright must click Continue

### Requirement: Sign-in dialog states

Every state MUST be presented inline in the dialog; toasts are used only for sign-in success and sign-out. Besides the Figma states (Phone, Code, Wrong code, Expired, Too many attempts) the dialog MUST implement:

| State | Presentation |
|---|---|
| sending / verifying | CTA shows a spinner and is disabled, inputs read-only, form `aria-busy` |
| `otp_resend_too_soon` | not an error: the code step stays and the countdown re-syncs from `retryAfter` |
| `otp_rate_limited` | phone step, `destructive` line "Too many codes requested. Try again in about N minutes."; button disabled until `retryAfter` elapses; static text, no ticking |
| `sms_unavailable`, network error | "We couldn't send the code. Please try again."; button re-enabled for immediate retry; a network error on verify keeps the typed code |
| `otp_expired` | Expired state, CTA "Send a new code" |
| `otp_attempts_exceeded` | Too many attempts state, CTA "Send a new code" |
| `csrf_rejected` / unknown | generic error line and a "Reload the page" action |

The dialog on mobile is a centered modal (not a sheet or full screen) with width `min(420px, 100vw − 32px)` and max height in `dvh` with internal scroll; the OTP boxes shrink to fit 320 px. These states resolve to Figma frame `44:106` for the first five; the rest are invented from the nearest dialog pattern and recorded as assumptions.

#### Scenario: Rate-limited request

- **WHEN** `otp/request` returns `otp_rate_limited` with `retryAfter` 600
- **THEN** the phone step shows the localized "about 10 minutes" line and the button is disabled until 600 seconds elapse

#### Scenario: Network failure while verifying

- **WHEN** the verify request fails with no response
- **THEN** the typed code stays, the error line shows, and the visitor can press Continue again immediately

### Requirement: Code step survives close and reload within the window

The dialog MUST persist `{ phone, expiresAt, resendAt }` in per-tab `sessionStorage`, derived from the relative seconds in the `otp/request` response; the code itself is never stored. Reopening or reloading inside the two-minute window resumes the code step with the countdown running; after expiry it reopens at the phone step with the number prefilled. "Use a different number", success and expiry clear the saved step. The server stays authoritative: `otp_resend_too_soon` re-syncs the countdown from `retryAfter`.

#### Scenario: Reload during the code step

- **GIVEN** a code was requested 50 seconds ago
- **WHEN** the visitor reloads and opens the dialog
- **THEN** the code step shows, "Send again in" counts from the remaining time, and the stored value contains no code

#### Scenario: Reopen after expiry

- **WHEN** the dialog is opened 3 minutes after the request
- **THEN** the phone step shows with the number prefilled

### Requirement: Sign-in intent executes once after sign-in

A guest-gated action MUST be carried through sign-in as a **sign-in intent** `{ kind: 'favorite' | 'review' | 'checkout' | 'account', payload, returnPath, createdAt }` passed to `open()`, held in a client Pinia store and mirrored in `sessionStorage` so it survives a `/sign-in` navigation or reload. After the session is established the intent is executed exactly once by a handler each feature registers per `kind`: `favorite` calls the favorite mutation and then shows a toast (if the perfume is no longer published, no favorite is created and a toast explains why); `review` navigates to the perfume and opens or focuses review composition but never submits; `checkout` navigates to `/checkout` with the browser-local cart untouched. `account` (a profile save that met a `401`) returns to the profile with the form as the person left it and refreshes the account; it never saves on their behalf, because the account that signs in again may not be the one the typed names belong to. The intent is cleared on execution, on dismissal without signing in, after 30 minutes, and on sign-out. The header Login and mobile Login tab carry no intent (the visitor stays on the page). After success the verify response seeds the session query cache so the header flips to signed-in without a reload, the dialog closes, and a short success toast shows.

#### Scenario: Guest favorites a perfume

- **WHEN** a guest clicks Favorite on a published perfume and signs in
- **THEN** the favorite is created once, a toast confirms it, and a second click is not needed

#### Scenario: Review composition resumes without submitting

- **WHEN** a guest who started a review signs in
- **THEN** the perfume page opens with the review form focused and nothing is submitted

#### Scenario: Stale or dismissed intent

- **WHEN** the dialog is dismissed without signing in, or 31 minutes pass before sign-in completes
- **THEN** the intent does not execute

#### Scenario: Checkout intent

- **WHEN** a guest continues to checkout and signs in
- **THEN** the app navigates to `/checkout` and the cart contents are unchanged

### Requirement: The `/sign-in` page and return-path safety

`/sign-in` and `/en/sign-in` MUST be uncached SSR pages (`private, no-store`, `X-Robots-Tag: noindex`) in the storefront `default` layout, rendering the sign-in component inline as a card. They serve deep links and are the redirect target when a guest, or a visitor whose session has expired, opens a **private user route** (profile, orders, wallet, checkout): the server answers 302 to `/sign-in?redirect=<path>`. Admin routes keep returning the 404 page (never a redirect to sign-in). After success the visitor goes to `redirect` if valid, otherwise the intent's `returnPath`, otherwise `/`. One shared `sanitizeReturnPath()` MUST accept only a same-origin path with a single leading `/`, no `//`, backslash, scheme or control characters, never `/sign-in` itself, aware of the locale prefix; anything else falls back to `/`. A signed-in visitor opening `/sign-in` is redirected to the sanitized `redirect` or `/`. In-app actions (cart to checkout included) use the dialog; the page is only for deep links and private-route guards.

#### Scenario: Guest opens a private route

- **WHEN** a guest requests `/profile`
- **THEN** the response is 302 to `/sign-in?redirect=%2Fprofile` and, after signing in, they land on `/profile`

#### Scenario: Open-redirect attempts

- **WHEN** `redirect` is `//evil.example`, `https://evil.example`, `/\evil`, `/sign-in`, or contains a control character
- **THEN** after signing in the visitor lands on `/`

#### Scenario: Signed-in visitor opens the page

- **WHEN** a signed-in visitor opens `/sign-in?redirect=/profile/wallet`
- **THEN** they are redirected to `/profile/wallet`

#### Scenario: Admin route for a guest

- **WHEN** a guest requests `/admin`
- **THEN** the response is the 404 page, not a redirect

### Requirement: Sign-out and session ending mid-action

Sign-out (the storefront avatar menu, which first asks for confirmation, and any other control) MUST call `POST /api/v1/auth/logout`, clear the session query cache and any pending intent, show a toast, leave the browser-local cart untouched, and stay on the page unless it is a private user route or the admin panel, in which case it navigates to `/`. It is not retried: on failure an error toast shows and the state is unchanged. When any authenticated request answers `401` with `data.code = "unauthenticated"`, a shared mutation error handler MUST flip the session cache to guest and re-open the dialog with the failed action as the intent, which then runs once under the intent contract. There is no cross-tab sync or polling in v1: a sign-out in tab A is noticed by tab B on its next request. Admin-panel expiry presentation is owned by the admin-shell spec.

#### Scenario: Sign out on a private page

- **WHEN** a signed-in user signs out on `/profile`
- **THEN** the session is revoked, the cart is unchanged and the browser navigates to `/`

#### Scenario: Session expired while favoriting

- **GIVEN** the session expired in another tab
- **WHEN** the user clicks Favorite and the API answers 401 `unauthenticated`
- **THEN** the sign-in dialog opens with a favorite intent for that perfume and it executes once after sign-in

### Requirement: Auth responses and pages are never shared-cached

Anything that embeds or returns session or user data (uncached private SSR pages, `/api/_auth/**`, `/api/v1/auth/**`, user-specific `/api/v1`) MUST be `Cache-Control: private, no-store`. Shared-cacheable responses MUST NOT carry `Set-Cookie` or user data, and `cookie` is never added to Nitro `varies`. A test asserts these invariants (see ADR-0023).

#### Scenario: Cached page and signed-in visitor

- **WHEN** a guest and a signed-in user request the cached landing page
- **THEN** the HTML bodies are identical and carry no session data or `Set-Cookie`

## Constitution check

- II (guest browsing, authenticated purchase): checkout and review composition require a session and reach it through the dialog; the cart is untouched by sign-in.
- VII (security): CSRF protection on all state-changing routes is delivered by the request-origin guard instead of a token (ADR-0026); input is Zod-validated; auth endpoints are rate-limited; `Secure` is mandatory on every HTTPS deployment, and the only relaxation is local `http` development, where a `Secure` cookie cannot be stored (recorded as a deliberate, documented exception to "secure cookie flags on all session cookies").
- VIII (performance/SEO): auth never forces SEO pages out of the shared cache; the session is read client-side after hydration (ADR-0023).
- XI (same-origin API and Vue Query): all auth calls are same-origin `/api/v1/auth/*` through Vue Query composables.
- No secret in client-readable state: `testCode` is body-only and local/test-only; the session payload excludes id, phone, wallet and status.
- Idempotency and concurrency: attempt counting and challenge consumption are atomic; logout is idempotent.
- No new package is required (`nuxt-auth-utils`, `nuxt-security`, `pinia` are declared).

## Assumptions

- The sign-in dialog's invented states (sending, verifying, rate-limited, transport failure, network error, generic error), the mobile presentation and the intent context lines are completed from the nearest Figma dialog pattern; Persian copy is unapproved until the owner signs off.
- A small timing difference between disabled and active accounts in `otp/request` (skipped provider call) is accepted for v1.
- Per-IP coarse limiter configuration values are chosen at implementation and are not user-visible.
- Telegram, notification and audit behavior are unchanged; sign-in and sign-out write no audit rows.
