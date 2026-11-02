import { writeFileSync } from "node:fs";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../server/database/schema";
import { MODULE_RANGE_KEYS, REPORT_KEYS, RANGE_PRESET_KEYS, STRIP_KEYS, STRIP_PERMISSIONS, REPORT_PERMISSIONS, type StripKey } from "../../shared/constants/analytics";
import { PERMISSION_KEYS } from "../../shared/constants/permissions";
import * as dashboard from "../../server/services/admin-dashboard.service";
import { getReport } from "../../server/services/admin-reports.service";
import { getStrip } from "../../server/services/admin-strips.service";
import { createAnalyticsCache } from "../../server/utils/analytics-cache";
import type { AdminActor } from "../../server/services/authorization";
import { BUDGET_P95_MS, assertPerfDatabase, summarize, type Summary } from "./analytics-perf-lib";

// Measures every Dashboard module, report and strip on the seeded scale database (`pnpm perf:seed`) and records the p95 per unit
// plus `EXPLAIN (ANALYZE, BUFFERS)` of the heaviest statements (`.specs/admin-analytics/spec.md` "Performance budget"; GitHub #380).
// Each run starts from an empty cache, so it measures the live queries, never the cache. Units are measured one at a time.
//
//   APP_ENV=local PERF_DATABASE_URL=postgresql://…/perfume_shop_perf pnpm perf:budget [--runs 20] [--out docs/perf/analytics-budget.md]

assertPerfDatabase({ appEnv: process.env.APP_ENV, databaseUrl: process.env.PERF_DATABASE_URL });
const arg = (name: string, fallback: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1]! : fallback;
};
const RUNS = Number(arg("runs", "20"));
const OUT = arg("out", "docs/perf/analytics-budget.md");
const EXPLAIN_TOP = Number(arg("explain", "12"));

// Every statement the units run, with its time; the slowest are explained afterwards.
interface Statement {
  text: string;
  values: unknown[];
  ms: number;
}
const statements: Statement[] = [];
let recording = false;
const originalQuery = pg.Client.prototype.query as (...args: unknown[]) => unknown;
(pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown }).query = function (this: unknown, ...args: unknown[]) {
  const config = args[0];
  const text = typeof config === "string" ? config : (config as { text?: string })?.text;
  // node-postgres takes the bind values as the second argument, with a config object or a plain string alike.
  const values = (Array.isArray(args[1]) ? args[1] : (config as { values?: unknown[] })?.values) as unknown[] | undefined;
  const begun = performance.now();
  const record = () => {
    if (recording && text) statements.push({ text, values: Array.isArray(values) ? values : [], ms: performance.now() - begun });
  };
  // `pool.query` hands the client a callback; a checked-out client or a transaction gets a promise.
  const last = args.at(-1);
  if (typeof last === "function") {
    args[args.length - 1] = (...done: unknown[]) => {
      record();
      return (last as (...a: unknown[]) => unknown)(...done);
    };
    return originalQuery.apply(this, args);
  }
  const result = originalQuery.apply(this, args);
  if (result instanceof Promise) {
    return result.then((value) => {
      record();
      return value;
    });
  }
  return result;
};

const pool = new pg.Pool({ connectionString: process.env.PERF_DATABASE_URL, max: 4 });
const db = drizzle(pool, { schema, casing: "snake_case" });
const permissions = [...PERMISSION_KEYS];
const actor: AdminActor = { userId: crypto.randomUUID(), permissions, isSuper: true, has: () => true };
const one = async (sql: string) => (await pool.query(sql)).rows[0] as Record<string, string>;
const [{ id: productId }, { id: discountId }, { id: promotionId }] = await Promise.all([
  one("SELECT id FROM perfumes WHERE slug = 'perf-1'"),
  one("SELECT id FROM discount_codes WHERE code = 'PERF1'"),
  one("SELECT id FROM promotions LIMIT 1"),
]) as [Record<string, string>, Record<string, string>, Record<string, string>];

interface Unit {
  kind: "module" | "report" | "strip";
  name: string;
  run: () => Promise<unknown>;
}
const units: Unit[] = [];
const deps = () => ({ db, cache: createAnalyticsCache() });
const moduleCalls: Record<string, [(d: ReturnType<typeof deps>, a: AdminActor, range: unknown) => Promise<unknown>, readonly string[]]> = {
  "sales-summary": [dashboard.getSalesSummary, MODULE_RANGE_KEYS],
  "sales-trend": [dashboard.getSalesTrend, ["last-7-days", "last-30-days", "this-month", "last-month"]],
  "order-pipeline": [dashboard.getOrderPipeline, MODULE_RANGE_KEYS],
  "payment-health": [dashboard.getPaymentHealth, MODULE_RANGE_KEYS],
  "top-perfumes": [dashboard.getTopPerfumes, MODULE_RANGE_KEYS],
  customers: [dashboard.getCustomers, MODULE_RANGE_KEYS],
  "new-accounts": [dashboard.getNewAccounts, MODULE_RANGE_KEYS],
  cancellations: [dashboard.getCancellations, MODULE_RANGE_KEYS],
  wallet: [dashboard.getWalletModule, MODULE_RANGE_KEYS],
  "discounts-promotions": [dashboard.getDiscountsPromotions, MODULE_RANGE_KEYS],
  reviews: [dashboard.getReviewsModule, MODULE_RANGE_KEYS],
};
units.push({ kind: "module", name: "needs-attention", run: () => dashboard.getNeedsAttention({ db }, actor) });
for (const [name, [call, ranges]] of Object.entries(moduleCalls)) for (const range of ranges) units.push({ kind: "module", name: `${name} · ${range}`, run: () => call(deps(), actor, range) });
const twoYearsAgo = new Date(Date.now() - 2 * 365 * 86_400_000).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
for (const key of REPORT_KEYS) {
  for (const range of RANGE_PRESET_KEYS) units.push({ kind: "report", name: `${key} · ${range}`, run: () => getReport(deps(), actor, key, { range }) });
  // The widest range the page allows, which is the heaviest per-day fold.
  units.push({ kind: "report", name: `${key} · custom 2 years`, run: () => getReport(deps(), actor, key, { from: twoYearsAgo, to: today }) });
}
const stripIds: Partial<Record<StripKey, string>> = { product: productId, discount: discountId, promotion: promotionId };
for (const key of STRIP_KEYS) units.push({ kind: "strip", name: key, run: () => getStrip(deps(), actor, key, stripIds[key] ? { id: stripIds[key] } : {}) });
void REPORT_PERMISSIONS;
void STRIP_PERMISSIONS;

interface Result extends Summary {
  unit: Unit;
  /** The slowest occurrence of each distinct statement the unit ran, heaviest first. */
  heavy: Statement[];
}
const results: Result[] = [];
// One pass over every unit first, so the numbers below are steady state (warm buffers), not a cold start.
for (const unit of units) await unit.run();
recording = true;
for (const unit of units) {
  await unit.run(); // warm-up: planner and connection, not the cache (each call builds a new one)
  const times: number[] = [];
  statements.length = 0;
  for (let i = 0; i < RUNS; i++) {
    const begun = performance.now();
    await unit.run();
    times.push(performance.now() - begun);
  }
  const byText = new Map<string, Statement>();
  for (const s of statements) if (/^\s*(with|select)/i.test(s.text) && s.ms > (byText.get(s.text)?.ms ?? 0)) byText.set(s.text, { ...s });
  results.push({ ...summarize(times), unit, heavy: [...byText.values()].sort((a, b) => b.ms - a.ms) });
  process.stdout.write(`${results.at(-1)!.withinBudget ? "ok  " : "SLOW"} ${unit.kind.padEnd(6)} ${unit.name.padEnd(44)} p95 ${results.at(-1)!.p95.toFixed(0).padStart(5)} ms\n`);
}
recording = false;

// EXPLAIN ANALYZE of the statements that were slowest within their units, heaviest first (deduplicated by text).
// EXPLAIN takes no bind parameters, so the recorded values are written into the statement as literals.
const literal = (client: pg.PoolClient, value: unknown) => (value === null || value === undefined ? "NULL" : typeof value === "number" || typeof value === "bigint" ? String(value) : client.escapeLiteral(value instanceof Date ? value.toISOString() : String(value)));
const inline = (client: pg.PoolClient, text: string, values: unknown[]) => text.replace(/\$(\d+)/g, (_, n: string) => literal(client, values[Number(n) - 1]));
const candidates = results.flatMap((r) => r.heavy.slice(0, 3).map((statement) => ({ unit: r.unit, ...statement }))).sort((a, b) => b.ms - a.ms);
const seen = new Set<string>();
const explained: { unit: Unit; ms: number; text: string; plan: string }[] = [];
for (const { unit, text, values, ms } of candidates) {
  if (seen.has(text) || explained.length >= EXPLAIN_TOP) continue;
  seen.add(text);
  const client = await pool.connect();
  try {
    const plan = await client.query(`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF) ${inline(client, text, values)}`);
    explained.push({ unit, ms, text, plan: plan.rows.map((row) => row["QUERY PLAN"]).join("\n") });
  } catch (error) {
    explained.push({ unit, ms, text, plan: `EXPLAIN failed: ${(error as Error).message}` });
  } finally {
    client.release();
  }
}

const counts = (await pool.query("SELECT (SELECT count(*) FROM orders) o, (SELECT count(*) FROM orders WHERE paid_at IS NOT NULL) p, (SELECT count(*) FROM users) u, (SELECT count(*) FROM perfumes) f")).rows[0] as Record<string, string>;
const missed = results.filter((r) => !r.withinBudget);
const lines: string[] = [
  "# Analytics budget measurement",
  "",
  `Generated by \`pnpm perf:budget\` (${new Date().toISOString().slice(0, 10)}) on the seeded scale database: ${Number(counts.o).toLocaleString("en")} orders (${Number(counts.p).toLocaleString("en")} paid), ${Number(counts.u).toLocaleString("en")} users, ${Number(counts.f).toLocaleString("en")} perfumes.`,
  `Each unit ran ${RUNS} times from an empty cache after one warm-up, one at a time, against PostgreSQL on the same machine. Budget: p95 ≤ ${BUDGET_P95_MS} ms.`,
  "",
  `**${results.length} units measured, ${missed.length} over budget.**`,
  "",
  "| Kind | Unit | p50 ms | p95 ms | max ms | Within budget |",
  "|---|---|---:|---:|---:|---|",
  ...results.map((r) => `| ${r.unit.kind} | ${r.unit.name} | ${r.p50.toFixed(0)} | ${r.p95.toFixed(0)} | ${r.max.toFixed(0)} | ${r.withinBudget ? "yes" : "**no**"} |`),
  "",
  `## EXPLAIN (ANALYZE, BUFFERS) of the ${explained.length} heaviest statements`,
  "",
  ...explained.flatMap((e, i) => [`### ${i + 1}. ${e.unit.kind} \`${e.unit.name}\` — ${e.ms.toFixed(0)} ms in the run`, "", "```sql", e.text.trim(), "```", "", "```", e.plan, "```", ""]),
];
writeFileSync(OUT, lines.join("\n"));
console.log(`\n${results.length} units, ${missed.length} over ${BUDGET_P95_MS} ms p95. Wrote ${OUT}`);
await pool.end();
process.exit(missed.length === 0 ? 0 : 1);
