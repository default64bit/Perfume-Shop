# admin-accounts

## Purpose

How admins are created, which roles and permissions they hold, and how admins and normal users are disabled or deleted. The shared sign-in page and the seeded admin phone number stay in the authentication spec.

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

### Requirement: Each admin action has a permission

Every admin-panel action MUST have its own permission. Permissions MUST be assigned to roles. An admin MAY have multiple roles and MUST have at least one role. The admin's allowed actions MUST be the permissions of those roles combined.

#### Scenario: Admin uses an allowed action

- **WHEN** an admin runs an admin-panel action and one of their roles has that action's permission
- **THEN** the action is allowed

#### Scenario: Admin lacks the permission

- **WHEN** an admin runs an admin-panel action and none of their roles has that permission
- **THEN** the action is denied

#### Scenario: Last role would be removed

- **WHEN** a change would leave an admin with no roles
- **THEN** the change is rejected and the admin still has at least one role

### Requirement: Admins are created in the admin panel

An admin whose roles include the corresponding permission MUST be able to create a new admin, change an existing normal user into an admin, or create a new normal user. A newly created or newly promoted admin MUST be given at least one role.

#### Scenario: Permitted admin creates another admin

- **WHEN** an admin with the create-admin permission creates an admin and assigns at least one role
- **THEN** the new account is an admin with those roles

#### Scenario: Permitted admin promotes a normal user

- **WHEN** an admin with the corresponding permission changes an existing normal user into an admin and assigns at least one role
- **THEN** that user becomes an admin and keeps the ability to use the shop as a customer

#### Scenario: Permitted admin creates a normal user

- **WHEN** an admin with the corresponding permission creates a user as a normal user
- **THEN** the account is a normal user and is not an admin

### Requirement: Default admin cannot be deleted or disabled

The default admin MUST NOT be deleted or disabled. The account MUST stay active.

#### Scenario: Delete is requested for the default admin

- **WHEN** a delete of the default admin is requested
- **THEN** the default admin account remains

#### Scenario: Disable is requested for the default admin

- **WHEN** a disable of the default admin is requested
- **THEN** the default admin stays active and can still use the admin panel

### Requirement: Other admins can be disabled or deleted

An admin other than the default admin MUST be disableable or deletable by an admin who has the corresponding permission. A disabled admin MUST NOT be able to use the admin panel.

#### Scenario: Another admin is disabled

- **WHEN** an admin with the corresponding permission disables an admin who is not the default admin
- **THEN** that admin can no longer use the admin panel

#### Scenario: Disabled admin opens the admin address

- **WHEN** a disabled admin requests the admin panel address
- **THEN** the response is the 404 error page

### Requirement: Normal users can be disabled

A normal user MUST be disableable by an admin who has the corresponding permission. A disabled user MUST NOT be able to authenticate.

#### Scenario: Normal user is disabled

- **WHEN** an admin with the corresponding permission disables a normal user
- **THEN** that user can no longer sign in

### Requirement: Users with related data are soft-deleted

Deleting a user who has orders or any other related data MUST soft-delete that user. The user record and the related data MUST remain. A soft-deleted user MUST NOT be able to authenticate. A user with no orders and no related data MAY be deleted outright.

#### Scenario: User with an order is deleted

- **WHEN** an admin deletes a user who has an order or other related data
- **THEN** the user is soft-deleted, the order remains, and the user can no longer sign in

#### Scenario: User with no related data is deleted

- **WHEN** an admin deletes a user who has no orders and no related data
- **THEN** the user is deleted outright
