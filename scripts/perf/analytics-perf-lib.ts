import { gzipSync } from "node:zlib";

/** The per-unit analytics budget (`.specs/admin-analytics/spec.md` "Performance budget"). */
export const BUDGET_P95_MS = 300;
/** The lazy chart chunk budget in gzip bytes (`.specs/admin-analytics/spec.md` "Performance"). */
export const CHART_CHUNK_BUDGET_BYTES = 75 * 1024;

/** Nearest-rank percentile: the value at rank ceil(p/100 * n) of the sorted sample. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) throw new Error("percentile needs at least one sample");
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length))) - 1]!;
}

export interface Summary {
  runs: number;
  p50: number;
  p95: number;
  max: number;
  withinBudget: boolean;
}

export function summarize(timesMs: readonly number[]): Summary {
  const p95 = percentile(timesMs, 95);
  return { runs: timesMs.length, p50: percentile(timesMs, 50), p95, max: Math.max(...timesMs), withinBudget: p95 <= BUDGET_P95_MS };
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * The scale seed and the budget run write to and read from a throwaway database. They refuse anything but an explicit
 * `APP_ENV=local`, a `*_perf` database name and a local host, so they can never touch staging or production.
 */
export function assertPerfDatabase({ appEnv, databaseUrl }: { appEnv: string | undefined; databaseUrl: string | undefined }): { database: string } {
  if (appEnv !== "local") throw new Error("Refusing to run: the analytics scale tooling needs APP_ENV=local to be set explicitly.");
  if (!databaseUrl) throw new Error("A perf database URL is required (PERF_DATABASE_URL).");
  const url = new URL(databaseUrl);
  if (!LOCAL_HOSTS.has(url.hostname)) throw new Error(`Refusing to run: ${url.hostname} is not a local host.`);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!/_perf$/.test(database)) throw new Error(`Refusing to run: database "${database}" does not end in _perf.`);
  return { database };
}

export const gzipBytes = (content: Uint8Array): number => gzipSync(content, { level: 9 }).length;
