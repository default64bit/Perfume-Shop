# admin-accounts

## Scope

Phase: **v1**. This feature is included in the first release.


## Purpose

How admins are created and demoted, which roles and permissions they hold, and how non-default accounts are disabled. Account deletion is not supported in v1; accounts are retained to preserve order, payment, wallet, review, and audit history. Permissions are seeded, not created in the panel. The shared sign-in dialog (and its `/sign-in` fallback page) and the seeded admin phone number stay in the authentication spec. The admin panel's route guard, layout and menu live in `.specs/admin-shell/spec.md`.

## Requirements

### Requirement: Super role holds every permission

The system MUST have a default super role that has every admin-panel permission. That role MUST be assigned to the default admin. When a new permission is added, the super role MUST receive it as well. The super role MUST NOT be deleted, and a permission MUST NOT be removed from it.

#### Scenario: Default admin is seeded

- **WHEN** the default admin is created
- **THEN** that admin is assigned the super role and the super role includes every current permission

#### Scenario: A new admin action is introduced

- **WHEN** a new admin-panel permission is added
- **THEN** the super role includes that permission without a manual grant

#### Scenario: Someone tries to delete the super role

- **WHEN** a delete of the super role is requested
- **THEN** the role remains

### Requirement: Permissions are seeded

Permissions MUST be seeded into the permissions table at startup. The admin panel MUST NOT create permissions. A new permission MUST be added by inserting it into the permissions table, and the super role MUST then include it.

#### Scenario: Admin tries to create a permission

- **WHEN** anyone attempts to add a permission through the admin panel
- **THEN** no new permission is created

#### Scenario: A permission row is added

- **WHEN** a new permission is inserted into the permissions table
- **THEN** the super role includes that permission

### Requirement: Roles can be created, edited, and deleted

An admin who has the corresponding permission MUST be able to create a role, assign permissions to it, edit it, and delete it. Deleting or editing the super role MUST still obey the super-role rules: it cannot be deleted, renamed, or have its permission set reduced, enforced in the service and by a database trigger. Deleting a role MUST NOT leave an admin with no roles; v1 enforces this strictly by refusing to delete a role while **any** account holds it. A role's permissions MUST satisfy the permission prerequisite map in `.specs/admin-roles/spec.md`. The admin surfaces are specified in `.specs/admin-roles/spec.md` and `.specs/admin-users/spec.md`. Assigning the `super` role to an account is more restricted than ordinary role assignment: the acting admin MUST already hold the `super` role as well as pass the normal `manage-roles` and account-promotion checks. Possessing `manage-roles` through a custom role alone MUST NOT permit assigning `super`.

#### Scenario: Permitted admin creates a role

- **WHEN** an admin with the role-management permission creates a role and assigns permissions to it
- **THEN** the role exists with those permissions

#### Scenario: Permitted admin edits a role

- **WHEN** an admin with the role-management permission edits a role other than the super role
- **THEN** the role's name and permission assignments change to the submitted values

#### Scenario: Permitted admin deletes a role

- **WHEN** an admin with the role-management permission deletes a role other than the super role, and every admin who held it still has another role
- **THEN** the role is deleted

#### Scenario: Delete would remove an admin's last role

- **WHEN** deleting a role would leave an admin with no roles
- **THEN** the delete is rejected and that admin still has at least one role

#### Scenario: Role still has members

- **WHEN** an admin deletes a role that any account still holds, even if every holder has another role
- **THEN** the delete is rejected with `in_use` and the member count

#### Scenario: A custom-role admin attempts to grant super

- **GIVEN** an admin has `manage-roles` but does not hold the `super` role
- **WHEN** they attempt to assign the `super` role to any account
- **THEN** the server rejects the assignment and no role membership changes

#### Scenario: A super admin grants super

- **GIVEN** the acting admin holds `super` and passes the normal account-promotion checks
- **WHEN** they assign `super` to another eligible account
- **THEN** the assignment succeeds and an audit event records the actor, target, and outcome

### Requirement: Each admin action has a permission

Every admin-panel action MUST have its own permission. Permissions MUST be assigned to roles. An admin MAY have multiple roles and MUST have at least one role. The admin's allowed actions MUST be the permissions of those roles combined. The v1 permission seed MUST include `view-shop-settings`, `manage-delivery-settings`, and `manage-gift-wrap-settings` for the corresponding settings actions; the super role MUST receive them under the standard seeded-permission rule.

#### Scenario: Admin uses an allowed action

- **WHEN** an admin runs an admin-panel action and one of their roles has that action's permission
- **THEN** the action is allowed

#### Scenario: Admin lacks the permission

- **WHEN** an admin runs an admin-panel action and none of their roles has that permission
- **THEN** the action is denied

#### Scenario: Last role would be removed

- **WHEN** a change would leave an admin with no roles
- **THEN** the change is rejected and the admin still has at least one role

### Requirement: V1 permission catalog is seeded and granular

The v1 permission catalog MUST be defined in code/migrations and seeded; permission definitions cannot be created or edited through the admin UI. At minimum, seed permissions for the following distinct action groups. Where one row names multiple related resources, each independently protected action MUST have an explicit permission key rather than relying only on client visibility:

- **Users/accounts:** `view-users`, `create-users`, `edit-users`, `disable-users`, `promote-admins`, `demote-admins`. There is no `delete-users` permission or account-deletion API in v1.
- **Roles:** `view-roles`, `manage-roles` (create/edit/delete roles and assign permissions, subject to super-role rules).
- **Products:** `view-products`, `create-products`, `edit-products`, `publish-products`, `archive-products`, `manage-product-availability`, `manage-product-prices`, `manage-product-images`, `import-catalog` (the whole catalog import: preview, commit, template, images and publishing a complete perfume; see `.specs/admin-catalog-import/spec.md`).
- **Catalog taxonomy:** `manage-bottle-sizes`, `manage-brands`, `manage-scent-notes`, `manage-occasions`.
- **Orders/fulfillment:** `view-orders`, `manage-order-fulfillment` (advancing fulfillment states, recording a tracking code, and the audited pre-shipment delivery destination/contact correction defined in `.specs/orders/spec.md`), `review-cancellation-requests`.
- **Payments/wallet:** `issue-refunds`, `view-refund-destinations`, `view-wallets`, `view-wallet-transactions`, `adjust-wallets`, `view-payment-reconciliation`, `resolve-payment-reconciliation`.
- **Merchandising/content:** `manage-discounts`, `moderate-reviews`, `manage-shop-content` (About, policy-page copy, FAQ entries/order, contact details, messaging links, physical address, and social profiles), `manage-blog` (Blog articles, Blog categories, `blog` media uploads/previews, and the editor's Perfume picker; `.specs/admin-blog/spec.md`). Homepage product-slider selection is not admin-configurable in V1.
- **Settings/audit:** `view-shop-settings`, `manage-delivery-settings`, `manage-gift-wrap-settings`, `view-audit-log`.

Every admin API action MUST enforce its required permission server-side even if the related UI control is absent or hidden. Sensitive reads require permission checks as well as mutations. The `super` role MUST contain every seeded permission. Adding a protected action requires adding its permission definition, granting it to `super`, and testing both granted and denied behavior.

#### Scenario: An admin invokes an action without permission

- **WHEN** an authenticated admin calls a protected endpoint without its required permission
- **THEN** the server denies the action with 403 `forbidden` without performing any mutation, regardless of frontend visibility

#### Scenario: A caller without a valid session invokes an admin endpoint

- **WHEN** a request with no valid, unexpired session calls an admin endpoint
- **THEN** the response is 401 `unauthenticated` and nothing is performed

#### Scenario: An admin opens a page whose permission they lack

- **WHEN** an admin opens the address of an admin page whose entry permission (see `.specs/admin-shell/spec.md`) is not among their effective permissions
- **THEN** the response is the 404 error page, and the page's menu entry is not shown to them

#### Scenario: New seeded permission is introduced

- **WHEN** a new permission is added to the canonical catalog
- **THEN** it is seeded, granted to `super`, and covered by authorization tests

### Requirement: Disabled admins lose all access and sessions

Disabling an admin MUST prevent all sign-in, not merely hide the admin panel. All active sessions for that account MUST be revoked. If the person should remain a shopper, the account MUST be demoted to a normal user instead of disabled. Accounts are never deleted in v1; the default admin remains protected by the non-disable/non-demote rules.

#### Scenario: Disabled admin tries to sign in

- **WHEN** a disabled admin requests or submits an OTP
- **THEN** the account cannot establish an authenticated session and the response does not leak sensitive account state

### Requirement: Administrative audit log is append-only and protects sensitive data

All admin mutations and designated sensitive operations MUST write an audit event containing actor, action, affected entity, timestamp, outcome, a safe changed-field summary, and a request/correlation identifier when available. Wallet adjustments MUST include the mandatory reason. Audit events MUST be append-only through application APIs; admins MUST NOT edit or delete them through the panel.

The audit log MUST record refund completion, wallet adjustments, role and permission changes, security-sensitive account changes, shop-setting changes, and reads/exports of full refund destinations. Audit payloads MUST NOT contain OTP values, secrets, gateway authentication data, or full refund destination values. Audit-log access MUST require `view-audit-log`; refund destination access MUST require `view-refund-destinations` and create a separate access audit event without copying the destination into the log.

#### Scenario: Admin reads a refund destination

- **WHEN** an admin with refund-destination permission reads the stored full destination
- **THEN** access is granted and an audit event is written without the full destination value

#### Scenario: Admin tries to edit an audit entry

- **WHEN** an admin attempts to alter or delete an existing audit event through the application
- **THEN** the operation is unavailable or denied and the original record remains unchanged



### Requirement: Admins are created in the admin panel

Creating a normal user requires `create-users`. Creating a new admin requires `create-users`, `promote-admins`, and `manage-roles` to assign at least one role. Promoting an existing normal user requires `promote-admins` and `manage-roles` to assign at least one role. A newly created or newly promoted admin MUST have at least one role before the operation commits.

#### Scenario: Permitted admin creates another admin

- **WHEN** an admin with `create-users`, `promote-admins`, and `manage-roles` creates an account, assigns at least one role, and marks it as an admin
- **THEN** the new account is an admin with those roles

#### Scenario: Permitted admin promotes a normal user

- **WHEN** an admin with `promote-admins` and `manage-roles` changes an existing normal user into an admin and assigns at least one role
- **THEN** that user becomes an admin and keeps the ability to use the shop as a customer

#### Scenario: Permitted admin creates a normal user

- **WHEN** an admin with `create-users` creates a user as a normal user
- **THEN** the account is a normal user and is not an admin

### Requirement: An admin can be changed into a normal user

An admin with `demote-admins` and `manage-roles` MUST be able to change another admin into a normal user. The default admin MUST NOT be changed into a normal user. A demoted admin MUST lose admin-panel access and MUST keep the ability to use the shop as a customer.

#### Scenario: Permitted admin demotes another admin

- **WHEN** an admin with `demote-admins` and `manage-roles` changes an admin who is not the default admin into a normal user
- **THEN** that account is a normal user and can no longer use the admin panel

#### Scenario: Demote is requested for the default admin

- **WHEN** a request would change the default admin into a normal user
- **THEN** the default admin remains an admin

### Requirement: Default admin cannot be disabled

The default admin MUST NOT be disabled or demoted. The account MUST stay active. Account deletion is unavailable for all accounts in v1.

#### Scenario: Disable is requested for the default admin

- **WHEN** a disable of the default admin is requested
- **THEN** the default admin stays active and can still use the admin panel

### Requirement: Non-default accounts can be disabled but never deleted

An admin other than the default admin MUST be disableable by an admin who has `disable-users`. Disabling an account prevents all sign-in and MUST revoke all existing sessions; a disabled account cannot use the admin panel or authenticated storefront features. If shopper access should continue, an admin with the required permissions must demote the person to a normal user instead. Account records are retained; there is no hard-delete or soft-delete operation or `deleted` account status in v1.

#### Scenario: Another admin is disabled

- **WHEN** an admin with the corresponding permission disables an admin who is not the default admin
- **THEN** all of that admin's sessions are revoked, they cannot sign in, and they cannot use the admin panel or authenticated storefront features

#### Scenario: Disabled admin opens the admin address

- **WHEN** a disabled admin requests the admin panel address
- **THEN** the response is the 404 error page

#### Scenario: Admin is disabled or demoted while the panel is open

- **GIVEN** an admin has the panel open
- **WHEN** another admin disables or demotes them and their next admin API call is made
- **THEN** the call fails with 401 `unauthenticated` because their sessions were revoked, the panel shows the "session ended" dialog, and a reload of the admin address returns the 404 error page

### Requirement: Normal users can be disabled

A normal user MUST be disableable by an admin who has the corresponding permission. A disabled user MUST NOT be able to authenticate.

#### Scenario: Normal user is disabled

- **WHEN** an admin with the corresponding permission disables a normal user
- **THEN** that user can no longer sign in

### Requirement: A disabled account can be re-enabled

An admin with `disable-users` MUST be able to re-enable a disabled account with a recorded reason. Re-enabling sets the status to `active`, restores no session (the person signs in again), keeps any admin Telegram binding invalidated until it is verified again, and keeps the account's roles, so a re-enabled admin is an admin again. It is audited as `user.enable`.

#### Scenario: Disabled admin is re-enabled

- **GIVEN** a disabled admin who still holds a role
- **WHEN** an authorized admin re-enables the account
- **THEN** the person can sign in again and regains admin access through the kept role

### Requirement: Account actions are never on oneself and super is protected

An admin MUST NOT disable, re-enable, promote, demote or change the roles of their **own** account (`own_account`). Disabling, re-enabling, demoting or changing the roles of an account that holds the `super` role MUST require the acting admin to hold `super` as well (`super_required`), the same rule as granting `super`. The default admin's `super` membership MUST NOT be removed, so at least one super admin always exists. A disabled account MUST NOT be promoted; a disabled admin MAY be demoted. An admin with `manage-roles` MAY assign another admin any role other than `super`, even one with permissions the actor does not hold; such assignments are audited. Removing an admin's last role is not a role edit: it MUST go through demotion.

#### Scenario: Custom-role admin acts on a super admin

- **GIVEN** an acting admin who does not hold `super`
- **WHEN** they disable, demote or change the roles of an account that holds `super`
- **THEN** the request is denied and nothing changes

#### Scenario: Admin edits their own roles

- **WHEN** an admin with `manage-roles` changes the roles of their own account
- **THEN** the request is denied, which also prevents self-escalation

### Requirement: Account records are retained; disabling is the only account deactivation action

V1 MUST NOT expose any hard-delete or soft-delete operation for customer or admin accounts. The `delete-users` permission MUST NOT be seeded and no account-deletion API or UI action may exist. An authorized admin may disable a non-default account; disabling revokes its sessions and prevents authentication while retaining the account and all related history. The default admin cannot be disabled. Account status in v1 is `active` or `disabled` only.

#### Scenario: Admin attempts account deletion

- **WHEN** an admin attempts to delete any customer or admin account
- **THEN** no deletion operation is available and the account record remains intact

#### Scenario: Admin disables a normal account

- **WHEN** an admin with `disable-users` disables a non-default account
- **THEN** its sessions are revoked, it can no longer authenticate, and its account/order/payment/wallet/review/audit history remains intact
