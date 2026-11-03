# admin-roles

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Roles** destination (`/admin/roles`, `/en/admin/roles`; nav key and route `roles`; English label "Roles", Persian «نقش‌ها», as already in `i18n/locales/fa.json`): the roles list, the role page with its permission editor, role deletion, the protection of the super role, the permission prerequisite map and labels, and the `/api/v1/admin/roles*` API. The role and permission rules (seeded catalog, super role, at least one role per admin, who may grant super) are owned by `.specs/admin-accounts/spec.md`. Assigning roles to people happens on the user page (`.specs/admin-users/spec.md`).

Source decisions: the wayfinder map "admin Discounts, Users and Roles pages" (GitHub #191) and its tickets: Code and design readiness (#192), Roles: list, lifecycle and permission semantics (#194), Role permission editor (#195, prototype on branch `prototype/role-permission-editor`). Decision record: `.specs/decision-log.md` ("Admin Discounts, Users and Roles").

## Purpose

Let admins build roles from the seeded permissions without creating useless combinations, see who holds each role, and never be able to break the super role.

## Terms

- **Super role**: the one `roles.is_super` row; shown as "Super admin" / «مدیر کل»; always holds every permission.
- **Prerequisite**: a permission another permission cannot be held without (the map below).
- **Member**: an account holding the role.

## Requirements

### Requirement: Roles list

`/admin/roles` MUST render, for an admin holding `view-roles` (others get the admin 404), an `AdminPageHeader` titled "Roles" with a **New role** button (only with `manage-roles`), a search box (debounced, contains-match on the name) and a server-driven table with Previous/Next pagination (20 rows). Columns: Name (the super role with a "Super admin" badge), Permissions ("12 of 39"; the super role always "39 of 39"), Members (count), Last updated. Order: the super role first, then names alphabetically (case-insensitive), then `id`. A row click opens the role page. States as for other admin lists. *(2026-11-03)* The toolbar ends with the Table | Cards switch of `admin-shell` "Table and card views"; each role is a stat card whose name links to the role page and covers the whole card, with the Super admin badge, "N of M" permissions as the headline, the member count and the updated date.

### Requirement: Role page

`/admin/roles/new` (`manage-roles`) and `/admin/roles/[id]` (`view-roles`) show the role name field, the permission editor and, for an existing role, a read-only **Members** list (name and local LTR phone, each linking to the user page) with the hint "Roles are given to people from their user page". An admin with `view-roles` but not `manage-roles` sees everything disabled with "You can view roles but not change them." The footer has **Save role** (enabled once something changed), **Reset**, and for an existing non-super role **Delete**. After create the page navigates to the role's URL.

### Requirement: Permission editor (variant B)

The editor is a two-pane layout:

- **Group list** at inline-start: the 8 groups of the catalog (Users and accounts, Roles, Products, Catalog, Orders, Payments and wallets, Merchandising and content, Settings and audit), each with an "n/m" count of allowed permissions, as navigation with `aria-current` on the selected group. Below `md` it becomes a horizontally scrolling row above the pane.
- **Permission pane**: the selected group's permissions as rows: label, one-line hint, and a shadcn `Switch` at inline-end labelled by the permission. Above the rows: "Allow all in group" or, when all are on, "Clear group".
- **Prerequisites:** switching a permission on also switches on its prerequisites (transitively). A permission that another switched-on permission needs cannot be switched off; its row shows "Can't turn off: needed by …". "Clear group" keeps any permission in the group that another group still needs.
- **Super role:** every switch on and disabled, with "The Super admin role always has every permission. It cannot be renamed, reduced or deleted."; no Save, Reset or Delete.
- **Self-edit:** when the actor holds the role and saving would remove permissions they hold only through it, Save first opens an AlertDialog "Remove your own access?" listing what they would lose, with **Keep editing** and **Save anyway**.

#### Scenario: Ticking a permission ticks what it needs

- **WHEN** an admin switches on "Change prices"
- **THEN** "Edit products" and "View products" are switched on too, and "View products" cannot be switched off while either is on

#### Scenario: Editing your own role

- **GIVEN** an admin who holds the role "Catalog manager" and no other role granting `manage-roles`
- **WHEN** they switch off "Manage roles" and save
- **THEN** the confirm lists "Manage roles"; after Save anyway the role is saved and their menu loses Roles editing on the next request

### Requirement: Permission prerequisite map

The map lives in `shared/` beside the permission catalog and is enforced by both the editor and the server. A saved role MUST contain every prerequisite of every permission it holds; otherwise the server answers `422 permission_prerequisites` listing the missing pairs, and never adds keys silently.

| Permission | Needs |
|---|---|
| `create-users`, `edit-users`, `disable-users`, `promote-admins`, `demote-admins` | `view-users` |
| `manage-roles` | `view-roles` |
| `create-products`, `edit-products`, `publish-products`, `archive-products`, `manage-product-availability`, `import-catalog` | `view-products` |
| `manage-product-prices`, `manage-product-images` | `edit-products` |
| `manage-order-fulfillment`, `review-cancellation-requests`, `issue-refunds`, `view-refund-destinations` | `view-orders` |
| `view-wallet-transactions`, `adjust-wallets` | `view-wallets` |
| `resolve-payment-reconciliation` | `view-payment-reconciliation` |
| `manage-delivery-settings`, `manage-gift-wrap-settings` | `view-shop-settings` |

The catalog permissions (`manage-bottle-sizes`, `manage-brands`, `manage-scent-notes`, `manage-occasions`), `manage-discounts`, `moderate-reviews`, `manage-shop-content`, `view-audit-log` and `view-analytics` have none. `view-analytics` ("View reports" / «مشاهدهٔ گزارش‌ها», added 2026-11-01 by `.specs/admin-analytics/spec.md`) sits in the Orders group after `review-cancellation-requests`. It opens the Reports page only; each report also needs its source key. No default role gets it except the super role, and the next seed grants it to the super role. Every rule stays inside its group except two: the refund permissions of "Payments and wallets" (`issue-refunds`, `view-refund-destinations`) need `view-orders` from "Orders", so "Allow all in group" on Payments and wallets also switches on View orders and "Clear group" on Orders keeps it while a refund permission is on. A test MUST fail if a new catalog key is added without a group, a label in both locales and an entry decision for the map. Action-level rules that need several keys at once (for example creating an admin) are enforced by the endpoints, not by this map.

### Requirement: Permission labels

Each of the 39 keys and the 8 groups has a label and a one-line hint in `fa` and `en` under `admin.permissions.*`, taken from the prototype as drafted copy flagged unapproved. Keys are never shown raw in the UI.

### Requirement: Role names

Names are trimmed, 2–40 characters, and unique case-insensitively (`409 duplicate_name`), enforced by a unique index on `lower(btrim(name))`. The super role's name is fixed (`super` in storage) and is never shown raw: the UI shows "Super admin" / «مدیر کل».

### Requirement: Super role protection

The super role cannot be renamed, lose a permission or be deleted: the service answers `409 super_role_protected`, and a database trigger refuses deleting the `is_super` role and deleting any `role_permissions` row of it. The seed keeps inserting new keys for the super role; with the trigger in place its re-grant is only a backstop for newly added keys.

### Requirement: Delete

A role can be deleted only while **no account holds it** (`409 in_use` with `memberCount`); members are first moved from their user pages. The super role is never deletable. Deletion removes its permission rows (existing cascade) and writes the audit event.

#### Scenario: Role still held

- **GIVEN** a role held by two admins
- **WHEN** an admin deletes it
- **THEN** the response is `409 in_use` with `memberCount: 2` and the page says "Can't delete: 2 admins hold this role. Remove it from them first."

### Requirement: When changes take effect

Permissions are re-read on every request (`authentication` spec), so a role edit applies to every holder on their next request; no session is revoked. After a successful save the page invalidates the editor's own session query so their menu updates at once.

### Requirement: Concurrency and audit

Save and delete send `expectedUpdatedAt`; a mismatch answers `409 stale_version` with the current role. The service locks the role row. Audit events in the same transaction: `role.create` (name, permissions), `role.update` (old and new name, `added` and `removed` permissions), `role.delete` (name, permissions).

### Requirement: The actor knows whether it is super

The server-side admin actor gains `isSuper`, read per request from the actor's `user_roles` joined to `roles.is_super`, for the rules in `admin-users` that only a super admin may grant, remove or act on super.

## API contract

Handlers under `/api/v1/admin/roles`, `cache-control: private, no-store`, Zod-validated, mutations under the Origin/CSRF guard.

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /api/v1/admin/roles?q=&page=` | `view-roles` | List: items `{ id, name, isSuper, permissionCount, memberCount, updatedAt }` |
| `GET /api/v1/admin/roles/{id}` | `view-roles` | One role: adds `permissions[]`, `members[{ id, name, phoneE164 }]`, `heldByYou` (the requesting admin holds it) and `exclusiveToYou[]` (its permissions they hold through no other role, for the self-edit confirm); create and save answer the same document |
| `POST /api/v1/admin/roles` | `manage-roles` | Create `{ name, permissions }` |
| `PUT /api/v1/admin/roles/{id}` | `manage-roles` | Save `{ name, permissions, expectedUpdatedAt }` |
| `DELETE /api/v1/admin/roles/{id}` | `manage-roles` | Delete (with `expectedUpdatedAt`) |

Errors: `409 duplicate_name`, `409 super_role_protected`, `409 in_use`, `422 permission_prerequisites` (`{ missing: [{ key, needs }] }`), `409 stale_version`, `404 not_found`, `400 validation_failed` (unknown keys, name bounds). The catalog, groups, labels and prerequisite map come from `shared/` and i18n; there is no catalog endpoint.

## Data and code notes

- Migration: unique index `roles_name_normalized_unique` on `lower(btrim(name))`; trigger function refusing `DELETE` on `roles` where `is_super` and on `role_permissions` whose role is super (and an `UPDATE` of `roles.name`/`is_super` on the super row).
- `AdminActor` gains `isSuper` (authorization service); guard tests cover it.
- New `DomainError` codes: `super_role_protected`, `permission_prerequisites`; `duplicate_name` and `in_use` already exist.
- A role factory under `tests/fixtures`.

## Out of scope

- Creating or editing permissions in the panel (forbidden); assigning roles from the role page; bulk role edits; a search box inside the editor.

## Verification and acceptance

- **Integration:** list order and counts; create/update/delete with each error; the trigger refuses deleting super or its permission rows even through raw SQL; the seed still runs after the trigger; prerequisite validation; `stale_version`; audit contents; a role edit takes effect on the holder's next request.
- **Unit:** prerequisite closure, "needed by", clear-group keeping cross-group needs; catalog completeness test.
- **E2E (axe, `fa`/`en`, light/dark, 1440/390):** list, editor groups and switches, super read-only, view-only admin, self-edit confirm, delete refused with members.

## Constitution check

- **VII. Security:** super protected in service and database; prerequisites validated on the server; per-request permissions; audited changes.
- **VI. Accessible UI:** stock `Switch`, navigation semantics for the group list, labelled switches, RTL-safe logical sides.

## Assumptions and open items

- Permission labels, hints and group names are drafted and unapproved.
- The prototype's layout is accepted; spacing and copy may change.
