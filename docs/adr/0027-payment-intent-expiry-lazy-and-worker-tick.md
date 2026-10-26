# ADR-0027: Payment-intent expiry runs lazily and on a worker tick

- **Status:** Accepted
- **Date:** 2026-10-21
- **Deciders:** product owner (wayfinder map "User profile", ticket "Wallet top-up flow")

## Context

A payment intent (a wallet top-up now, a pending order's gateway remainder later) has a server-side deadline (`created + 15 minutes + 10 minutes x redirects`, ADR-0021 and the payments spec). Something must move an `open` intent past its deadline to `expired`, and open the reconciliation cases the payments spec requires for a redirect that never called back or an attempt whose verification started without an outcome. The repository has no general scheduler: Compose runs `app`, `notification-worker`, PostgreSQL, RustFS, GlitchTip, Caddy and one-shot ops jobs (ADR-0020), and the notification worker is already a long-lived process with a 2-second loop and a heartbeat. The system must not poll the payment provider (v1 rule), so expiry is a purely local database transition. Order expiry (a later effort) additionally releases wallet holds and discount reservations atomically, and must not depend on a shopper happening to visit.

## Decision

We will implement one idempotent service, `expireDueIntents()`, that:

1. selects `open` intents past `deadline_at`, moves each to `expired` with a conditional update (`WHERE status = 'open' AND deadline_at <= now()`), and in the same transaction opens a `no_callback` reconciliation case for an intent that had a redirect and no processable callback, or an `unknown` case for an unknown or crash-window attempt (verification started, no outcome);
2. never calls the payment provider;
3. runs **lazily** whenever an intent is read or touched (wallet read, callback, continue-payment), so a shopper never sees a stale `open` intent, and **on a one-minute tick inside the existing worker process**, so cases and (later) order expiry happen without a visit.

The worker keeps its notification responsibilities; the tick shares its pool, logging with correlation ids and heartbeat. The Orders effort reuses the same service and tick for order expiry and hold release.

## Alternatives considered

- Lazy only: simplest, but an intent nobody reads would never expire, reconciliation cases would not appear for the admin, and order holds (later) could stay held indefinitely.
- A separate Compose cron container or host cron: another moving part to deploy and monitor for one SQL transition; the worker already exists, has a heartbeat and shares the database config.
- Database-side scheduling (pg_cron or pg_notify timers): a new extension and operational surface; harder to test and to run the same code locally.
- Polling the provider to learn the outcome: forbidden in v1 and unnecessary for expiry.

## Consequences

- Positive: one code path, idempotent and safe to run concurrently (conditional update); no new service; local development and tests call the same function directly.
- Positive: the Orders effort inherits a proven expiry mechanism.
- Negative / trade-offs: the worker process now has a second duty, so its health check covers both; a stopped worker delays case creation and (later) hold release until the next lazy touch.
- Follow-ups: revisit if order expiry load or latency needs a finer tick; document the tick in `docs/architecture/local-development-deployment.md` when the first slice lands.
