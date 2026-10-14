# Spec Delta

## Purpose

Defines creating the PostgreSQL database when missing, applying schema, seeding baseline data, and verifying connectivity and seed state on deploy.

## ADDED Requirements

### Requirement: Create database if missing

Before migrations run, a script MUST connect to PostgreSQL and create the application database named by configuration when that database does not already exist. Creating an existing database MUST be a no-op success.

#### Scenario: Database does not exist

- **WHEN** the ensure-database script runs and the configured database name is absent on the server
- **THEN** the database is created and the script exits successfully

#### Scenario: Database already exists

- **WHEN** the ensure-database script runs and the configured database already exists
- **THEN** the script exits successfully without failing

### Requirement: Connectivity check

A check script MUST verify that the application can open a connection with `DATABASE_URL` (or the equivalent Compose-assembled URL). Failure to connect MUST exit non-zero.

#### Scenario: Database is reachable

- **WHEN** the connectivity check runs against a healthy Postgres with correct credentials
- **THEN** the check exits successfully

#### Scenario: Database is unreachable

- **WHEN** the connectivity check runs against a wrong host, port, or credentials
- **THEN** the check exits with a non-zero status

### Requirement: Seed baseline data

A seed script MUST insert baseline data required for the shop to boot when missing, without wiping existing shopper data on re-run. Baseline MUST include at least: seeded permissions, the super role with every permission, the default admin from `ADMIN_PHONE` (and optional `ADMIN_NAME`) when that admin does not exist, and the standard bottle sizes 10, 20, 30, 50, and 100 ml when those sizes are missing.

#### Scenario: First seed on empty database

- **WHEN** seed runs on a migrated empty database with `ADMIN_PHONE` set
- **THEN** permissions, super role, default admin, and standard bottle sizes exist afterward

#### Scenario: Seed is re-run

- **WHEN** seed runs again on an already seeded database
- **THEN** the script exits successfully and does not duplicate the default admin or destroy existing user orders

### Requirement: Verify seed after deploy

A verify script MUST confirm after seed that: a connection works; the default admin row exists for `ADMIN_PHONE`; the super role exists; at least one permission exists; and the five standard bottle sizes exist. Any missing check MUST fail the verify with non-zero exit.

#### Scenario: Seed verification passes

- **WHEN** verify runs after a successful seed
- **THEN** all required markers are found and verify exits successfully

#### Scenario: Default admin missing

- **WHEN** verify runs and no user with `ADMIN_PHONE` exists as the default admin
- **THEN** verify exits with a non-zero status

### Requirement: Deploy invokes ensure, seed, and verify

The deployment lifecycle in the `deployment` capability MUST call ensure-database, migrate, seed, and verify on every deploy. Operators MUST also be able to run ensure, seed, and verify individually through Just recipes.

#### Scenario: Operator runs db-check via Just

- **WHEN** an operator runs the Just recipe for database verification
- **THEN** the verify script runs and its exit code is returned to the operator
