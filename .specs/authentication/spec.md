# authentication

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

Phone-number sign-in for guests becoming normal users or admins, with a short-lived SMS code, a swappable SMS provider, and a seeded admin. Session cookies stay server-side. Password hashing from the earlier draft is withdrawn: sign-in is phone and OTP only.

## Requirements

### Requirement: Authenticated checkout

Initiating checkout — selecting an address and being redirected to payment — MUST require an authenticated session.

#### Scenario: Guest starts checkout

- **WHEN** a shopper without an authenticated session continues to checkout
- **THEN** checkout does not start until the shopper has an authenticated session, and the cart spec chooses a login dialog or a redirect to the login page

### Requirement: Server-side session cookies

Auth MUST use `nuxt-auth-utils` with server-side session cookies (`httpOnly`, `secure`, `sameSite=lax` at minimum). This package is not currently declared in `package.json`; it MUST be added intentionally with a compatible version and lockfile update before code imports it, or the spec/ADR must be revised before an alternative is used.

#### Scenario: Session cookie is issued

- **WHEN** a phone OTP is accepted and a session is created
- **THEN** the session cookie is `httpOnly`, `secure`, and at least `sameSite=lax`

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

Authentication for every user MUST be done with a phone number and an OTP sent through the SMS service. The system MUST NOT use passwords.

#### Scenario: User signs in

- **WHEN** a user completes sign-in
- **THEN** they prove the phone number with an OTP delivered by the SMS service, and no password is requested or stored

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

### Requirement: Default admin from the environment

On the very first run the system MUST create a default admin from the env file when that admin does not already exist. The admin phone number MUST come from the env file. The admin name MAY come from the env file and is not mandatory. A user account MUST be able to store a name.

#### Scenario: Application starts with no admin

- **WHEN** the application runs for the first time and no admin account exists
- **THEN** it creates the default admin with the phone number from the env file and with the env name only when that value is present

#### Scenario: Env has no admin name

- **WHEN** the default admin is created and the env file has no admin name
- **THEN** the admin account is still created and its name is empty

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
