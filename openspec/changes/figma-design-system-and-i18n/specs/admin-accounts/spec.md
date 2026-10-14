# Spec Delta

## ADDED Requirements

### Requirement: Admin account screens follow admin-panel UI rules

Screens that create, demote, disable, or delete admins and users MUST follow the admin-panel capability: shared imported tokens, shadcn-vue controls, stock shadcn-vue for undesigned admin-only controls, and responsive layout. Permission and role behavior in this capability is otherwise unchanged.

#### Scenario: Permitted admin opens role management

- **WHEN** an admin with the role-management permission opens role management
- **THEN** the screen uses shadcn-vue under the imported tokens and remains usable on a narrow viewport
