import { sql } from "drizzle-orm";
import type { Db } from "../database/types";
import { MODULE_RANGE_KEYS, type ModuleRangeKey } from "../../shared/constants/analytics";
import { DASHBOARD_MODULES, NEEDS_ATTENTION_ROWS, SALES_SUMMARY_KEY, dashboardModule, needsAttentionRowPermission, type DashboardModuleDefinition } from "../../shared/constants/dashboard-modules";
import { CHART_STYLES, salesSummarySchema, type ChartStyle, type DashboardPreferences, type NeedsAttentionModule, type NeedsAttentionRow, type SalesSummary } from "../../shared/schemas/admin-dashboard";
import { defaultLayout, isModuleVisible, repairLayout, visibleEntries } from "../../shared/utils/dashboard-layout";
import { countNeedsActionParts, countRefundsAwaitingBankDetails, oldestPaidAwaitingSince, oldestRefundAwaitingSince } from "../repositories/admin-orders.repository";
import { findPreferences, upsertRange } from "../repositories/admin-dashboard.repository";
import { countPendingReviews, oldestPendingReviewSince } from "../repositories/admin-reviews.repository";
import { countPending as countPendingRequests, oldestPendingSince as oldestPendingRequestSince } from "../repositories/cancellation-requests.repository";
import { countNewUnpurged, oldestNewUnpurgedSince } from "../repositories/contact-messages.repository";
import { countNeedsReview, oldestNeedsReviewSince } from "../repositories/reconciliation-cases.repository";
import { resolveRange } from "../../shared/utils/business-calendar";
import { salesTotals } from "../repositories/admin-sales.repository";
import { analyticsCache, analyticsTtl, type AnalyticsCache } from "../utils/analytics-cache";
import { DomainError } from "../utils/domain-errors";
import type { AdminActor } from "./authorization";

const isRange = (value: unknown): value is ModuleRangeKey => typeof value === "string" && (MODULE_RANGE_KEYS as readonly string[]).includes(value);
const isStyle = (value: unknown): value is ChartStyle => typeof value === "string" && (CHART_STYLES as readonly string[]).includes(value);

/**
 * The signed-in admin's Dashboard (`GET /api/v1/admin/account/dashboard`): the stored arrangement repaired
 * leniently, or the computed default when nothing is stored, then filtered to the modules the admin may see.
 * Ranges come back with each offered module's default filled in; a stored range the module no longer offers
 * falls back to its default. Only the caller's own row is ever read.
 */
export async function getDashboard({ db }: { db: Db }, actor: AdminActor): Promise<DashboardPreferences> {
  const row = await findPreferences(db, actor.userId);
  const stored = row?.arrangement ?? null;
  const modules = visibleEntries(stored === null ? defaultLayout() : repairLayout(stored), actor.has);
  const storedRanges = row?.ranges && typeof row.ranges === "object" ? (row.ranges as Record<string, unknown>) : {};
  const ranges: Record<string, ModuleRangeKey> = {};
  for (const definition of DASHBOARD_MODULES as readonly DashboardModuleDefinition[]) {
    if (definition.defaultRange === null || !isModuleVisible(definition.key, actor.has)) continue;
    const range = storedRanges[definition.key];
    ranges[definition.key] = isRange(range) && definition.ranges.includes(range) ? range : definition.defaultRange;
  }
  return {
    modules,
    isDefault: stored === null,
    ranges,
    chartStyle: isStyle(row?.chartStyle) ? row.chartStyle : "soft",
    arrangementUpdatedAt: row?.arrangementUpdatedAt ? new Date(row.arrangementUpdatedAt).toISOString() : null,
    pickerModules: DASHBOARD_MODULES.filter((module) => isModuleVisible(module.key, actor.has)).map((module) => module.key),
  };
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

/**
 * Needs attention: the work waiting now, one row per queue the admin may open. Each row is gated by the view
 * key of the page it links to and counted by the same repository function as that page's menu badge, so the
 * two always match (rows 2 and 3 together equal the Orders Needs action count). Live and never cached; 403
 * when the admin may see no row.
 */
export async function getNeedsAttention({ db }: { db: Db }, actor: AdminActor): Promise<NeedsAttentionModule> {
  const allowed = new Set(NEEDS_ATTENTION_ROWS.filter((row) => actor.has(needsAttentionRowPermission(row))).map((row) => row.key));
  if (allowed.size === 0) throw new DomainError(403, "Forbidden", "forbidden");
  const rows: NeedsAttentionRow[] = [];
  const orderParts = allowed.has("refunds-awaiting-completion") || allowed.has("paid-orders-awaiting-processing") ? await countNeedsActionParts(db) : null;
  for (const { key } of NEEDS_ATTENTION_ROWS) {
    if (!allowed.has(key)) continue;
    switch (key) {
      case "payments-needing-review": {
        const count = await countNeedsReview(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestNeedsReviewSince(db)) : null });
        break;
      }
      case "refunds-awaiting-completion": {
        const count = orderParts!.refundsAwaitingCompletion;
        rows.push(
          count > 0
            ? { key, count, oldestAt: iso(await oldestRefundAwaitingSince(db)), waitingForBankDetails: await countRefundsAwaitingBankDetails(db) }
            : { key, count, oldestAt: null, waitingForBankDetails: 0 },
        );
        break;
      }
      case "paid-orders-awaiting-processing": {
        const count = orderParts!.paidAwaitingProcessing;
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestPaidAwaitingSince(db)) : null });
        break;
      }
      case "cancellation-requests": {
        const count = await countPendingRequests(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestPendingRequestSince(db)) : null });
        break;
      }
      case "reviews-awaiting-moderation": {
        const count = await countPendingReviews(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestPendingReviewSince(db)) : null });
        break;
      }
      case "contact-messages": {
        const count = await countNewUnpurged(db);
        rows.push({ key, count, oldestAt: count > 0 ? iso(await oldestNewUnpurgedSince(db)) : null });
        break;
      }
    }
  }
  return { rows };
}

/** Postgres cancels a statement over `statement_timeout` with SQLSTATE 57014; drivers may wrap it as a `cause`. */
const isStatementTimeout = (error: unknown): boolean => {
  for (let e = error as { code?: string; cause?: unknown } | undefined, depth = 0; e && depth < 4; e = e.cause as typeof e, depth++) if (e.code === "57014") return true;
  return false;
};

/**
 * Runs an analytics read under `SET LOCAL statement_timeout = '5s'` (admin-analytics spec). A timeout fails only
 * the unit asking: `503 analytics_timeout`, which the module shows as "Couldn't load" with Retry.
 */
export async function withAnalyticsTimeout<T>(db: Db, run: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL statement_timeout = '5s'`);
      return run(tx);
    });
  } catch (error) {
    if (isStatementTimeout(error)) throw new DomainError(503, "Service Unavailable", "analytics_timeout");
    throw error;
  }
}

const RANGE_SEPARATOR = "|";

/**
 * Sales summary: Net sales (paid amount minus reversals, each on its own Tehran day), Paid orders and Average
 * order value (both gross), with the previous period's values. Permission is checked before the cache is read;
 * the cache key carries the resolved window, so a closed range never serves a different day's figures.
 */
export async function getSalesSummary(
  { db, cache = analyticsCache, now = () => new Date() }: { db: Db; cache?: AnalyticsCache; now?: () => Date },
  actor: AdminActor,
  rangeParam: unknown,
): Promise<SalesSummary> {
  if (!actor.has("view-orders")) throw new DomainError(403, "Forbidden", "forbidden");
  const definition = dashboardModule(SALES_SUMMARY_KEY)!;
  const key = isRange(rangeParam) && definition.ranges.includes(rangeParam) ? rangeParam : definition.defaultRange!;
  const resolved = resolveRange(key, now());
  const cacheKey = [SALES_SUMMARY_KEY, key, resolved.window.from.toISOString(), "auto"].join(RANGE_SEPARATOR);
  return cache.remember(cacheKey, analyticsTtl(resolved.includesToday), async () => {
    const [current, previous] = await withAnalyticsTimeout(db, (tx) => Promise.all([salesTotals(tx, resolved.window), salesTotals(tx, resolved.previous)]));
    const average = (paid: number, orders: number) => (orders > 0 ? Math.round(paid / orders) : null);
    return salesSummarySchema.parse({
      range: key,
      window: { from: resolved.window.from.toISOString(), to: resolved.window.to.toISOString() },
      previous: { from: resolved.previous.from.toISOString(), to: resolved.previous.to.toISOString() },
      includesToday: resolved.includesToday,
      netSales: { current: current.paidAmountToman - current.reversalsToman, previous: previous.paidAmountToman - previous.reversalsToman },
      paidOrders: { current: current.paidOrders, previous: previous.paidOrders },
      averageOrderValue: { current: average(current.paidAmountToman, current.paidOrders), previous: average(previous.paidAmountToman, previous.paidOrders) },
    });
  });
}

/**
 * Saves one module's range at once (`PUT /api/v1/admin/account/dashboard/ranges/:moduleKey`). `404` for a module
 * key that does not exist, `403` for one the admin may not see, `422 invalid_range` for a range the module does
 * not offer (Needs attention offers none). Only the caller's own row changes, and never its arrangement version.
 */
export async function saveModuleRange({ db }: { db: Db }, actor: AdminActor, moduleKey: string, range: string): Promise<{ range: ModuleRangeKey }> {
  const definition = dashboardModule(moduleKey);
  if (!definition) throw new DomainError(404, "Not Found", "not_found");
  if (!isModuleVisible(definition.key, actor.has)) throw new DomainError(403, "Forbidden", "forbidden");
  if (!isRange(range) || !(definition.ranges as readonly string[]).includes(range)) throw new DomainError(422, "Unprocessable Entity", "invalid_range");
  await upsertRange(db, actor.userId, definition.key, range);
  return { range };
}
