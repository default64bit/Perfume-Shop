import type { Db } from "../database/types";
import { MODULE_RANGE_KEYS, type ModuleRangeKey } from "../../shared/constants/analytics";
import { DASHBOARD_MODULES, NEEDS_ATTENTION_ROWS, needsAttentionRowPermission, type DashboardModuleDefinition } from "../../shared/constants/dashboard-modules";
import { CHART_STYLES, type ChartStyle, type DashboardPreferences, type NeedsAttentionModule, type NeedsAttentionRow } from "../../shared/schemas/admin-dashboard";
import { defaultLayout, isModuleVisible, repairLayout, visibleEntries } from "../../shared/utils/dashboard-layout";
import { countNeedsActionParts, countRefundsAwaitingBankDetails, oldestPaidAwaitingSince, oldestRefundAwaitingSince } from "../repositories/admin-orders.repository";
import { findPreferences } from "../repositories/admin-dashboard.repository";
import { countPendingReviews, oldestPendingReviewSince } from "../repositories/admin-reviews.repository";
import { countPending as countPendingRequests, oldestPendingSince as oldestPendingRequestSince } from "../repositories/cancellation-requests.repository";
import { countNewUnpurged, oldestNewUnpurgedSince } from "../repositories/contact-messages.repository";
import { countNeedsReview, oldestNeedsReviewSince } from "../repositories/reconciliation-cases.repository";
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
