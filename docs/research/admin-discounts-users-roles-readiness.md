# Admin Discounts, Users and Roles: code and design readiness

Research for GitHub issue #192, a child of map #191 ("Map: admin Discounts, Users and Roles pages"). This note gives facts only, with no recommendations and no decisions. Each claim cites a file and line in the repository at `origin/develop` commit `c615b89` ("Specs: admin Reviews moderation and Wallets pages"). "Absent" means a repository search found nothing; the search used is noted where it matters.

Primary sources: the code, the committed migrations, `.specs/admin-accounts/spec.md`, `.specs/discounts/spec.md`, `.specs/authentication/spec.md`, `.specs/audit-log/spec.md`, `.specs/notifications/spec.md`, `.specs/admin-shell/spec.md`, `.specs/decision-log.md`, and the Figma file `CC2UAvtrSVZeDoH9pWni5m` (read through the Figma MCP on 2026-10-24).

## Summary

| Area | Exists and can be reused | Absent (must be built) |
|---|---|---|
| Users repository | Lookups by phone and by id, `insertVerified`, `setStatus`, `changePhone`, `updateNames` (`server/repositories/users.repository.ts`). | Any list, search, count or paged read of users. No `search_text` column and no name or status index on `users`. No admin create-user function (`insertVerified` always sets `phone_verified_at`). |
| Phone | `normalizeIranianMobile` and `normalizeDigits` (`shared/utils/phone.ts`), and `phoneSchema` (`shared/schemas/auth.ts:5`). | Nothing more. The seed uses its own, narrower canonicalizer. |
| Authorization | `resolveSession` re-reads status, roles and permissions from the database on every request (memoized only within one request). `requirePermission`, `requireAnyPermission` and `AdminActor.has()`. | Any guard that needs several keys at once (create admin = `create-users` + `promote-admins` + `manage-roles`). No way for a service to know whether the actor **holds the `super` role**: the session carries permission keys only. |
| Sessions | `revokeAllSessions` / `revokeAllForUser`, `revokeAllForUserExcept`. `disableAccount` (disable + revoke all, default admin protected). | Re-enable, promote, demote or role-assignment functions. `disableAccount` writes **no audit event** and **does not invalidate the Telegram binding**. It has no route. |
| Seed | Creates `super` with `is_super = true`, grants every catalog key to `super` **on every run**, and creates the default admin once (versioned seed `002-default-admin`). | Nothing in the database stops deleting the `super` role, removing a permission from it, or removing the default admin's `super` membership. |
| Permissions | 37 keys in `shared/constants/permissions.ts`, grouped by code comments only. | Any display label, description or group for the keys in `i18n/locales/{fa,en}.json`. |
| Discounts | `discount_codes` and `discount_reservations` tables with CHECKs and unique indexes. The migration matches the schema. | Every discount repository, service, schema, endpoint, composable and page. No index on `discount_reservations.discount_code_id` alone. |
| Telegram | `admin_telegram_bindings` table and `invalidateActiveForAdmin` (used by the phone change, audited there as `telegram-binding.invalidate`). | Bot, binding creation and stop. The worker runs with a disabled Telegram sender. |
| Audit | `auditedTransaction`, dotted `entity.verb` action keys. | No user, role or discount audit actions exist yet. |
| Tests | User inserts inside the review, wallet and address factories and the catalog fixtures. Admin and role setup in `tests/e2e/support/admin-session.ts`, plus inline role grants in `otp-verify-session.test.ts`. Schema tests for the discount CHECKs. | Any role, admin or discount factory under `tests/fixtures` or `tests/integration/support`. |
| UI | Placeholder pages and nav entries for all three. `ui/switch`, `ui/date-picker` (date only, Persian calendar in `fa`), `ui/dialog`, `ui/alert-dialog`, `ui/tabs`, `ui/data-table`. | No `ui/checkbox` primitive (only `DropdownMenuCheckboxItem`). The date picker is not used anywhere yet, has no time-of-day, and reads "today" in the browser time zone. |
| Figma | — | No admin frames on any of the four pages. |

## 1. Users repository, lookup and phone normalizer

### 1.1 `users` table (`server/database/schema/identity.ts:18-42`)

- Columns: `id`, `phone_e164` (NOT NULL), `phone_verified_at` (nullable), `given_name`, `family_name` (both nullable), `status` (`user_status` enum, default `active`), `is_default_admin` (default false), `created_at`, `updated_at`.
- The comment at `:16-17` says accounts are never deleted, and "is admin" is derived from holding at least one row in `user_roles`: there is no `is_admin` column.
- Constraints: `users_phone_e164_unique` (`:32`); `users_single_default_admin_unique`, a partial unique index on `is_default_admin` where true (`:33-35`); `users_phone_e164_format` CHECK `^\+989[0-9]{9}$` (`:36`); `users_default_admin_never_disabled` CHECK (`:37-40`). The database therefore refuses to disable the default admin, whatever the service does.
- Indexes: only the two unique indexes above. There is no index on `status`, `created_at`, `given_name` or `family_name`, and no `search_text` column (`server/database/migrations/0001_initial-schema.sql:108-109` holds the only `users_` constraints).

### 1.2 Repository functions (`server/repositories/users.repository.ts`)

| Function | Lines | What it does |
|---|---|---|
| `findStatusByPhone` | 5-12 | Status by phone (OTP request path). |
| `findByPhone` | 14-21 | `{ id, status, phoneVerifiedAt }` by phone. |
| `insertVerified` | 23-30 | Inserts `{ phoneE164, phoneVerifiedAt }` only. The comment says it registers "a normal user: never an admin, no names". |
| `markPhoneVerified` | 32-34 | Sets `phone_verified_at`. |
| `findAccessById` | 36-43 | `{ status, isDefaultAdmin }` by id. |
| `setStatus` | 45-47 | Sets `active` or `disabled`. |
| `findPhoneById` | 49-56 | `{ phoneE164, status }`. |
| `changePhone` | 58-61 | Phone plus verified-at; the unique index settles races. |
| `findAccountById` | 63-70 | `{ givenName, familyName, phoneE164 }`. |
| `updateNames` | 72-80 | Sets both names, returns the account or null. |

- There is **no list, search, count or paged function**. A search for `from(users)`, `innerJoin(users` and `leftJoin(users` under `server/` finds only `users.repository.ts`, `auth-sessions.repository.ts`, `catalog-reviews.repository.ts`, `catalog-ranking.repository.ts` and the seed. None of them lists accounts.
- No function inserts a user with names, without `phone_verified_at`, or with a role.

### 1.3 Phone and name normalization

- `shared/utils/phone.ts:5-10`: `normalizeDigits` maps Persian (U+06F0-06F9) and Arabic-Indic (U+0660-0669) digits to ASCII.
- `shared/utils/phone.ts:21-26`: `normalizeIranianMobile(input: unknown)` strips whitespace, `-`, `.`, `(`, `)`, ZWNJ, RLM and LRM (`:13`), accepts `09…`, `9…`, `989…`, `+989…` and `00989…`, and returns `+989XXXXXXXXX` or null. The comment at `:15-19` calls it "the one phone normalizer, shared by the browser and the server".
- `shared/schemas/auth.ts:2-10`: `phoneSchema` wraps it and fails with the message `invalid_phone`.
- **Second normalizer:** the seed defines its own `canonicalizeIranMobile` (`server/database/seeds/index.ts:26-33`). It converts Persian digits only (not Arabic-Indic) and strips only whitespace, `(`, `)` and `-`.
- Names: `shared/schemas/account.ts:15-32` defines `personNameSchema`: control characters refused, whitespace collapsed, 1-50 characters (`PERSON_NAME_MAX_LENGTH`, `:8`), stable message keys `required`, `too_long` and `control_characters`. `accountUpdateSchema` (`:35-37`) requires both names (strict).
- Search text: `normalizeSearchText` and `containsPattern` exist (`server/repositories/search.repository.ts:16`, as used by admin Products). Users have no stored search column to match against.

## 2. How `resolveAuthSession` decides admin status and permissions

- `server/utils/auth-session.ts:17-24`: `resolveAuthSession(event)` memoizes one promise on `event.context.authSession`, so it is cached **per request only**. It hashes the cookie token (`:7-11`) and calls `resolveSession`.
- `server/services/session.service.ts:29-52` (`resolveSession`), on every request:
  1. `sessions.findWithUser` (`server/repositories/auth-sessions.repository.ts:33-50`) joins `auth_sessions` with `users` and reads `status`, `given_name` and `family_name`.
  2. It returns null if there is no row or `status === "disabled"` (`:35`).
  3. `sessions.permissionKeysForUser` (`auth-sessions.repository.ts:53-62`) reads `user_roles`; if there are no rows it returns `{ hasRole: false, keys: [] }`, otherwise `SELECT DISTINCT permission_key FROM role_permissions JOIN user_roles` for that user, sorted.
  4. `isSessionLive(row, hasRole, now)` (`server/services/session-policy.ts:29-33`) checks `revoked_at`, then computes idle and absolute expiry **from `created_at` and `last_seen_at` under the policy of the current role state**: admin 30 min idle / 12 h absolute, user 30 d / 90 d (`:9-10`). The stored `absolute_expires_at` column is not consulted.
  5. It touches `last_seen_at` / `idle_expires_at` at most once per 60 s (`:41-43`, `session-policy.ts:13,35-36`).
  6. It returns `isAdmin: hasRole` and `permissions: hasRole ? keys : []` (`:44-51`).
- `roles.is_super` is **never read** by authorization (a search for `isSuper`/`is_super` outside migrations finds only the schema, the seed, `tests/e2e/support/admin-session.ts:49` and `tests/integration/database/schema.test.ts:205-206`). The `super` role's power comes only from its `role_permissions` rows.
- **Consequences, read from the code:**
  - Disabling takes effect on the next request even without session revocation (`status === "disabled"` returns null at `:35`).
  - Role and permission changes take effect on the next request. Tests prove it: `tests/integration/auth/otp-verify-session.test.ts:482-491` (deleting `user_roles` gives 403 on the next guarded call, and the session then follows the user policy) and `:493-500` (removing a `role_permissions` row denies the next request needing it).
  - Promoting a user whose session is more than 12 h old (or idle more than 30 min) ends that session on the next request, because the admin policy is applied from `created_at` (matches `.specs/authentication/spec.md:239-243`).
  - A raw role removal does **not** revoke sessions: the test at `:482-491` shows the session stays valid as a user session. The spec's demotion revocation (`.specs/authentication/spec.md:227`, `.specs/admin-accounts/spec.md:220-224`) must come from a demote workflow, which does not exist.
- `server/services/authorization.ts:62-70`: `authorizePermission` returns 401 `unauthenticated` without a session, and 403 `forbidden` when the session is not an admin or lacks the key. It returns `AdminActor { userId, permissions, has(key) }` (`:42-46`). `authorizeAnyPermission` (`:73-81`) accepts any one of several keys. There is no "all of these keys" helper, and `AdminActor` carries **no role list or super flag**.
- `server/utils/require-auth.ts:13-29`: `requirePermission` and `requireAnyPermission` wrap them.
- Browser: `toSessionPayload` (`session.service.ts:55-66`) exposes `givenName`, `familyName`, `isAdmin` and `permissions` only. The client guard is `adminRouteAccess` (`shared/utils/admin-access.ts:15-22`). On a 403 the Vue Query plugin shows `admin.shell.forbiddenToast` and invalidates the session query (`app/plugins/vue-query.ts:14-15`). The cookie holds `{ user: { id }, secure: { token } }` (`server/api/v1/auth/otp/verify.post.ts:31-35`), as the spec requires (`.specs/authentication/spec.md:25`).

## 3. Session revocation helpers

| Helper | Location | Use |
|---|---|---|
| `revokeByTokenHash(db, tokenHash, reason, at)` | `auth-sessions.repository.ts:21-26` | Logout (`session.service.ts:72-75`, reason `logout`) and the sign-in replacement (`auth.service.ts:201`, reason `replaced`). |
| `revokeAllForUser(db, userId, reason, at)` | `auth-sessions.repository.ts:65-72` | Returns the count. Wrapped by `revokeAllSessions` (`session.service.ts:77-84`, comment: "used by disablement and demotion"). |
| `revokeAllForUserExcept(db, userId, keepSessionId, reason, at)` | `auth-sessions.repository.ts:75-88` | Profile phone change only: `server/services/phone-change.service.ts:223`, reason `phone_changed`, in the same transaction as the phone update. |

- `server/services/account-access.service.ts:11-19`: `disableAccount(userId, deps)` runs one transaction: 404 `not_found` if missing, 409 `default_admin_protected` if `is_default_admin`, then `setStatus(…, "disabled")` and `revokeAllSessions(…, "account_disabled")`. Its only callers are tests (`tests/integration/auth/otp-verify-session.test.ts:468,478`). It does **not** use `auditedTransaction`, takes no actor, and does not invalidate a Telegram binding.
- Absent: an enable or re-enable function, a promote, demote or role-assignment function. The decision log refers to "re-enable" as an existing concept (`.specs/decision-log.md:50`: a disabled account's favorites "become eligible again immediately on re-enable"), while `.specs/admin-accounts/spec.md` never defines a re-enable action.

## 4. The seed: `super` role, permissions and default admin

`server/database/seeds/index.ts`:

- `reconcilePermissionCatalog` (`:37-53`) runs **on every seed run**, before the versioned seeds (`:120`):
  - inserts every `PERMISSION_KEYS` row into `permissions` with `ON CONFLICT DO NOTHING` (`:38-41`);
  - inserts `{ name: "super", isSuper: true }` with `ON CONFLICT DO NOTHING` (`:42-45`). The conflict target is any unique index, so a renamed super role (still `is_super`) is left as it is through `roles_single_super_unique`;
  - selects the role by `is_super = true` (`:46`) and throws if it is missing (`:47`);
  - inserts `(super, key)` for **every** key with `ON CONFLICT DO NOTHING` (`:48-51`).
- `seedDefaultAdmin` (`:64-91`) is versioned seed `002-default-admin` (`:104-107`) and runs once, when no `seed_versions` row exists:
  - It returns early if any `is_default_admin` user exists (`:65-69`).
  - Without `DEFAULT_ADMIN_PHONE` it adds a warning and returns false, so the version is not recorded (`:70-73`).
  - It inserts the user with optional names and `is_default_admin = true`. On a phone conflict it only sets `is_default_admin = true` (`:76-85`): an existing **disabled** user with that phone would hit `users_default_admin_never_disabled`, and the user's `phone_verified_at` stays as it was.
  - It inserts `(user, super)` into `user_roles` with `ON CONFLICT DO NOTHING` (`:86-89`), with `assigned_by` null.
- `runSeeds` (`:115-138`) serializes on `pg_advisory_xact_lock(hashtext('perfume-shop-seed'))` (`:119`).
- When it runs: `just db-seed` (`justfile:56-57`), `just db-prepare` (`justfile:68`), and **every deploy** (`justfile:193`, step `seed`).
- **Would re-seeding undo panel edits?**
  - Permissions removed from `super`: **yes, they are re-granted on the next seed run, which means every deploy** (`:48-51`). Until that run, authorization reflects the removal, because only `role_permissions` is read.
  - `super` deleted: **yes, it is recreated** as a new role named `super` (with new id, all keys, and no members), because `reconcilePermissionCatalog` inserts it again (`:42-45`). The default admin's membership is not restored, since `002-default-admin` is already recorded.
  - `super` renamed: not undone (the insert conflicts on the single-super index).
  - Other roles, their permissions and every `user_roles` row: untouched. Tested in `tests/integration/database/seed.test.ts:81-94` (a `support` role survives) and `:96-108` (a newly added key is granted to `super` only; `support` keeps its single grant).
  - Default admin's `super` membership removed: **not restored** (versioned seed already done).
- Database protection: nothing in `server/database/migrations/0002_immutability-and-singletons.sql` covers `roles`, `role_permissions` or `user_roles` (a search for `roles`/`super` there finds nothing). Foreign keys: `role_permissions.role_id` is `ON DELETE CASCADE` (`identity.ts:145-147`). `user_roles.role_id` is `ON DELETE RESTRICT` (`:161-163`), so deleting a role that still has holders fails with a foreign-key error (23503) unless the memberships are removed first. `user_roles` has `assigned_by` and `assigned_at` (`:164-165`) and an index on `role_id` (`:167`). `roles.name` is unique and case-sensitive (`roles_name_unique`, `:129`); there is no trim or lower-case CHECK.

## 5. The permission catalog and labels

- `shared/constants/permissions.ts:4-50` lists 37 keys. Groups exist only as code comments: Users/accounts (6: `view-users`, `create-users`, `edit-users`, `disable-users`, `promote-admins`, `demote-admins`), Roles (2: `view-roles`, `manage-roles`), Products (8), Catalog taxonomy (4), Orders/fulfillment (3), Payments/wallet (7), Merchandising/content (3: `manage-discounts`, `moderate-reviews`, `manage-shop-content`), Settings/audit (4). `PermissionKey` is at `:52`, `SUPER_ROLE_NAME = "super"` at `:53`.
- The list matches `.specs/admin-accounts/spec.md:106-113` key for key and group for group.
- `i18n/locales/en.json` and `fa.json`: **no permission labels, descriptions or group names**. A case-insensitive search for `permission` finds only `admin.shell.forbiddenToast` (`en.json:348`) and `admin.session.forbiddenBody` (`:385`); no key such as `view-users` appears. The only related keys are the nav labels `admin.nav.items.discounts|users|roles` (`en.json:371,374,375`; `fa.json:371,374,375`: "تخفیف‌ها", "کاربران", "نقش‌ها") and nav group `people` ("People").

## 6. Discount schema

`server/database/schema/discounts.ts` (matches `0001_initial-schema.sql:657-686, 835-838, 930-932`):

- `discount_codes` (`:11-40`): `id`, `code` text NOT NULL, `percentage` smallint NOT NULL, `starts_at` and `ends_at` timestamptz **both NOT NULL**, `enabled` default true, `min_subtotal_toman` bigint nullable, `max_redemptions` integer nullable, `used_count` integer default 0, `created_by` uuid FK `users` (nullable, RESTRICT), `created_at`, `updated_at` (`$onUpdate`, `_helpers.ts:16-20`). There is no `updated_by` column.
  - The comment at `:8-10` says `used_count` counts **reserved + consumed** reservations, the cap is a database guarantee if increments are atomic, and the window is interpreted in `Asia/Tehran` by the application.
  - Indexes and CHECKs: `discount_codes_code_lower_unique` on `lower(code)` (`:29`); `code_trimmed` (`code = btrim(code) AND code <> ''`, `:30`); `percentage_range` 1-99 (`:31`); `window_order` `starts_at < ends_at` (`:32`); `min_subtotal_positive` (`:33`); `max_positive` (`:34`); `used_within_cap` `used_count >= 0 AND (max IS NULL OR used_count <= max)` (`:35-38`). This last CHECK means **an edit that lowers `max_redemptions` below the current `used_count` is refused by the database**.
  - There is no CHECK on code length or character set, and no index on `enabled`, the window or `created_at`.
- `discount_reservations` (`:45-72`): `discount_code_id` (RESTRICT), `user_id` (RESTRICT), `order_id` (RESTRICT), `status` (`reserved | consumed | released`, `shared/constants/database-enums.ts:82`), `created_at`, `resolved_at`.
  - Indexes: `discount_reservations_order_unique` (`:63`); `one_use_per_user_unique` on `(discount_code_id, user_id)` WHERE status IN (`reserved`, `consumed`) (`:64-66`). CHECK `resolved_matches_status` (`:67-70`).
  - There is no plain index on `discount_code_id`, so released rows for a code are not indexed by code.
- Orders keep a text snapshot (`server/database/schema/orders.ts:83-86`: `discount_code`, `discount_percentage`, `discount_qualifying_subtotal_toman`, `discount_toman`) with CHECKs at `:110-119`. There is **no FK from `orders` to `discount_codes`**; the link is only through `discount_reservations.order_id`.
- The foreign keys are all RESTRICT, so a code with any reservation cannot be deleted, and deletion is not required by the spec.
- Schema tests: `tests/integration/database/schema.test.ts:680-715` (case-insensitive unique, trimmed, percentage, window, cap, one use per user, release frees capacity).
- **No discount code exists anywhere else.** A case-insensitive search for `discount` in `server`, `app`, `shared` and `tests` (`*.ts`, `*.vue`) finds only the schema, enums, the `orders` snapshot columns, a comment in `server/repositories/payment-expiry.repository.ts:19`, nav/icon entries, a cart comment, and fixture `discount_toman` columns. There is no repository, service, Zod schema, endpoint, composable or page.
- Time handling: `shared/utils/format-date.ts:7-35` formats UTC instants in `Asia/Tehran` (`formatDate`, `formatTime`, `formatDateTime`). There is no helper that turns a Tehran wall-clock date/time into a UTC instant. `app/components/ui/date-picker/DatePicker.vue:14,28,45` models a `YYYY-MM-DD` string, uses the `persian` calendar for `fa`, and takes "today" from `getLocalTimeZone()` (the browser). It is not used by any page (a search for `DatePicker` in `app/` finds only its own file).

## 7. Admin Telegram subscriptions

- `server/database/schema/notifications.ts:109-139`: `admin_telegram_bindings` has `admin_user_id` (RESTRICT), `telegram_user_id`, `chat_id`, `phone_e164`, `status` (`active | stopped | invalidated`, `database-enums.ts:96`), `verified_at`, `ended_at`, `ended_reason`, `created_at`. It has partial unique indexes for one active binding per admin (`:129-131`) and per Telegram user (`:132-134`), and a CHECK that `ended_at` is null exactly when the status is `active` (`:135-138`). The comment at `:110-111` says "a phone change or demotion/disablement invalidates the binding".
- `server/repositories/admin-telegram-bindings.repository.ts:9-16`: `invalidateActiveForAdmin(db, adminUserId, reason, at)` sets `invalidated` and returns the binding id or null. It is the only function in the file.
- Its only caller is `phone-change.service.ts:222`, through `invalidateTelegramBinding` (`:232-245`), which also writes the audit event `telegram-binding.invalidate` / `admin_telegram_binding` with `changeSummary: { reason: "phone_changed" }`, directly through `insertAuditEvent` (not `auditedTransaction`).
- The bot, binding creation and stop do not exist. The notification worker passes `disabledTelegramSender` (`server/workers/notification-worker.ts:63`, `server/notifications/providers.ts:34`). The outbox sends to the `recipient` chat id stored on the row (`server/notifications/outbox.ts:58`), with no binding check at send time.
- `.specs/notifications/spec.md:101` requires disablement and demotion to invalidate the subscription. `disableAccount` does not do this.

## 8. User creation in the OTP sign-in flow

- `server/services/auth.service.ts:164-224` (`verifyOtp`), in one transaction: lock the phone, find the active login challenge, increment attempts, look the user up with `findByPhone` (`:179`), accept only if the code matches **and** the user is not disabled (`:181`), consume the challenge, then:
  - an existing user: mark the phone verified if `phone_verified_at` is null (`:195`);
  - otherwise: `insertVerified(tx, phone, at)` (`:197`), which inserts **only `phone_e164` and `phone_verified_at`**. Names stay null, the status defaults to `active`, `is_default_admin` to false, and there are no roles.
- Then it revokes this browser's previous session (`:201`) and inserts the new session under the policy of the current role state (`:203-217`).
- A new row therefore needs only a valid canonical `phone_e164`. An account created by an admin without `phone_verified_at` would get it set at its first OTP sign-in (`:195`). An admin-created account that already holds a role signs in under the admin policy from the first session.
- `requestOtp` (`:53-…`) takes the same path for registered, unregistered and disabled phones, skipping the provider for disabled ones (`:91-94`).

## 9. Audit actions and naming

- `server/services/admin-audit.service.ts:4-17`: `AuditEntry { action, entityType, entityId?, changeSummary?, reason? }`, with the comment "Stable action key, e.g. `brand.create`, `product.publish`". `auditedTransaction` (`:25-46`) writes `outcome: "success"` only, and skips the event when `audit` is null.
- Every action key in use (from a search for `action: "` and `action(` under `server/`):

| Action | Entity type | Where |
|---|---|---|
| `bottle-size.create`, `.enable`, `.disable`, `.delete`, `.prices` | `bottle_size` | `admin-bottle-sizes.service.ts:52,82,94,113,158` |
| `brand.create`, `.update`, `.delete` | `brand` | `admin-brands.service.ts:63,96,113` |
| `scent-note.create|update|delete`, `occasion.create|update|delete` | `scent-note`, `occasion` (the kind) | `admin-taxonomy.service.ts:57,82,113,130` |
| `product.create`, `.update`, `.publish`, `.archive`, `.restore`, `.availability` | `perfume` | `admin-products.service.ts:313,371,445,448,451,461` |
| `telegram-binding.invalidate` | `admin_telegram_binding` | `phone-change.service.ts:238` |

- The pattern is a kebab-case entity, a dot, and a verb. Entity types are snake_case table-like names, except that the taxonomy kinds stay kebab-case. The enable/disable pair already exists as `bottle-size.enable` / `bottle-size.disable`, with `changeSummary` carrying a small identifying field.
- No `user.*`, `role.*`, `account.*` or `discount.*` action exists.
- `.specs/audit-log/spec.md:15` describes the action field as "action/permission key", but the code uses `entity.verb` keys, not permission keys. `:17` requires auditing "discount changes", "role/permission changes" and "account disable/promote/demote". `:58` requires auditing Telegram binding invalidation.

## 10. Test factories and fixtures

- `tests/fixtures/` has `address-factory.ts`, `review-factory.ts` and `wallet-factory.ts`. Each inserts plain users: `address-factory.ts:39` (phone, verified, status), `review-factory.ts:40` (with names), `wallet-factory.ts:49`. Each also inserts an `orders` row with `discount_toman` (`address-factory.ts:67-68`, `review-factory.ts:68-69`, `wallet-factory.ts:70-71`).
- `tests/integration/support/catalog-fixtures.ts:124` defines `user(phone, status)`. The same folder holds `memory-storage.ts`.
- Admins and roles:
  - `tests/e2e/support/admin-session.ts:38-52`: upserts an active user, then either creates a role named `e2e-<phone>` with the given permission keys or uses the `is_super` role, and inserts `user_roles`. The cleanup at `:26-35` deletes roles and users and tolerates audit-event references.
  - `tests/integration/auth/otp-verify-session.test.ts:78-96` defines an inline `grantRole` helper (it creates a role and grants it to the user).
  - Admin service integration tests pass a plain `{ actorUserId, correlationId }` context with no role rows (e.g. `tests/integration/admin-brands.test.ts:18-19,31`).
  - `tests/integration/database/seed.test.ts:56-121` covers the seed.
- Absent: any role factory, admin factory or discount factory. Discount rows are created only inline in `schema.test.ts:684`.

## 11. Placeholder pages and nav entries

- `app/pages/admin/discounts.vue:1-8`, `users.vue:1-8` and `roles.vue:1-8` each set `definePageMeta({ permission })` (`manage-discounts`, `view-users`, `view-roles`) and render `<AdminPlaceholderPage nav-key="…" />`. That component renders only `AdminPageHeader` with the nav label and icon (`app/components/admin/AdminPlaceholderPage.vue:7-16`).
- `shared/constants/admin-nav.ts:51` `discounts` (merchandising, order 0, `manage-discounts`); `:54` `users` (people, order 0, `view-users`); `:55` `roles` (people, order 1, `view-roles`). Routes are `admin-discounts`, `admin-users` and `admin-roles` (`:30-31`).
- Icons: `app/components/admin/admin-nav-icons.ts:46,49,50` (`IconDiscount2`, `IconUsers`, `IconShieldLock`) with order values at `:19,22,23`.
- Matching spec rows: `.specs/admin-shell/spec.md:368,371,372`. The shell spec already uses `/admin/users?page=2` and `GET /api/v1/admin/users` in its scenarios (`:146,157,275`).
- Admin primitives available in `app/components/ui/`: accordion, alert-dialog, badge, button, calendar, card, data-table, date-picker, dialog, dropdown-menu (including `DropdownMenuCheckboxItem`), form, input, input-group, label, popover, select, separator, sheet, skeleton, sonner, switch, table, tabs, textarea, tooltip. **There is no `checkbox` primitive.** Admin compositions in `app/components/admin/` include `AdminSearchInput`, `AdminEmptyState`, `AdminPageHeader`, `AdminForbiddenAlert` and the `*FormDialog` / `*RowActions` patterns.

## 12. Figma

File `CC2UAvtrSVZeDoH9pWni5m` has four pages: `Design V1.0` (0:1), `Benchmark and Design Style Refrences` (1:2), `Landing` (8:2) and `Components` (33:12).

- `Design V1.0`: sections 00 Read me through 09 Order, all storefront flows.
- `Benchmark…`: storefront idea images and shop references.
- `Landing`: about 4,800 nodes. A name search for admin, discount, coupon, user, role, permission, dashboard and table finds only storefront checkout parts (`Checkout / Discount and gift wrap / Light|Dark`, `Discount field`, `Discount row`, `Discount amount`, `Money Discount`) and generic `Panel` layers.
- `Components`: storefront symbols only. It includes a storefront `Checkbox` (105:209), which is not an admin primitive.

**No admin frames exist for Discounts, Users, Roles or any other admin page**, which confirms the earlier check.

## 13. Spec and code disagreements

1. **Super role protection is not enforced by data or code.** `.specs/admin-accounts/spec.md:16,49` says `super` cannot be deleted and its permissions cannot be reduced. Nothing in the database blocks either, and the seed **repairs** them on the next deploy: it re-grants the keys, or recreates a fresh, member-less `super` if the role was deleted (section 4). Until then, authorization reflects the edit, because `is_super` is never read.
2. **"Acting admin holds `super`" cannot be checked from the actor.** The spec (`admin-accounts/spec.md:49,71-81`; `decision-log.md:88`) needs it, but `ResolvedSession` and `AdminActor` carry only permission keys (`session.service.ts:15-22`, `authorization.ts:42-46`).
3. **`disableAccount` writes no audit event and does not invalidate the Telegram binding.** `audit-log/spec.md:17`, `admin-accounts/spec.md:148-150`, `notifications/spec.md:101` and the schema comment `notifications.ts:110-111` require both. It is also not wired to any route.
4. **Demotion revocation.** The specs (`authentication/spec.md:227`, `admin-accounts/spec.md:220-224`) say demotion revokes the account's sessions, so the next call is a 401. A role removal in the database on its own leaves the session alive as a user session, and the integration test at `otp-verify-session.test.ts:482-491` asserts that 403 behavior. No demote workflow exists to add the revocation.
5. **Re-enable is named but not specified.** `decision-log.md:50` refers to "re-enable", but `admin-accounts/spec.md` defines no re-enable action, and no code exists.
6. **Discount window optionality.** `discounts/spec.md:15` says "Start/end values, if present, MUST satisfy start < end", which suggests optional bounds. The same sentence and the schema make both required (`starts_at`/`ends_at` NOT NULL, `discounts.ts:17-18`).
7. **"Successful-redemption limit" versus `used_count`.** `discounts/spec.md:17` calls the cap a "global successful-redemption limit", while `used_count` counts reserved + consumed (`discounts.ts:8-9`). This agrees with the reservation rule at `discounts/spec.md:46`, but a usage display that shows `used_count` includes pending reservations.
8. **Audit "action" wording.** `audit-log/spec.md:15` says "action/permission key", but the code uses `entity.verb` keys.
9. **Two phone canonicalizers.** `shared/utils/phone.ts` says it is "the one phone normalizer". The seed's `canonicalizeIranMobile` accepts fewer forms (section 1.3).
10. **Default-admin seed on an existing phone.** `authentication/spec.md:274-289` says the seed creates the default admin only when it does not exist. On a phone conflict, the seed marks an existing account as the default admin (`seeds/index.ts:84`) and would fail on the CHECK if that account were disabled. It does not change the account's names or status.
