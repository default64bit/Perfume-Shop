import { z } from "zod";
import { BUCKET_SIZES } from "../utils/chart-buckets";
import { PROVINCE_KEYS } from "../constants/provinces";
import { STRIP_KEYS } from "../constants/analytics";

// Zod response schemas of the Reports API (`.specs/admin-analytics/spec.md` "API contract"). Money is integer Toman.

const periodSchema = z.object({ from: z.string(), to: z.string() });
const comparedSchema = z.object({ current: z.number().int(), previous: z.number().int() });
const bucketSchema = z.object({ from: z.string(), to: z.string(), partial: z.boolean(), netSales: z.number().int(), paidOrders: z.number().int().min(0) });
const splitSchema = z.object({ merchandise: z.number().int(), delivery: z.number().int(), giftWrap: z.number().int(), total: z.number().int() });

/**
 * `GET /api/v1/admin/analytics/reports/sales`: the four headline figures (with the previous period's values), the Net
 * sales per bucket for the range and for the previous period (aligned by position), and the breakdowns: paid to
 * reversals to net with the merchandise / delivery / gift wrap split, by bottle size, by brand and by province.
 */
export const salesReportSchema = z.object({
  report: z.literal("sales"),
  /** The preset key, or `custom`. */
  range: z.string(),
  /** Tehran days, both included. */
  period: periodSchema,
  previousPeriod: periodSchema,
  includesToday: z.boolean(),
  bucketSize: z.enum(BUCKET_SIZES),
  figures: z.object({
    netSales: comparedSchema,
    paidOrders: comparedSchema,
    averageOrderValue: z.object({ current: z.number().int().nullable(), previous: z.number().int().nullable() }),
    reversedOrders: comparedSchema,
  }),
  buckets: z.array(bucketSchema),
  previousBuckets: z.array(bucketSchema),
  split: z.object({ paid: splitSchema, reversals: splitSchema, net: splitSchema }),
  sizes: z.array(z.object({ sizeMl: z.number().int(), netSales: z.number().int(), bottles: z.number().int() })),
  brands: z.array(z.object({ brandId: z.string(), nameEn: z.string(), nameFa: z.string().nullable(), netSales: z.number().int(), bottles: z.number().int() })),
  provinces: z.object({
    sold: z.array(z.object({ key: z.enum(PROVINCE_KEYS), netSales: z.number().int(), paidOrders: z.number().int().min(0) })),
    noSales: z.array(z.enum(PROVINCE_KEYS)),
  }),
});
export type SalesReport = z.output<typeof salesReportSchema>;

// The other seven reports (`.specs/admin-analytics/spec.md` "Report contents"). Each answers its headline figures (with the
// previous period's values), the main chart, the breakdowns, and a `now` object of the figures that are read live and never
// cached ("now" metrics carry no change). Rates are percentages with one decimal, or null when nothing was measured.

const nullableNumber = z.number().nullable();
const comparedNullableSchema = z.object({ current: nullableNumber, previous: nullableNumber });
const chartBucketSchema = z.object({ from: z.string(), to: z.string(), partial: z.boolean() });
/** One drawn series: its values per bucket (null where a rate had no denominator) and, when comparing, the previous period's. */
export const reportSeriesSchema = z.object({
  key: z.string(),
  kind: z.enum(["bar", "line"]),
  format: z.enum(["money", "count", "percent"]),
  values: z.array(nullableNumber),
  previous: z.array(nullableNumber).nullable(),
});
export const reportChartSchema = z.object({ buckets: z.array(chartBucketSchema), series: z.array(reportSeriesSchema) });
export type ReportChart = z.output<typeof reportChartSchema>;

const baseShape = {
  range: z.string(),
  period: periodSchema,
  previousPeriod: periodSchema,
  includesToday: z.boolean(),
  bucketSize: z.enum(BUCKET_SIZES),
  chart: reportChartSchema,
};
const perfumeRef = { perfumeId: z.string(), nameFa: z.string().nullable(), nameEn: z.string().nullable(), archived: z.boolean() };

export const productsReportSchema = z.object({
  report: z.literal("products"),
  ...baseShape,
  figures: z.object({ bottlesSold: comparedNullableSchema, perfumesSold: comparedNullableSchema }),
  topPerfumes: z.array(z.object({ ...perfumeRef, bottles: z.number().int(), netSalesToman: z.number().int() })),
  mostFavorited: z.array(z.object({ ...perfumeRef, favorites: z.number().int() })),
  now: z.object({
    counts: z.object({ published: z.number().int(), draft: z.number().int(), archived: z.number().int(), unavailable: z.number().int() }),
    noSales: z.object({ total: z.number().int(), perfumes: z.array(z.object({ perfumeId: z.string(), nameFa: z.string().nullable(), nameEn: z.string().nullable(), unavailable: z.boolean() })) }),
  }),
});
export type ProductsReport = z.output<typeof productsReportSchema>;

export const customersReportSchema = z.object({
  report: z.literal("customers"),
  ...baseShape,
  figures: z.object({ newAccounts: comparedNullableSchema, newCustomers: comparedNullableSchema, returningRate: comparedNullableSchema }),
  newCustomersChart: reportChartSchema,
  now: z.object({ accounts: z.object({ all: z.number().int(), disabled: z.number().int(), admins: z.number().int() }) }),
});
export type CustomersReport = z.output<typeof customersReportSchema>;

export const ordersReportSchema = z.object({
  report: z.literal("orders"),
  ...baseShape,
  figures: z.object({ completionRate: comparedNullableSchema, medianHoursToShip: comparedNullableSchema, p90HoursToShip: comparedNullableSchema }),
  completionChart: reportChartSchema,
  now: z.object({ statuses: z.array(z.object({ state: z.string(), count: z.number().int() })), oldestPaidAt: z.string().nullable() }),
});
export type OrdersReport = z.output<typeof ordersReportSchema>;

export const paymentsReportSchema = z.object({
  report: z.literal("payments"),
  ...baseShape,
  figures: z.object({
    gatewayOrders: comparedNullableSchema,
    gatewayTopups: comparedNullableSchema,
    manualReturns: z.object({ count: comparedNullableSchema, toman: comparedNullableSchema }),
  }),
  split: z.object({ orders: z.object({ succeeded: z.number().int(), finished: z.number().int() }), topups: z.object({ succeeded: z.number().int(), finished: z.number().int() }) }),
  failureCodes: z.array(z.object({ code: z.string().nullable(), count: z.number().int() })),
  now: z.object({ needsReview: z.object({ count: z.number().int(), oldestAt: z.string().nullable() }) }),
});
export type PaymentsReport = z.output<typeof paymentsReportSchema>;

export const cancellationsReportSchema = z.object({
  report: z.literal("cancellations"),
  ...baseShape,
  figures: z.object({
    requests: comparedNullableSchema,
    cancelledAfterPaymentRate: comparedNullableSchema,
    refundsCompleted: z.object({ count: comparedNullableSchema, toman: comparedNullableSchema }),
  }),
  byReason: z.array(z.object({ reason: z.string(), count: z.number().int() })),
  completedByMethod: z.array(z.object({ method: z.enum(["wallet", "bank_transfer"]), count: z.number().int(), toman: z.number().int() })),
  now: z.object({ refundsPending: z.object({ count: z.number().int(), toman: z.number().int(), waitingForBankDetails: z.number().int() }) }),
});
export type CancellationsReport = z.output<typeof cancellationsReportSchema>;

export const walletReportSchema = z.object({
  report: z.literal("wallet"),
  ...baseShape,
  figures: z.object({ topUps: comparedNullableSchema, spent: comparedNullableSchema }),
  flows: z.object({ topUps: comparedNullableSchema, spent: comparedNullableSchema, refundsToWallet: comparedNullableSchema, adminCredits: comparedNullableSchema, adminDebits: comparedNullableSchema }),
  now: z.object({ owedToman: z.number().int(), heldToman: z.number().int() }),
});
export type WalletReport = z.output<typeof walletReportSchema>;

export const discountsReportSchema = z.object({
  report: z.literal("discounts"),
  ...baseShape,
  figures: z.object({ discountGiven: comparedNullableSchema, costShare: comparedNullableSchema, ordersWithCode: comparedNullableSchema, promotionSavings: comparedNullableSchema }),
  codes: z.array(z.object({ code: z.string(), redemptions: z.number().int(), salesToman: z.number().int(), discountToman: z.number().int() })),
  promotions: z.array(z.object({ promotionId: z.string(), titleFa: z.string(), titleEn: z.string(), bottles: z.number().int(), revenueToman: z.number().int(), savingsToman: z.number().int() })),
});
export type DiscountsReport = z.output<typeof discountsReportSchema>;

export type AnyReport = SalesReport | ProductsReport | CustomersReport | OrdersReport | PaymentsReport | CancellationsReport | WalletReport | DiscountsReport;

/**
 * `GET /api/v1/admin/analytics/strips/:stripKey`: up to four figures of a page strip. Each carries its own fixed window
 * (`today`, `now` or `last-30-days`); a `now` figure has no `previous` (no change). A figure whose data key the admin lacks
 * is not in the list. Money is integer Toman, `hours` has one decimal and `value` is null when there is nothing to measure.
 */
export const STRIP_FIGURE_WINDOWS = ["today", "now", "last-30-days", "last-90-days", "all-time", "since-created", "since-started"] as const;
/**
 * `count`, `money` and `hours` are numbers; `percent` is a rate with one decimal (null with no denominator); `ranking` is an average
 * out of 5 with its `count`; `reason` carries a cancellation reason code in `text`. `oldestAt` is the age of the longest-waiting item of a
 * queue figure. A `now` or `since-*` figure has no `previous` (no change).
 */
export const stripFigureSchema = z.object({
  key: z.string(),
  kind: z.enum(["money", "count", "hours", "percent", "ranking", "reason"]),
  window: z.enum(STRIP_FIGURE_WINDOWS),
  value: z.number().nullable(),
  previous: z.number().nullable(),
  /** Daily counts (oldest first) for a figure drawn with a sparkline. */
  sparkline: z.array(z.number().int().min(0)).optional(),
  /** Reviews counted in an average ranking. */
  count: z.number().int().min(0).optional(),
  oldestAt: z.string().nullable().optional(),
  text: z.string().nullable().optional(),
});
export type StripFigure = z.output<typeof stripFigureSchema>;

export const stripSchema = z.object({
  strip: z.enum(STRIP_KEYS),
  figures: z.array(stripFigureSchema).max(4),
});
export type Strip = z.output<typeof stripSchema>;
