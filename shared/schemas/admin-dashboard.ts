import { z } from "zod";
import { MODULE_RANGE_KEYS } from "../constants/analytics";
import { BUCKET_SIZES } from "../utils/chart-buckets";
import { ORDER_STATES } from "../constants/database-enums";
import { CANCELLATION_REASONS } from "./cancellation-requests";
import { DASHBOARD_WIDTHS, NEEDS_ATTENTION_ROW_KEYS } from "../constants/dashboard-modules";

export const CHART_STYLES = ["soft", "glow", "pro"] as const;
export type ChartStyle = (typeof CHART_STYLES)[number];
/** The styles the picker offers and the API accepts. Pro is stored-compatible but joins with its own slice. */
export const AVAILABLE_CHART_STYLES = ["soft", "glow"] as const satisfies readonly ChartStyle[];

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

/**
 * `GET /api/v1/admin/analytics/modules/sales-trend?range=`: Net sales per bucket (automatic size) with the paid
 * orders of the bucket for its tooltip. Buckets carry their Tehran-day bounds and the `partial` flag; net sales
 * can be negative on a day with more reversals than sales.
 */
export const salesTrendSchema = z.object({
  range: z.enum(MODULE_RANGE_KEYS),
  includesToday: z.boolean(),
  bucketSize: z.enum(BUCKET_SIZES),
  buckets: z.array(z.object({ from: z.string(), to: z.string(), partial: z.boolean(), netSales: z.number().int(), paidOrders: z.number().int().min(0) })),
  totalNetSales: z.number().int(),
});
export type SalesTrend = z.output<typeof salesTrendSchema>;

/**
 * `GET /api/v1/admin/analytics/modules/order-pipeline?range=`: the orders in each state and the oldest paid order
 * waiting (both now, live, with no change) and the median hours from paid to shipped for orders shipped in the range
 * (null when none shipped) with the previous period's value.
 */
export const orderPipelineSchema = z.object({
  range: z.enum(MODULE_RANGE_KEYS),
  window: windowSchema,
  previous: windowSchema,
  includesToday: z.boolean(),
  statuses: z.array(z.object({ state: z.enum(ORDER_STATES), count: z.number().int().min(0) })),
  oldestPaidAt: z.string().nullable(),
  medianHoursToShip: z.object({ current: z.number().min(0).nullable(), previous: z.number().min(0).nullable() }),
});
export type OrderPipeline = z.output<typeof orderPipelineSchema>;

const rateSchema = z.object({ current: z.number().min(0).max(100).nullable(), previous: z.number().min(0).max(100).nullable() });

/**
 * `GET /api/v1/admin/analytics/modules/payment-health?range=`: payment completion (orders created in the range) and
 * bank-gateway success of orders. A rate is a percentage with one decimal, or null when nothing could be measured
 * (never 0%).
 */
export const paymentHealthSchema = z.object({
  range: z.enum(MODULE_RANGE_KEYS),
  window: windowSchema,
  previous: windowSchema,
  includesToday: z.boolean(),
  completionRate: rateSchema,
  gatewaySuccessRate: rateSchema,
});
export type PaymentHealth = z.output<typeof paymentHealthSchema>;

const periodSchema = z.object({ range: z.enum(MODULE_RANGE_KEYS), window: windowSchema, previous: windowSchema, includesToday: z.boolean() });
const nameSchema = z.object({ fa: z.string().nullable(), en: z.string().nullable() });

/**
 * `GET /api/v1/admin/analytics/modules/top-perfumes?range=`: the 5 perfumes with the most bottles sold (paid minus
 * reversed in the range), with their net Toman, under their current names.
 */
export const topPerfumesSchema = periodSchema.extend({
  perfumes: z.array(z.object({ perfumeId: z.string(), name: nameSchema, archived: z.boolean(), bottles: z.number().int().min(1), netSalesToman: z.number().int() })),
});
export type TopPerfumes = z.output<typeof topPerfumesSchema>;

/** `GET .../customers?range=`: new customers (first-ever paid order in the range) and the returning-customer rate (null with no buyers). */
export const customersSchema = periodSchema.extend({
  newCustomers: comparedSchema,
  returningRate: rateSchema,
});
export type Customers = z.output<typeof customersSchema>;

/** `GET .../new-accounts?range=`: accounts created in the range with the previous period's count, a daily sparkline, and every account now. */
export const newAccountsSchema = periodSchema.extend({
  newAccounts: comparedSchema,
  totalAccounts: z.number().int().min(0),
  sparkline: z.array(z.object({ day: z.string(), count: z.number().int().min(0) })),
});
export type NewAccounts = z.output<typeof newAccountsSchema>;

/** `GET .../cancellations?range=`: requests created in the range, the reason chosen most often, and reversed ÷ paid orders (null with no paid order; may pass 100%). */
export const cancellationsSchema = periodSchema.extend({
  requests: comparedSchema,
  topReason: z.object({ reason: z.enum(CANCELLATION_REASONS), count: z.number().int().min(1) }).nullable(),
  cancelledAfterPaymentRate: z.object({ current: z.number().min(0).nullable(), previous: z.number().min(0).nullable() }),
});
export type Cancellations = z.output<typeof cancellationsSchema>;

/** `GET .../wallet?range=`: money owed with its held part (now, no change), and top-ups and wallet spent in the range. Never added together. */
export const walletModuleSchema = periodSchema.extend({
  owedToman: z.number().int().min(0),
  heldToman: z.number().int().min(0),
  topUps: comparedSchema,
  spent: comparedSchema,
});
export type WalletModule = z.output<typeof walletModuleSchema>;

/** `GET .../discounts-promotions?range=`: discount given and promotion savings of paid orders, and the 3 codes with the most paid redemptions. */
export const discountsPromotionsSchema = periodSchema.extend({
  discountGiven: comparedSchema,
  promotionSavings: comparedSchema,
  topCodes: z.array(z.object({ code: z.string(), redemptions: z.number().int().min(1) })),
});
export type DiscountsPromotions = z.output<typeof discountsPromotionsSchema>;

/** `GET .../reviews?range=`: the average ranking (one decimal, null with no review) with its count, and the latest 5 low rankings, for reviews verified in the range. */
export const reviewsModuleSchema = periodSchema.extend({
  average: z.number().min(1).max(5).nullable(),
  count: z.number().int().min(0),
  lowRankings: z.array(z.object({ id: z.string(), ranking: z.number().int().min(1).max(2), perfumeId: z.string(), perfumeName: nameSchema, verifiedAt: z.string() })),
});
export type ReviewsModule = z.output<typeof reviewsModuleSchema>;

/** `PUT /api/v1/admin/account/dashboard/ranges/:moduleKey`. The range is checked against the module's offered ranges after the permission check (422), so its shape is left open here. */
export const moduleRangeBodySchema = z.object({ range: z.unknown() });

/** `PUT .../dashboard/chart-style`. The style is checked against the available styles (422). */
export const chartStyleBodySchema = z.object({ chartStyle: z.string() });

/**
 * `PUT .../dashboard/arrangement`: the visible modules of the Customize draft and the version the draft was loaded
 * with. The modules are checked strictly by the service (422 `invalid_layout`), so their shape is left open here.
 */
export const arrangementBodySchema = z.object({ modules: z.unknown(), expectedUpdatedAt: z.unknown() });
