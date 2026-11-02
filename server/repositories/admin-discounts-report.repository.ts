import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The Discounts & promotions report (`.specs/admin-analytics/spec.md` "Discounts and promotions"): every figure is dated by
// the order paid, and a later cancellation does not change it.

type Window = { from: Date; to: Date };
const range = (window: Window) => ({ from: window.from.toISOString(), to: window.to.toISOString() });

export interface DiscountPeriod {
  discountGivenToman: number;
  merchandiseToman: number;
  paidOrders: number;
  ordersWithCode: number;
  promotionSavingsToman: number;
}

export async function discountPeriod(db: Executor, window: Window): Promise<DiscountPeriod> {
  const { from, to } = range(window);
  const result = await db.execute<Record<string, string>>(sql`
    SELECT coalesce(sum(discount_toman), 0)::bigint AS discount, coalesce(sum(merchandise_subtotal_toman), 0)::bigint AS merchandise,
      count(*) AS paid, count(*) FILTER (WHERE discount_code IS NOT NULL) AS with_code, coalesce(sum(promotion_savings_toman), 0)::bigint AS promotion
    FROM orders WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz
  `);
  const row = result.rows[0]!;
  return { discountGivenToman: Number(row.discount), merchandiseToman: Number(row.merchandise), paidOrders: Number(row.paid), ordersWithCode: Number(row.with_code), promotionSavingsToman: Number(row.promotion) };
}

/** Discount given per Tehran day of payment. */
export async function discountByDay(db: Executor, window: Window): Promise<{ day: string; discountToman: number }[]> {
  const { from, to } = range(window);
  const result = await db.execute<{ day: string; discount: string }>(sql`
    SELECT (paid_at AT TIME ZONE 'Asia/Tehran')::date::text AS day, coalesce(sum(discount_toman), 0)::bigint AS discount FROM orders
    WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz GROUP BY 1 ORDER BY 1
  `);
  return result.rows.map((row) => ({ day: row.day, discountToman: Number(row.discount) }));
}

/** Per code (matched case-insensitively): paid redemptions, the payable total of those orders and the discount given. Most redemptions first. */
export async function perCode(db: Executor, window: Window): Promise<{ code: string; redemptions: number; salesToman: number; discountToman: number }[]> {
  const { from, to } = range(window);
  const result = await db.execute<{ code: string; n: string; sales: string; discount: string }>(sql`
    SELECT min(discount_code) AS code, count(*) AS n, coalesce(sum(payable_total_toman), 0)::bigint AS sales, coalesce(sum(discount_toman), 0)::bigint AS discount
    FROM orders WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz AND discount_code IS NOT NULL
    GROUP BY lower(discount_code) ORDER BY count(*) DESC, sum(discount_toman) DESC, lower(discount_code)
  `);
  return result.rows.map((row) => ({ code: row.code, redemptions: Number(row.n), salesToman: Number(row.sales), discountToman: Number(row.discount) }));
}

/** Per promotion: bottles, line revenue and savings of the order items under it, in orders paid in the window. */
export async function perPromotion(db: Executor, window: Window): Promise<{ promotionId: string; titleFa: string; titleEn: string; bottles: number; revenueToman: number; savingsToman: number }[]> {
  const { from, to } = range(window);
  const result = await db.execute<{ id: string; title_fa: string; title_en: string; bottles: string; revenue: string; savings: string }>(sql`
    SELECT i.promotion_id AS id, min(i.promotion_title_fa) AS title_fa, min(i.promotion_title_en) AS title_en,
      sum(i.quantity)::bigint AS bottles, sum(i.line_subtotal_toman)::bigint AS revenue, sum((i.list_unit_price_toman - i.unit_price_toman) * i.quantity)::bigint AS savings
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE i.promotion_id IS NOT NULL AND o.paid_at >= ${from}::timestamptz AND o.paid_at < ${to}::timestamptz
    GROUP BY i.promotion_id ORDER BY sum(i.quantity) DESC, sum(i.line_subtotal_toman) DESC, i.promotion_id
  `);
  return result.rows.map((row) => ({ promotionId: row.id, titleFa: row.title_fa, titleEn: row.title_en, bottles: Number(row.bottles), revenueToman: Number(row.revenue), savingsToman: Number(row.savings) }));
}
