import { z } from "zod";
import { MODULE_RANGE_KEYS } from "../constants/analytics";
import { DASHBOARD_WIDTHS, NEEDS_ATTENTION_ROW_KEYS } from "../constants/dashboard-modules";

export const CHART_STYLES = ["soft", "glow", "pro"] as const;
export type ChartStyle = (typeof CHART_STYLES)[number];

export const dashboardLayoutEntrySchema = z.object({ key: z.string(), width: z.enum(DASHBOARD_WIDTHS), fill: z.boolean() });

/**
 * `GET /api/v1/admin/account/dashboard`: the arrangement the admin can see (repaired), whether it is the
 * computed default, each module's range with defaults filled in, the Chart style, the version used by the
 * Save conflict check, and the module keys the picker may offer.
 */
export const dashboardPreferencesSchema = z.object({
  modules: z.array(dashboardLayoutEntrySchema),
  isDefault: z.boolean(),
  ranges: z.record(z.string(), z.enum(MODULE_RANGE_KEYS)),
  chartStyle: z.enum(CHART_STYLES),
  arrangementUpdatedAt: z.string().nullable(),
  pickerModules: z.array(z.string()),
});
export type DashboardPreferences = z.output<typeof dashboardPreferencesSchema>;

/**
 * One Needs attention row. `oldestAt` is when the oldest waiting item started waiting (the client words its
 * age); `waitingForBankDetails` is set only on the refunds row.
 */
export const needsAttentionRowSchema = z.object({
  key: z.enum(NEEDS_ATTENTION_ROW_KEYS as [string, ...string[]]),
  count: z.number().int().min(0),
  oldestAt: z.string().nullable(),
  waitingForBankDetails: z.number().int().min(0).optional(),
});
export type NeedsAttentionRow = z.output<typeof needsAttentionRowSchema>;

/** `GET /api/v1/admin/analytics/modules/needs-attention`: only the rows the admin may see, always live. */
export const needsAttentionModuleSchema = z.object({ rows: z.array(needsAttentionRowSchema) });
export type NeedsAttentionModule = z.output<typeof needsAttentionModuleSchema>;

const windowSchema = z.object({ from: z.string(), to: z.string() });
const comparedSchema = z.object({ current: z.number().int(), previous: z.number().int() });

/**
 * `GET /api/v1/admin/analytics/modules/sales-summary?range=`: Net sales, Paid orders and Average order value of a
 * range with the previous period's values to compare with. Money is integer Toman; the average is null when no
 * order was paid. `window` and `previous` are UTC instants (the window of a range that includes today ends now).
 */
export const salesSummarySchema = z.object({
  range: z.enum(MODULE_RANGE_KEYS),
  window: windowSchema,
  previous: windowSchema,
  includesToday: z.boolean(),
  netSales: comparedSchema,
  paidOrders: comparedSchema,
  averageOrderValue: z.object({ current: z.number().int().nullable(), previous: z.number().int().nullable() }),
});
export type SalesSummary = z.output<typeof salesSummarySchema>;

/** `PUT /api/v1/admin/account/dashboard/ranges/:moduleKey`. The range is checked against the module's offered ranges (422). */
export const moduleRangeBodySchema = z.object({ range: z.string() });
