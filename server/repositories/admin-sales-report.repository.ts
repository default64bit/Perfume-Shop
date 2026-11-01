import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The breakdowns of the Sales report (`.specs/admin-analytics/spec.md` "Metric definitions"). Paid orders are dated by
// `paid_at`, reversals by the first move of a paid order to `cancelled` inside the window, so every figure here nets
// like Net sales everywhere. Sums are cast to integers.

const iso = (date: Date) => date.toISOString();

/** Paid orders of the window and the paid orders cancelled in it, as two id lists the queries below join. */
const orderSets = (window: { from: Date; to: Date }) => sql`
  paid AS (SELECT id FROM orders WHERE paid_at >= ${iso(window.from)}::timestamptz AND paid_at < ${iso(window.to)}::timestamptz),
  reversed AS (
    SELECT o.id
    FROM orders o
    WHERE o.paid_at IS NOT NULL AND EXISTS (
      SELECT 1 FROM order_state_history h
      WHERE h.order_id = o.id AND h.to_state = 'cancelled' AND h.created_at >= ${iso(window.from)}::timestamptz AND h.created_at < ${iso(window.to)}::timestamptz
    )
  )`;

export interface SalesSplitPart {
  merchandiseToman: number;
  deliveryToman: number;
  giftWrapToman: number;
}

/** Paid amount and Reversals each split into merchandise (after discounts), delivery and gift wrap. */
export async function salesSplit(db: Executor, window: { from: Date; to: Date }): Promise<{ paid: SalesSplitPart; reversals: SalesSplitPart }> {
  const result = await db.execute<Record<string, string>>(sql`
    WITH ${orderSets(window)}
    SELECT
      (SELECT coalesce(sum(o.merchandise_subtotal_toman - o.discount_toman), 0)::bigint FROM orders o JOIN paid ON paid.id = o.id) AS paid_merchandise,
      (SELECT coalesce(sum(o.delivery_charge_toman), 0)::bigint FROM orders o JOIN paid ON paid.id = o.id) AS paid_delivery,
      (SELECT coalesce(sum(o.gift_wrap_fee_toman), 0)::bigint FROM orders o JOIN paid ON paid.id = o.id) AS paid_gift,
      (SELECT coalesce(sum(o.merchandise_subtotal_toman - o.discount_toman), 0)::bigint FROM orders o JOIN reversed ON reversed.id = o.id) AS rev_merchandise,
      (SELECT coalesce(sum(o.delivery_charge_toman), 0)::bigint FROM orders o JOIN reversed ON reversed.id = o.id) AS rev_delivery,
      (SELECT coalesce(sum(o.gift_wrap_fee_toman), 0)::bigint FROM orders o JOIN reversed ON reversed.id = o.id) AS rev_gift
  `);
  const row = result.rows[0]!;
  return {
    paid: { merchandiseToman: Number(row.paid_merchandise), deliveryToman: Number(row.paid_delivery), giftWrapToman: Number(row.paid_gift) },
    reversals: { merchandiseToman: Number(row.rev_merchandise), deliveryToman: Number(row.rev_delivery), giftWrapToman: Number(row.rev_gift) },
  };
}

/** Net merchandise (line subtotals) and bottles by bottle size, highest net first; a size with no sales in the window is absent. */
export async function salesBySize(db: Executor, window: { from: Date; to: Date }): Promise<{ sizeMl: number; netSales: number; bottles: number }[]> {
  const result = await db.execute<{ size_ml: number; net_sales: string; bottles: string }>(sql`
    WITH ${orderSets(window)}
    SELECT size_ml, sum(amount)::bigint AS net_sales, sum(bottles)::bigint AS bottles
    FROM (
      SELECT i.size_ml, i.line_subtotal_toman AS amount, i.quantity AS bottles FROM order_items i JOIN paid ON paid.id = i.order_id
      UNION ALL
      SELECT i.size_ml, -i.line_subtotal_toman, -i.quantity FROM order_items i JOIN reversed ON reversed.id = i.order_id
    ) lines
    GROUP BY size_ml
    HAVING sum(amount) <> 0 OR sum(bottles) <> 0
    ORDER BY net_sales DESC, size_ml
  `);
  return result.rows.map((row) => ({ sizeMl: Number(row.size_ml), netSales: Number(row.net_sales), bottles: Number(row.bottles) }));
}

/** The same by the perfume's current brand (there is no brand snapshot on an order line). */
export async function salesByBrand(db: Executor, window: { from: Date; to: Date }): Promise<{ brandId: string; nameEn: string; nameFa: string | null; netSales: number; bottles: number }[]> {
  const result = await db.execute<{ brand_id: string; name_en: string; name_fa: string | null; net_sales: string; bottles: string }>(sql`
    WITH ${orderSets(window)}
    SELECT b.id AS brand_id, b.name_en, b.name_fa, sum(lines.amount)::bigint AS net_sales, sum(lines.bottles)::bigint AS bottles
    FROM (
      SELECT i.perfume_id, i.line_subtotal_toman AS amount, i.quantity AS bottles FROM order_items i JOIN paid ON paid.id = i.order_id
      UNION ALL
      SELECT i.perfume_id, -i.line_subtotal_toman, -i.quantity FROM order_items i JOIN reversed ON reversed.id = i.order_id
    ) lines
    JOIN perfumes p ON p.id = lines.perfume_id
    JOIN brands b ON b.id = p.brand_id
    GROUP BY b.id, b.name_en, b.name_fa
    HAVING sum(lines.amount) <> 0 OR sum(lines.bottles) <> 0
    ORDER BY net_sales DESC, b.name_en
  `);
  return result.rows.map((row) => ({ brandId: row.brand_id, nameEn: row.name_en, nameFa: row.name_fa, netSales: Number(row.net_sales), bottles: Number(row.bottles) }));
}

/** Net sales (payable totals, paid minus reversed) and Paid orders by delivery province key; provinces with neither are absent. */
export async function salesByProvince(db: Executor, window: { from: Date; to: Date }): Promise<{ key: string; netSales: number; paidOrders: number }[]> {
  const result = await db.execute<{ province: string; net_sales: string; paid_orders: string }>(sql`
    WITH ${orderSets(window)}
    SELECT province, sum(amount)::bigint AS net_sales, sum(paid)::bigint AS paid_orders
    FROM (
      SELECT o.delivery_province AS province, o.payable_total_toman AS amount, 1 AS paid FROM orders o JOIN paid ON paid.id = o.id
      UNION ALL
      SELECT o.delivery_province, -o.payable_total_toman, 0 FROM orders o JOIN reversed ON reversed.id = o.id
    ) rows
    GROUP BY province
    HAVING sum(amount) <> 0 OR sum(paid) <> 0
    ORDER BY net_sales DESC, province
  `);
  return result.rows.map((row) => ({ key: row.province, netSales: Number(row.net_sales), paidOrders: Number(row.paid_orders) }));
}
