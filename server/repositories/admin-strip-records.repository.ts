import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The figures and lookups of the strips that are about one record (`.specs/admin-analytics/spec.md` "Analytics strips on admin
// pages": Product edit, Discount code page, Promotion page). Each figure keeps the definition of its report: net lines for a
// perfume's sales, paid-order dating for a code and a promotion.

type Window = { from: Date; to: Date };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export async function perfumeExists(db: Executor, id: string): Promise<boolean> {
  const result = await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM perfumes WHERE id = ${id}::uuid`);
  return Number(result.rows[0]!.n) > 0;
}

/** Net Toman of a perfume's lines in the window: lines of orders paid in it minus the lines of paid orders first cancelled in it (as Top perfumes). */
export async function perfumeNetSales(db: Executor, id: string, window: Window): Promise<number> {
  const from = window.from.toISOString();
  const to = window.to.toISOString();
  const result = await db.execute<{ sales: string }>(sql`
    SELECT coalesce(sum(sales), 0)::bigint AS sales FROM (
      SELECT i.line_subtotal_toman AS sales FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE i.perfume_id = ${id}::uuid AND o.paid_at >= ${from}::timestamptz AND o.paid_at < ${to}::timestamptz
      UNION ALL
      SELECT -i.line_subtotal_toman FROM (
        SELECT h.order_id FROM order_state_history h
        WHERE h.to_state = 'cancelled' AND h.created_at >= ${from}::timestamptz AND h.created_at < ${to}::timestamptz GROUP BY h.order_id
      ) c
      JOIN orders o ON o.id = c.order_id AND o.paid_at IS NOT NULL
      JOIN order_items i ON i.order_id = o.id AND i.perfume_id = ${id}::uuid
    ) lines
  `);
  return Number(result.rows[0]!.sales);
}

/** Shoppers who favorite the perfume now. */
export async function perfumeFavorites(db: Executor, id: string): Promise<number> {
  const result = await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM favorites WHERE perfume_id = ${id}::uuid`);
  return Number(result.rows[0]!.n);
}

/** A discount code's text and creation moment, or null for an unknown id. */
export async function findDiscountCodeWindow(db: Executor, id: string): Promise<{ code: string; createdAt: Date } | null> {
  const result = await db.execute<{ code: string; created_at: string | Date }>(sql`SELECT code, created_at FROM discount_codes WHERE id = ${id}::uuid`);
  const row = result.rows[0];
  return row ? { code: row.code, createdAt: new Date(row.created_at) } : null;
}

/** A promotion's start, or null for an unknown id. */
export async function findPromotionStart(db: Executor, id: string): Promise<{ startsAt: Date } | null> {
  const result = await db.execute<{ starts_at: string | Date }>(sql`SELECT starts_at FROM promotions WHERE id = ${id}::uuid`);
  const row = result.rows[0];
  return row ? { startsAt: new Date(row.starts_at) } : null;
}

/** Paid redemptions of a code (matched case-insensitively), the payable total of those orders and the discount given, in orders paid in the window. */
export async function codeFigures(db: Executor, code: string, window: Window): Promise<{ redemptions: number; salesToman: number; discountToman: number }> {
  const result = await db.execute<{ n: string; sales: string; discount: string }>(sql`
    SELECT count(*) AS n, coalesce(sum(payable_total_toman), 0)::bigint AS sales, coalesce(sum(discount_toman), 0)::bigint AS discount
    FROM orders WHERE paid_at >= ${window.from.toISOString()}::timestamptz AND paid_at < ${window.to.toISOString()}::timestamptz AND lower(discount_code) = lower(${code})
  `);
  const row = result.rows[0]!;
  return { redemptions: Number(row.n), salesToman: Number(row.sales), discountToman: Number(row.discount) };
}

/** Bottles, line revenue and savings of the order lines under a promotion, in orders paid in the window. */
export async function promotionFigures(db: Executor, id: string, window: Window): Promise<{ bottles: number; revenueToman: number; savingsToman: number }> {
  const result = await db.execute<{ bottles: string; revenue: string; savings: string }>(sql`
    SELECT coalesce(sum(i.quantity), 0)::bigint AS bottles, coalesce(sum(i.line_subtotal_toman), 0)::bigint AS revenue,
      coalesce(sum((i.list_unit_price_toman - i.unit_price_toman) * i.quantity), 0)::bigint AS savings
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE i.promotion_id = ${id}::uuid AND o.paid_at >= ${window.from.toISOString()}::timestamptz AND o.paid_at < ${window.to.toISOString()}::timestamptz
  `);
  const row = result.rows[0]!;
  return { bottles: Number(row.bottles), revenueToman: Number(row.revenue), savingsToman: Number(row.savings) };
}
