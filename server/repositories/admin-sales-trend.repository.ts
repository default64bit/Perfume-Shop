import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

/** One Tehran day of sales: what was paid that day, how many orders, and the paid orders cancelled that day. */
export interface SalesDay {
  /** The Tehran day, `YYYY-MM-DD`. */
  day: string;
  paidAmountToman: number;
  paidOrders: number;
  reversalsToman: number;
}

/**
 * Sales per Tehran day for the half-open window `[from, to)`, dated like Net sales everywhere: paid orders by
 * `paid_at`, reversals by the first move of a paid order to `cancelled` inside the window. Days with neither are absent.
 */
export async function salesByDay(db: Executor, window: { from: Date; to: Date }): Promise<SalesDay[]> {
  const from = window.from.toISOString();
  const to = window.to.toISOString();
  const result = await db.execute<{ day: string; paid_amount: string; paid_orders: string; reversals: string }>(sql`
    SELECT
      coalesce(p.day, r.day)::text AS day,
      coalesce(p.amount, 0)::bigint AS paid_amount,
      coalesce(p.orders, 0)::bigint AS paid_orders,
      coalesce(r.amount, 0)::bigint AS reversals
    FROM (
      SELECT (paid_at AT TIME ZONE 'Asia/Tehran')::date AS day, sum(payable_total_toman) AS amount, count(*) AS orders
      FROM orders
      WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz
      GROUP BY 1
    ) p
    FULL JOIN (
      SELECT (c.cancelled_at AT TIME ZONE 'Asia/Tehran')::date AS day, sum(o.payable_total_toman) AS amount
      FROM (
        SELECT h.order_id, min(h.created_at) AS cancelled_at
        FROM order_state_history h
        WHERE h.to_state = 'cancelled' AND h.created_at >= ${from}::timestamptz AND h.created_at < ${to}::timestamptz
        GROUP BY h.order_id
      ) c
      JOIN orders o ON o.id = c.order_id AND o.paid_at IS NOT NULL
      GROUP BY 1
    ) r ON r.day = p.day
    ORDER BY 1
  `);
  return result.rows.map((row) => ({ day: row.day, paidAmountToman: Number(row.paid_amount), paidOrders: Number(row.paid_orders), reversalsToman: Number(row.reversals) }));
}
