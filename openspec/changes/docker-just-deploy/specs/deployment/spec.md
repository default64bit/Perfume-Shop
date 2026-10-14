# Spec Delta

## Purpose

Defines how the perfume shop is run and deployed with Docker Compose and project Just recipes, including the ordered deploy lifecycle.

## ADDED Requirements

### Requirement: Compose stack runs app and PostgreSQL

The project MUST provide a Docker Compose stack that runs at least a PostgreSQL service and the Nuxt application service. The application MUST obtain database credentials from environment variables, not hardcoded secrets in the image.

#### Scenario: Operator starts the stack

- **WHEN** an operator starts the Compose stack with the documented Just recipe or Compose command
- **THEN** PostgreSQL and the application containers are running and the application can reach PostgreSQL using `DATABASE_URL`

### Requirement: Just recipes cover run and deploy

The project MUST provide a Just `justfile` with recipes that at minimum cover: installing/preparing local deps when needed, starting the stack for development or local run, building images, deploying (or recreating) the stack, viewing logs, stopping the stack, ensuring the database, seeding, and verifying database readiness. Recipe names MUST be documented in the justfile comments or a short usage header.

#### Scenario: Operator lists recipes

- **WHEN** an operator runs `just` (or `just --list`)
- **THEN** the recipes for run, deploy, logs, stop, db-ensure, db-seed, and db-check are listed

#### Scenario: Operator deploys with Just

- **WHEN** an operator runs the deploy recipe
- **THEN** the Compose stack is brought up and the deploy lifecycle from this capability runs before the app serves traffic

### Requirement: Deploy lifecycle order

On every deploy, the system MUST execute these steps in order before serving the application:

1. Ensure the PostgreSQL database exists (create if missing), per `database-ops`
2. Apply schema/migrations
3. Seed baseline data
4. Verify database connectivity and that seed completed successfully
5. Start or continue serving the application

If step 1–4 fails, deploy MUST fail and the application MUST NOT be treated as successfully deployed.

#### Scenario: Deploy succeeds

- **WHEN** PostgreSQL is reachable, migrations apply, seed succeeds, and verification passes
- **THEN** the application is served and deploy exits successfully

#### Scenario: Deploy verification fails

- **WHEN** seed verification fails during deploy
- **THEN** deploy exits with a non-zero status and does not report success

### Requirement: Environment file drives Compose

Compose and Just recipes MUST read configuration from `.env` (with `.env.example` documenting every required variable). Required variables include at least: Postgres user, password, database name, host, port, assembled or equivalent `DATABASE_URL`, `NUXT_SESSION_PASSWORD`, `ADMIN_PHONE`, and `SMS_PROVIDER`.

#### Scenario: Operator copies example env

- **WHEN** an operator creates `.env` from `.env.example` and fills required values
- **THEN** the documented Just/Compose commands can start the stack without missing-variable failures for those required keys
