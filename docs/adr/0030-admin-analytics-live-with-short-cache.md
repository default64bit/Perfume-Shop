# ADR-0030: Admin analytics are computed live with a short in-process cache; no rollups in v1

- **Status:** Accepted
- **Date:** 2026-11-01
- **Deciders:** Product owner; Admin Dashboard and shop analytics wayfinder map (GitHub #344, ticket #351)

## Context

The Dashboard modules, the Reports page and the analytics strips (`.specs/admin-dashboard/spec.md`, `.specs/admin-analytics/spec.md`) show about 45 metrics. All of them come from first-party data the shop already stores: orders and their state history, payment attempts, refunds, the wallet ledger, discounts, users, reviews and favorites.

The research estimate puts every one of them within the cost of live indexed SQL, or SQL with a short cache, at the planned scale:
- 3 years of data;
- 300 paid orders a day;
- 200k users;
- about 2k perfumes.

Comparisons with the previous period run "down to the same clock time", which needs filters at the level of instants, not days. The app runs as one container. The map forbids:
- a new service;
- a time-series or OLAP database;
- a job queue.

## Decision

1. **Every v1 metric is computed live** from the base tables on request. There are no rollup tables, so there is no backfill or correction job.
2. **Two indexes** ship with the build: `order_state_history (to_state, created_at)` and `payment_attempts (redirected_at)`. More are added only when measurement asks for them.
3. **A bounded in-process cache** is keyed by unit (module, report or strip) + range + bucket. Its entries live 60 s when the range includes today and 1 h when the range ended before today. Permission is checked **before** the cache is read, and entries are shared between admins because results depend on nothing else.
4. **Now metrics are never cached.** These are the queue counts, orders in each status, money owed, perfume and account totals, and the other present-moment figures.
5. **Each analytics query runs under a 5 s statement timeout, and a unit's independent queries run in parallel.** Analytics reads use their own small pool (8 connections) opened with `statement_timeout = 5s`, so a unit costs about its slowest query instead of the sum of all of them. A timeout fails only that unit. (Amended 2026-11-02 from a single transaction with `SET LOCAL`, after the scale measurement in GitHub #380.) Parallel reads see no common snapshot, which is acceptable for figures that are already up to 60 s old. The Postgres container needs `shm_size: 256mb` (set in `compose.yaml`) because parallel hash joins use shared memory.
6. **Budget:** each unit answers in ≤ 300 ms p95 on seeded data at the planned scale, checked with `EXPLAIN ANALYZE` in the effort's final verification pass.
7. **The client** refetches on focus with a 60 s `staleTime`. There is no polling.

## Alternatives considered

- **Daily rollup tables now.** They would bring a backfill and correction job, plus partial-day complexity for "same clock time" comparisons, with no measured need.
- **A time-series or OLAP database** (TimescaleDB, ClickHouse). Forbidden by the map; far more operations than the data needs.
- **A shared cache** (Redis). Not needed with one container.
- **No cache.** Fine for the data, but repeated Dashboard loads by several admins would repeat the heaviest queries.

## Consequences

- **Positive:**
  - comparisons are exact;
  - closed days never change;
  - no job keeps derived data correct;
  - nothing new to deploy.
- **Negative / trade-offs:**
  - figures for a range including today can be up to 60 s old, which the "Updated HH:MM" label makes visible;
  - the cache is per process;
  - heavy reports cost real queries on a cache miss.
- **Revisit when:**
  - the measured budget is missed. First an index, then an append-only, event-dated `sales_daily` rollup on the worker's hourly branch, amending this ADR;
  - the app runs more than one container, when the cache must be shared or dropped;
  - catalog view recording ships, when view metrics need a counts-only daily rollup that runs before the 35-day purge.
