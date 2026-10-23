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

## Open items (not blocking the build)

Owner sign-off of Persian copy and the "Shopper" label; the Checkout/Orders effort (applying codes, which makes usage counts non-zero); the audit-log page rendering `discount.*`, `role.*` and `user.*`; the future Dashboard effort.
