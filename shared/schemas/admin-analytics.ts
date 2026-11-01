import { z } from "zod";
import { BUCKET_SIZES } from "../utils/chart-buckets";
import { PROVINCE_KEYS } from "../constants/provinces";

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
