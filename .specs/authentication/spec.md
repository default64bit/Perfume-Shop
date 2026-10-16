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
- **THEN** checkout does not start until the shopper has an authenticated session, and the cart spec chooses a login dialog or a redirect to the login page

### Requirement: Protected cookie sessions with revocable server-side records

Auth MUST use `nuxt-auth-utils` to issue and verify protected session cookies with `httpOnly`, `secure` in production, and `sameSite=lax` at minimum. The cookie MUST contain only minimal identity/session references, not authoritative roles, permissions, wallet values, or sensitive personal data. A server-side session record MUST be persisted in PostgreSQL and checked on every authenticated request to enforce idle expiry, absolute expiry, revocation, user enabled status, and current authorization. This supports immediate session revocation and is intentionally distinct from relying on a sealed cookie alone. `nuxt-auth-utils` is declared in `package.json`. The dependency installation and lockfile are not verified in this documentation handoff; complete the frozen install and compatibility checks before implementation or release.

#### Scenario: Session cookie is issued

- **WHEN** a phone OTP is accepted and a session is created
- **THEN** the cookie is `httpOnly`, secure in production, and at least `sameSite=lax`, while the corresponding server-side session record is active

### Requirement: Guest and authenticated accounts

There are two general kinds of visitor: guests and authenticated users. An authenticated user MUST be either a normal user or an admin.

#### Scenario: Visitor has no session

- **WHEN** a visitor has no authenticated session
- **THEN** the system treats that visitor as a guest

#### Scenario: Signed-in role

- **WHEN** an authenticated session exists
- **THEN** that account is either a normal user or an admin

### Requirement: Shared sign-in page

The login and register page for normal users and admins MUST be the same page.

#### Scenario: Admin and normal user sign in

- **WHEN** a normal user or an admin opens sign-in
- **THEN** both use that same page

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

An unregistered phone number MUST become a normal user by registering on the shared auth page. That registration MUST NOT make the account an admin.

#### Scenario: Unknown phone completes registration

- **WHEN** someone registers on the auth page with a phone number that has no account
- **THEN** the system creates a normal user for that phone number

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

A successful logout MUST revoke the current server-side session record and clear the browser cookie. Revocation MUST be enforced on the next request even if a copied cookie is presented. Signing out one session MUST NOT automatically sign out other sessions unless the user/account is separately disabled or all sessions are revoked by an authorized administrative action.

#### Scenario: User logs out

- **WHEN** an authenticated user logs out
- **THEN** the current session record is revoked and the same cookie cannot authenticate a later request

### Requirement: User and admin session lifetimes differ

Normal-user sessions MUST expire after 30 days of inactivity and after 90 days from creation, whichever occurs first. Admin sessions MUST expire after 30 minutes of inactivity and after 12 hours from creation, whichever occurs first. The server MUST enforce both inactivity and absolute expiry. Auth cookies MUST remain `httpOnly`, `secure` in production, and `sameSite=lax` at minimum.

#### Scenario: Inactive normal-user session

- **WHEN** a normal-user session has been inactive for more than 30 days
- **THEN** authenticated requests require sign-in again

#### Scenario: Admin absolute session lifetime

- **WHEN** an admin session reaches 12 hours from creation even if the admin was active
- **THEN** the session expires and sign-in is required again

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

### Requirement: SMS test mode auto-fills the code

A test mode MUST exist for development. When that mode is selected, the code MUST be auto-filled and a real SMS MUST NOT be sent.

#### Scenario: Developer signs in under test mode

- **WHEN** the SMS environment setting is test mode and a developer requests a code
- **THEN** the code field is auto-filled with the active code and no real SMS is sent
