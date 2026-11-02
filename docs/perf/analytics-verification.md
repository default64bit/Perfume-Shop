# Analytics final verification (GitHub #380)

Status on 2026-11-02. Detail and `EXPLAIN (ANALYZE, BUFFERS)` of the heaviest statements: [analytics-budget.md](analytics-budget.md).

| Criterion | Status |
|---|---|
| Development-only seed at planned scale | Done: `pnpm perf:seed` (3 years, exactly 300 paid orders/day, 200k users, 2k perfumes, about 1.8M history rows). Refuses anything but `APP_ENV=local`, a local host and a `*_perf` database. |
| Every unit ≤ 300 ms p95 | **Nearly met.** 152 of 156 measured units pass. The 4 that miss are all the widest range a user can enter (custom, 2 years): Sales 323 ms, Products 405 ms, Orders 300 ms (borderline), Payments 302 ms (borderline). Indexes (migration 0026), parallel reads (ADR-0030 amended) and a rewrite of the Sales split query got there; what is left is the heavy item and payment-attempt joins over 220k paid orders. |
| Chart chunk ≤ 75 KB gzip | Met: 51.4 KB gzip in one file, not in the entry (`pnpm build && pnpm perf:chart-chunk`). |
| Real mid-range phone (draw ≤ 100 ms, touch) | Not done: needs the owner's device. |
| Full Vitest and Playwright suites | Not run here by instruction; CI runs them. |

Next steps if the 2-year range must also fit: a `sales_daily` rollup (ADR-0030 fallback) for Sales and Products figures, or narrowing the longest allowed custom range. Parallel reads need `shm_size: 256mb` on the Postgres container (set in `compose.yaml`); with Docker's 64 MB default, parallel hash joins failed with "could not resize shared memory segment".
