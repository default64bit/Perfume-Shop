import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The sales figures behind the analytics modules (`.specs/admin-analytics/spec.md` "Metric definitions"). Each
// figure is dated by the moment named for it, so a past day never changes: paid orders by `paid_at`, reversals by
// the `order_state_history` row that moved a paid order to `cancelled`. Sums are cast to integers here.

export interface SalesTotals {
  /** Sum of the payable totals of orders paid in the window, whatever paid them. */
  paidAmountToman: number;
  /** Orders paid in the window. Reversed ones are not subtracted. */
  paidOrders: number;
  /** Sum of the payable totals of paid orders cancelled in the window. */
  reversalsToman: number;
  /** Paid orders cancelled in the window. */
  reversedOrders: number;
}

/** Paid amount, Paid orders and Reversals of a half-open window `[from, to)`. */
export async function salesTotals(db: Executor, window: { from: Date; to: Date }): Promise<SalesTotals> {
  const from = window.from.toISOString();
  const to = window.to.toISOString();
  const result = await db.execute<{ paid_amount: string; paid_orders: string; reversals: string; reversed_orders: string }>(sql`
    SELECT
      (SELECT coalesce(sum(payable_total_toman), 0)::bigint FROM orders WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz) AS paid_amount,
      (SELECT count(*) FROM orders WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz) AS paid_orders,
      r.reversals,
      r.reversed_orders
    FROM (
      SELECT coalesce(sum(o.payable_total_toman), 0)::bigint AS reversals, count(*) AS reversed_orders
      FROM (
        SELECT DISTINCT h.order_id
        FROM order_state_history h
        WHERE h.to_state = 'cancelled' AND h.created_at >= ${from}::timestamptz AND h.created_at < ${to}::timestamptz
      ) cancelled
      JOIN orders o ON o.id = cancelled.order_id AND o.paid_at IS NOT NULL
    ) r
  `);
  const row = result.rows[0]!;
  return { paidAmountToman: Number(row.paid_amount), paidOrders: Number(row.paid_orders), reversalsToman: Number(row.reversals), reversedOrders: Number(row.reversed_orders) };
}
