# admin-users

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Users** destination (`/admin/users`, `/en/admin/users`; nav key and route `users`; English label "Users", Persian «کاربران», as already in `i18n/locales/fa.json`): one list of every account (shoppers and admins), the user page, editing names, disabling and **re-enabling**, creating shoppers and admins, promoting, editing an admin's roles, demoting, and the `/api/v1/admin/users*` API. The account and role rules are owned by `.specs/admin-accounts/spec.md`; sessions by `.specs/authentication/spec.md`; Telegram bindings by `.specs/notifications/spec.md`; roles themselves by `.specs/admin-roles/spec.md`.

Source decisions: the wayfinder map "admin Discounts, Users and Roles pages" (GitHub #191) and its tickets: Code and design readiness (#192), Users list: contract and page (#196), User detail and account actions (#197), Creating users and admins, promotion, demotion and role assignment (#198). Decision record: `.specs/decision-log.md` ("Admin Discounts, Users and Roles").

## Purpose

Give admins one place to find any account and change it only in the ways the shop's security model allows: nobody acts on their own account, only super admins touch super, the default admin is untouchable, and every change ends the right sessions and is audited.

## Terms

- **Admin**: an enabled account holding at least one role. **Shopper**: an account holding none.
- **Super account**: an account holding the super role. **Super actor**: an acting admin whose `isSuper` is true (`admin-roles`).

## Requirements

### Requirement: Users list

`/admin/users` MUST render, for an admin holding `view-users` (others get the admin 404), an `AdminPageHeader` titled "Users" with a **New user** button (only with `create-users`), a toolbar and a server-driven table with Previous/Next pagination (20 rows).

- **Who:** every account, including the default admin and the viewer.
- **Columns:** Name ("No name" when empty; "You" on the viewer's row); Phone (local `0912 000 0000`, `dir="ltr"`, Persian digits in `fa`); Type (Shopper or Admin badge, plus "Default admin"); Roles (admins only: up to two names then "+n", super shown as "Super admin"); Status (Active or Disabled); Joined (`created_at` date); Last active (latest `auth_sessions.last_seen_at`, or "Never signed in"). A row click opens the user page.
- **Search:** an Iranian mobile (`normalizeIranianMobile`) is an exact phone match; other text is a contains-match on given and family names normalized with `normalizeSearchText`.
- **Filters:** Type (All, Shoppers, Admins), Status (All, Active, Disabled), Role (every role; choosing one implies admins), Clear filters.
- **Order:** `created_at` descending, then `id` descending.
- **URL state:** `q`, `type`, `status`, `role`, `page`, updated with `replace`; a filter change resets the page.
- **States:** skeleton, dimmed refetch, "No users match" with Clear filters, inline error with Retry; horizontal scroll on phones with Name first. Any `view-users` admin sees full phone numbers.

### Requirement: User page

`/admin/users/[id]` (`view-users`; an unknown id gets the admin 404) shows:

- **Header:** name, phone, badges (Shopper/Admin, Default admin, Disabled, You) and the actions the actor may use.
- **Account card:** given and family name, phone, joined, last active, number of active sessions. There is no per-session list and no "sign out everywhere" action.
- **Access card:** the roles held, and Make admin, Edit roles and Remove admin access as allowed below.
- **Links:** "Wallet" to `/admin/wallets/[id]` (only with `view-wallets`); "Reviews by this user" to the Reviews queue searched by their phone (only with `moderate-reviews`).

Each action uses a dialog or confirm; after success a toast shows and the page refetches. A `409 invalid_transition` shows "This account was already changed" and refetches.

### Requirement: Editing names

`edit-users` edits **names only**, in a dialog with the profile's rules (both names, 1–50 characters, the shared name schema), on any account including the default admin and one's own. The phone is read-only for admins: a phone change is done by its owner with a code to the new number (`profile` spec). Audit `user.update` records which name fields changed, without their values.

### Requirement: Disabling and re-enabling

With `disable-users`:

- **Disable** asks for a required internal reason (3–500 characters, never shown to the person). One transaction: set `disabled`, revoke every session, invalidate any active admin Telegram binding (audited as `telegram-binding.invalidate`), and write `user.disable` (reason in the reason column; summary `{ userId, wasAdmin, heldSuper, sessionsRevoked }`). Roles are kept.
- **Enable** asks for a required reason. It sets `active`, restores no session (the person signs in again), keeps the Telegram binding invalidated until re-verified, and writes `user.enable`. An admin's kept roles give admin access back.
- **Refused:** the default admin (`409 default_admin_protected`); one's own account (`403 own_account`); a super account unless the actor is super (`403 super_required`); disabling a disabled account or enabling an active one (`409 invalid_transition`).
- No SMS or other notice is sent.

#### Scenario: Disable an admin

- **GIVEN** an admin with two active sessions and a Telegram binding
- **WHEN** another admin with `disable-users` disables them with a reason
- **THEN** both sessions are revoked, the binding is invalidated, the account cannot sign in, its roles remain, and `user.disable` and `telegram-binding.invalidate` audit events exist

#### Scenario: A custom-role admin cannot disable a super admin

- **GIVEN** an actor with `disable-users` who is not super
- **WHEN** they disable an account holding super
- **THEN** the response is `403 super_required` and nothing changes

#### Scenario: Re-enable

- **GIVEN** a disabled admin
- **WHEN** an authorized admin enables the account with a reason
- **THEN** it is active, has its earlier roles, and must sign in again

### Requirement: Creating accounts

**New user** opens a dialog (`create-users`):

- **Phone:** required, normalized with `normalizeIranianMobile`; an existing phone answers `409 phone_in_use` with that account's id and the dialog offers "Open that account".
- **Names:** optional, both or neither, with the profile's rules.
- **Make admin:** a switch shown only to an actor holding `create-users`, `promote-admins` and `manage-roles` together; when on, at least one role must be chosen; "Super admin" is offered only to a super actor.
- No SMS or code is sent; the account shows "Never signed in", and `phone_verified_at` is set at the person's first sign-in.
- One transaction for the account and its roles; one audit event `user.create` (`{ userId, roles?, names: present | absent }`).

### Requirement: Promoting and editing roles

- **Make admin** (`promote-admins` + `manage-roles`, Access card, shoppers only): at least one role; super only for a super actor; refused for a disabled account (`409 account_disabled`). No session is revoked; the next request applies the admin session policy, which may end an old session (`authentication` spec). Audit `user.promote` (`{ roles }`).
- **Edit roles** (`manage-roles`, admins only): a checklist of roles; removing every role is `422 last_role` (Demote instead); the super checkbox is shown only to a super actor, and any change to a super account needs a super actor (`403 super_required`); the default admin's super membership cannot be removed (`409 default_admin_protected`). Edits take effect on the next request without revocation. Audit `user.roles` (`{ added, removed }`).
- **Never on oneself:** an admin cannot change their own roles (`403 own_account`), which also blocks self-escalation.
- **Granting more than you hold:** an actor with `manage-roles` may assign any non-super role, even one with permissions they lack; only super is restricted. It is audited.

#### Scenario: Remove the last role

- **WHEN** an admin saves Edit roles with no role selected
- **THEN** the response is `422 last_role` and the dialog points to Remove admin access

### Requirement: Demoting

**Remove admin access** (`demote-admins` + `manage-roles`) asks for a required internal reason (3–500 characters). One transaction: remove every role, **revoke every session** (so the person's next admin call is a 401 with the "session ended" dialog), invalidate the admin Telegram binding, and write `user.demote` (reason; `{ removedRoles, sessionsRevoked }`). Refused for the default admin, for one's own account, and for a super account unless the actor is super. Demoting a disabled admin is allowed. No notice is sent.

#### Scenario: Demoted while the panel is open

- **GIVEN** an admin has the panel open
- **WHEN** another admin demotes them
- **THEN** their next admin request is a 401 and the panel shows the "session ended" dialog; after signing in again they are a shopper

### Requirement: Concurrency

Every mutation locks the user row; role assignment also takes a shared lock on each role being assigned, so a concurrent role delete either fails with `in_use` or the assignment finds the role gone (`422 validation_failed`). A state that changed underneath answers `409 invalid_transition`.

### Requirement: Analytics strip

**Users** (`view-users`): New accounts with a sparkline and change (last 30 days), Total accounts, Disabled and Admins (now). Disabled applies the disabled filter on click where that filter exists.

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

Handlers under `/api/v1/admin/users`, `cache-control: private, no-store`, Zod-validated, mutations under the Origin/CSRF guard. Endpoints needing several keys use a new `requireAllPermissions` guard.

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /api/v1/admin/users?q=&type=&status=&role=&page=` | `view-users` | List: items `{ id, givenName, familyName, phoneE164, status, isAdmin, isDefaultAdmin, isSelf, roles[{ id, name, isSuper }], createdAt, lastActiveAt }` |
| `GET /api/v1/admin/users/{id}` | `view-users` | One user: the item plus `activeSessionCount` |
| `GET /api/v1/admin/options/roles` | `view-users` or `view-roles` | Every role `{ id, name, isSuper }` (not paged), for the list's Role filter, so a `view-users` admin without `view-roles` can still filter by role |
| `POST /api/v1/admin/users` | `create-users` (+ `promote-admins`, `manage-roles` when `roleIds` is non-empty) | Create `{ phone, givenName?, familyName?, roleIds? }` |
| `PATCH /api/v1/admin/users/{id}` | `edit-users` | Names `{ givenName, familyName }` |
| `POST /api/v1/admin/users/{id}/disable` | `disable-users` | `{ reason }` |
| `POST /api/v1/admin/users/{id}/enable` | `disable-users` | `{ reason }` |
| `PUT /api/v1/admin/users/{id}/roles` | `manage-roles` (+ `promote-admins` when the account has no role) | `{ roleIds }` |
| `POST /api/v1/admin/users/{id}/demote` | `demote-admins` + `manage-roles` | `{ reason }` |

Errors: `409 phone_in_use` (`{ userId }`), `422 last_role`, `403 super_required`, `403 own_account`, `409 default_admin_protected`, `409 account_disabled`, `409 invalid_transition`, `404 not_found`, `400 validation_failed`. Reads write nothing and are not audited.

## Data and code notes

- Migration: index `users_created_idx` on `(created_at DESC, id DESC)`. No column change; names have no index in v1.
- Users repository gains list, count and search; a service per action group (`admin-users.service.ts`); `disableAccount` is extended (audit, Telegram, super and own rules) rather than duplicated.
- Guards: `requireAllPermissions`; the actor's `isSuper` (`admin-roles`).
- New `DomainError` codes: `own_account`, `super_required`, `phone_in_use`, `last_role`, `account_disabled`; `default_admin_protected` already exists.
- The integration test that expects a 403 after a raw role removal is kept for raw role edits; a new test covers demotion's 401.
- User, admin and role factories under `tests/fixtures`.
- i18n under `admin.users.*`; Persian copy drafted and unapproved.

## Out of scope

- Account deletion (forbidden); changing a phone from the admin panel; a per-session list or remote sign-out; a user's orders and reviews tabs; managing other admins' Telegram subscriptions; notifications for account actions.

## Verification and acceptance

- **Guard matrix:** every endpoint × guest 401, shopper 403, admin without each required key 403 (including each of the three for create-admin), with keys 200; `own_account`, `super_required` and default-admin protection for every action that has them.
- **Integration:** search and filters; disable revokes sessions and invalidates Telegram with both audit events; enable restores access without sessions; promote, edit roles (last role, super, own), demote with 401 on the next call; create with an existing phone; concurrent role delete vs assignment; audit contents.
- **E2E (axe, `fa`/`en`, light/dark, 1440/390):** list URL round trip, user page sections and links, each dialog, the session-ended dialog after demotion.

## Constitution check

- **VII. Security:** server-authoritative permissions with an all-keys guard, super and own-account rules, default-admin protection, session revocation and Telegram invalidation on disable and demote, audited in the same transaction, no client-trusted roles.
- **Accounts are retained:** no deletion; disable and demote are the only removals of access.

## Assumptions and open items

- Persian copy for `admin.users.*` is drafted and unapproved.
- Name search without an index is acceptable at v1 volumes.
