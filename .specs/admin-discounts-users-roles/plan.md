# Admin Discounts, Users and Roles: build plan and test plan

Status: planning artifact for the wayfinder map "admin Discounts, Users and Roles pages" (GitHub #191, final ticket). Implementation is a separate step. Specs: `.specs/admin-discounts/spec.md`, `.specs/admin-roles/spec.md`, `.specs/admin-users/spec.md`, and the amended `.specs/discounts/spec.md`, `.specs/admin-accounts/spec.md`, `.specs/authentication/spec.md`, `.specs/audit-log/spec.md`, `docs/architecture/data-model.md`, `CONTEXT.md`; decisions in the "Admin Discounts, Users and Roles" sections of `.specs/decision-log.md`; code facts in `docs/research/admin-discounts-users-roles-readiness.md` on branch `research/admin-discounts-users-roles-readiness`; the chosen editor in `docs/prototypes/role-permission-editor.html` on branch `prototype/role-permission-editor`.

## Constitution check

- **Minimal first:** three list pages, two detail pages, dialogs for simple records; counts-only discount usage; no new columns; one migration of indexes plus one trigger.
- **Security (Principle VII):** every handler guarded (`requirePermission`, `requireAnyPermission`, new `requireAllPermissions`); the actor's `isSuper` read per request; never-on-oneself and super rules on every account action; default-admin protection; super role protected in service and database; sessions revoked and Telegram invalidated on disable and demote; Zod at every boundary; Origin/CSRF on mutations; all mutations audited in the same transaction.
- **Accessible, surface-aware UI (Principle VI):** stock shadcn primitives on admin tokens (Table, Dialog, AlertDialog, Switch, Select, Badge, Calendar); RTL and LTR; light and dark; navigation semantics in the permission editor.
- **Layering (ADR-0005):** handlers validate and authorize, services decide, repositories own SQL; Vue Query feature composables; list state in the URL.
- **Time and money:** UTC storage, `Asia/Tehran` business time for discount windows, integer Toman.

## Assumptions and dependencies

- **One reviewed migration** (`just db-generate admin-discounts-users-roles`, SQL inspected, tests, committed): `users_created_idx`, `roles_name_normalized_unique`, an index on `discount_reservations (discount_code_id, status)`, and the super-role protection trigger. No column changes. The migration must check that no two existing role names collide after trimming and lower-casing.
- No new package. The date-and-time input is built on the existing Reka calendar; no `Checkbox` primitive is needed (the editor uses `Switch`).
- Checkout does not exist: discount usage is always zero in practice until it ships; tests use factory reservations.
- Owner-unapproved: Persian copy for `admin.discounts.*`, `admin.roles.*`, `admin.permissions.*`, `admin.users.*`; the "Shopper" label (glossary exception).
- The seed keeps working after the trigger (it only inserts); a test proves it.

## Build tasks (small, ordered; each ends green on typecheck, lint and its tests)

| # | Task | Depends on |
| --- | --- | --- |
| 1 | Foundations: the migration above; `requireAllPermissions`; the actor's `isSuper`; `DomainError` codes (`duplicate_code`, `limit_below_usage`, `field_locked`, `super_role_protected`, `permission_prerequisites`, `own_account`, `super_required`, `phone_in_use`, `last_role`, `account_disabled`); user, admin, role and discount factories | none |
| 2 | Permission catalog in `shared/`: groups, the prerequisite map with closure and "needed by" helpers, fa/en labels and hints, and the catalog completeness test | none |
| 3 | Discounts API: list with derived status and usage counts, create, save with locked fields and limit check, enable, disable, delete, `discount.*` audit | 1 |
| 4 | Admin date-and-time input (Persian calendar in `fa`, 24-hour time, `Asia/Tehran`) with unit tests around Tehran midnight | none |
| 5 | Discounts page: list, filters, URL state, dialog with usage header and locked fields, disable confirm, delete | 3, 4 |
| 6 | Roles API: list, one role with members, create, save with prerequisite validation and super protection, delete refused with members, `role.*` audit | 1, 2 |
| 7 | Roles pages: list and role page with the variant-B editor, super and read-only states, self-edit confirm, delete | 2, 6 |
| 8 | Users read API: list with search and filters, one user with session count | 1 |
| 9 | Users list page | 8 |
| 10 | Account actions API: names, disable and re-enable (extend `disableAccount` with audit, Telegram invalidation, own and super rules), `user.update|disable|enable` audit | 1, 8 |
| 11 | Access API: create (shopper or admin), promote, edit roles, demote with session revocation and Telegram invalidation; locks and audit; the demotion 401 test and the scoped raw-role-edit test | 1, 6, 10 |
| 12 | User page: account and access cards, links, edit-names dialog, disable/enable confirms, New user dialog, Make admin, Edit roles, Remove admin access | 7, 9, 10, 11 |
| 13 | Verification pass: e2e and axe matrix, guard matrix, cross-browser subset, acceptance walkthrough; results recorded in this file | all |

Tasks 1, 2 and 4 can start at once. After 1: 3, 6, 8 in parallel. Tasks that share files do not run at the same time: 3 and 5 share discount files; 6 and 7 share roles files; 8, 10 and 11 share the users service and repository; 10 and 11 both touch account sessions and Telegram invalidation.

## Test plan

Layers as for earlier efforts: unit, component, real-PostgreSQL integration (skipped when `TEST_DATABASE_ADMIN_URL` is not set), Playwright with axe at 1440 and 390 px in `fa` and `en`, light and dark, and a tagged `@cross-browser` subset.

- **Guard and permission matrix:** every endpoint for guest 401, shopper 403, admin missing each required key 403 (each of the three keys for creating an admin, both keys for demotion), admin with keys 200; pages give the admin 404 without their page permission; Origin/CSRF on every mutation; `no-store` everywhere.
- **Super and default-admin rules:** a non-super actor cannot grant or remove super, disable, enable, demote or edit the roles of a super account; nobody can remove the default admin's super membership, disable or demote it; no admin can act on their own account; the super role cannot be renamed, reduced or deleted through the API or raw SQL; the seed still succeeds and re-grants new keys.
- **Sessions and Telegram:** disable revokes every session and invalidates the binding with both audit events; demotion revokes sessions so the next admin call is 401 and the panel shows "session ended"; role edits revoke nothing and apply on the next request; promotion applies the admin session policy on the next request; enable restores no session.
- **Concurrency:** concurrent role delete and role assignment; two admins changing one user's roles; a discount limit change racing a reservation insert; `stale_version` on roles and discounts.
- **Discounts:** status at window boundaries in `Asia/Tehran`; case-insensitive uniqueness; locked fields after a reservation (including a released one); limit below usage; delete never-used only.
- **Roles:** prerequisite closure, "needed by", clear-group keeping cross-group needs, server `permission_prerequisites`; the catalog completeness test; names unique after trim and case.
- **Users:** search by phone (Persian digits) and by name (Yeh/Kaf variants); filters; create with an existing phone returns its id; `last_role`; disabled accounts cannot be promoted but can be demoted.
- **UI:** URL round trips; dialogs with focus return; the permission editor in RTL and LTR and at phone width; read-only and super states; the self-edit confirm; Jalali date and time entry; axe with zero violations.
- **Acceptance walkthrough (task 13):** on a fresh database with the default admin, create a "Support" role (the editor ticks prerequisites), create a shopper by phone, promote them with Support, sign in as them and see only the allowed sections, edit the role to remove a permission and see it disappear on the next request, demote them and see the session-ended dialog, re-enable a disabled shopper; create a discount code with a Tehran window, see it Scheduled, disable and delete it.

## Verification

Task 13 (slice 13, GitHub #212). Everything below was run on 2026-10-24 on the branch `develop` after slice 12 and the sticky admin top bar (`d383996`), on a Linux workstation (WSL2) with the local PostgreSQL container, **Node v24.22.1** (the supported runtime) and the repository-pinned pnpm through corepack. The integration tests ran with `TEST_DATABASE_ADMIN_URL` set to the local server (each suite creates and drops its own throwaway database from the committed migrations). Browser runs used the Playwright-started `nuxt dev` server on port 3100 with `NUXT_SMS_PROVIDER=mock` and the local `perfume_shop` database, with uniquely tagged rows.

### Run and passed

| What | Command | Result |
| --- | --- | --- |
| Type check | `pnpm typecheck` | exit 0 |
| Unit, component and real-PostgreSQL integration | `pnpm test` with `TEST_DATABASE_ADMIN_URL` set | 237 files passed, 1 skipped, 3 failed; 3,525 tests passed, 26 skipped, 1 failed. The three failing files (`admin-product-editor`, `shop-product-card`, `deploy-dry-run`) are outside this effort, failed on the 10 s hook and test timeouts under the full run, and passed (75 tests) when re-run on their own |
| Acceptance walkthrough on a fresh database | `tests/integration/admin-discounts-users-roles-walkthrough.test.ts` (throwaway database, migrations only) | passed: see "Walkthrough" below |
| Effort integration contracts | `admin-discounts`, `admin-roles`, `admin-users-read`, `admin-users-actions`, `admin-users-access` | 5 files, 134 tests passed |
| Discounts page, both dialogs and the confirm, 1440 and 390 px, `fa` and `en`, light and dark, axe (colour contrast excluded, as in every axe check of this suite), zero violations | `tests/e2e/admin-discounts.spec.ts` | 16 passed (8 functional, 8 axe) |
| Roles list, editor, super role and delete confirm, same 8 combinations | `tests/e2e/admin-roles.spec.ts` | 17 passed (9 functional, 8 axe) |
| Users list, same 8 combinations | `tests/e2e/admin-users.spec.ts` | 15 passed (7 functional, 8 axe) |
| User page and its Edit roles and Remove admin access dialogs, same 8 combinations; every account action, the hidden actions, New user and "Open that account", "already changed", and the session-ended dialog after a demotion | `tests/e2e/admin-user-page.spec.ts` | 18 passed (10 functional, 8 axe) |
| Guard matrix of the effort: every one of the 20 endpoints answers a guest 401, a signed-in shopper 403, an admin without the keys 403, and an admin holding exactly its keys is let past (reads 200); each key of the multi-key endpoints is needed; every mutation answers a foreign, cross-site or missing `Origin` 403 `csrf_rejected`; every answer is `private, no-store`; own-account, super, default-admin and super-role rules over HTTP and by raw SQL; the pages answer the admin 404 without their permission | `tests/e2e/admin-discounts-users-roles-guards.spec.ts` | 12 passed |
| Existing admin guard matrix (every handler listed, one key alone, the multi-key endpoints), menu and gate | `admin-guard-matrix`, `admin-menu`, `admin-gate` specs | 37 passed (27, 3 and 7) |
| Cross-browser subset (`@cross-browser`): the New code, New user, reason and Edit roles dialogs open, trap focus, close with Escape and return focus; the permission editor keeps focus on the group, switch or Allow all button the keyboard used | `tests/e2e/admin-discounts-users-roles-cross-browser.spec.ts` | 4 passed in Chromium, 4 passed in Firefox |

The Chromium Playwright runs above total 119 tests. In one full run `admin-user-page.spec.ts` failed once: the test clicked **New user** before the list had finished loading, so the click landed on a button the page then replaced. The tests now wait for the list rows first (as the cross-browser spec does), and the whole file was re-run green.

### Walkthrough

`admin-discounts-users-roles-walkthrough.test.ts` runs the plan's acceptance walkthrough from an empty database through the real services, the session resolver and PostgreSQL:

1. The default admin (a real session, resolved from the database) builds a "Support" role. The editor's prerequisite ticks are applied (Adjust wallets brings View wallets); the same role without View wallets is refused with `422 permission_prerequisites`.
2. They create a shopper by phone (Persian digits accepted) and promote them with Support (`user.create`, `user.promote`).
3. The new admin signs in and holds exactly Support's permissions: `view-users`, `edit-users`, `moderate-reviews` and `view-wallets` are let through, `manage-discounts` and `manage-roles` answer 403.
4. Support loses `moderate-reviews`: the next request is 403 for it while the session lives and other keys still work (`role.update`).
5. They are demoted with a reason: the session is revoked, the next call is `401 unauthenticated`, the account is a shopper with no roles, and after signing in again it gets 403 on admin keys (`user.demote`).
6. A disabled shopper is re-enabled: their session stays revoked, none is restored, and a new sign-in works (`user.disable`, `user.enable`, each with its reason).
7. A discount with a Tehran window (`2026-09-01 00:00` Tehran is `2026-08-31T20:30Z`) is Scheduled, appears under the Scheduled filter, is disabled, refuses a delete with a stale version (`409 stale_version`) and is then deleted (`discount.create`, `discount.disable`, `discount.delete`).

The audit trail lists exactly those ten actions in order, with the reasons recorded and no phone numbers.

### Not run, and why

- **WebKit.** WebKit cannot start on this host: system libraries are missing (`libevent`, `libgstreamer-plugins-bad`, `libflite`, `libavif` and others, which Playwright lists). Installing system packages was not done. The tagged subset ran in Chromium and Firefox only; the WebKit run is open, and only this effort's four tests were run in Firefox, not the whole `@cross-browser` subset of earlier efforts.
- **A browser-level walkthrough on a fresh database.** The walkthrough above is at the service level on a fresh database, as in the earlier efforts. Each screen is covered by the Playwright specs, which share the development database with tagged rows; no single Playwright script moves from the role editor through the shopper's sign-in to the Discounts page in one session. The pieces that need a browser are covered separately: the editor's prerequisite ticks (`admin-roles.spec.ts`), promotion and the session-ended dialog after a demotion (`admin-user-page.spec.ts`), the Jalali entry of a Tehran window (`admin-discounts.spec.ts`).
- **Colour contrast.** Excluded from every axe run. The dev server's own axe check logged contrast warnings for the destructive buttons (Disable account, Remove admin access) and the breadcrumb on the user page; no manual contrast review was done.
- **Persian copy.** Every `admin.discounts.*`, `admin.roles.*`, `admin.permissions.*` and `admin.users.*` string and the "Shopper" label are drafted and **unapproved** (listed in `i18n/unapproved.md`); no native-speaker review happened.
- **Usage counts beyond zero.** Checkout does not exist, so discount usage is built from factory reservations in the integration tests and no browser test applies a code.
- **Lint.** `eslint` reports four errors, all in files this effort did not touch (`app/pages/index.vue`, `tests/integration/catalog-cart-check.test.ts`, `tests/integration/reviews-write.test.ts`); the files of this effort are clean.

### Findings recorded along the way

- The user page needed to know whether the viewing admin is super, which the session does not say, so `GET /api/v1/admin/users/{id}` returns `viewerIsSuper` and `GET /api/v1/admin/options/roles` returns it too (the specs list the endpoints; the response shapes grew by one field).
- A role checklist inside a dialog failed axe (`listitem`) when its list carried `role="group"`; the group is now the wrapper and the list keeps its own semantics.

## Open items (not blocking the build)

Owner sign-off of Persian copy and the "Shopper" label; the Checkout/Orders effort (applying codes, which makes usage counts non-zero); the audit-log page rendering `discount.*`, `role.*` and `user.*`; the future Dashboard effort.
