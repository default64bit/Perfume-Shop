# Analytics final verification (GitHub #380)

Status on 2026-11-02. Detail and `EXPLAIN (ANALYZE, BUFFERS)` of the heaviest statements: [analytics-budget.md](analytics-budget.md).

| Criterion | Status |
|---|---|
| Development-only seed at planned scale | Done: `pnpm perf:seed` (3 years, exactly 300 paid orders/day, 200k users, 2k perfumes, about 1.8M history rows). Refuses anything but `APP_ENV=local`, a local host and a `*_perf` database. |
| Every unit ≤ 300 ms p95 | **Not met.** 145 of 156 measured units pass. 11 miss, all wide ranges of Sales (90 days, this year, 2 years), Products (same), Orders (same) and Payments (this year, 2 years). Indexes were added first (migration 0026); the rest needs the next ADR-0030 step or a change in how a unit's queries run. |
| Chart chunk ≤ 75 KB gzip | Met: 51.4 KB gzip in one file, not in the entry (`pnpm build && pnpm perf:chart-chunk`). |
| Real mid-range phone (draw ≤ 100 ms, touch) | Not done: needs the owner's device. |
| Full Vitest and Playwright suites | Not run here by instruction; CI runs them. |

Why the misses are structural: a long-range report runs 8 to 10 statements one after another on one transaction connection, each scanning 100k to 330k rows at 40 to 180 ms even from an index. A `sales_daily` rollup would cover the Sales figures only; Products, Orders and Payments read order items, state history and payment attempts.
