import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { ORDER_STATES, type OrderState } from "../../shared/constants/database-enums";

// The order-pipeline figures behind the Dashboard (`.specs/admin-analytics/spec.md` "Orders and fulfilment").

/** Orders in each state right now; every state is present, with 0 when empty. */
export async function countOrdersByState(db: Executor): Promise<Record<OrderState, number>> {
  const result = await db.execute<{ state: OrderState; n: string }>(sql`SELECT state, count(*) AS n FROM orders GROUP BY state`);
  const counts = Object.fromEntries(ORDER_STATES.map((state) => [state, 0])) as Record<OrderState, number>;
  for (const row of result.rows) counts[row.state] = Number(row.n);
  return counts;
}

/**
 * Median hours from `paid_at` to the `shipped` state change, for orders shipped in the half-open window
 * `[from, to)`; null when none shipped. An order counts once, at its first move to `shipped`.
 */
export async function medianHoursToShip(db: Executor, window: { from: Date; to: Date }): Promise<number | null> {
  const result = await db.execute<{ hours: string | null }>(sql`
    SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (s.shipped_at - o.paid_at)) / 3600) AS hours
    FROM (
      SELECT order_id, min(created_at) AS shipped_at
      FROM order_state_history
      WHERE to_state = 'shipped' AND created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
      GROUP BY order_id
    ) s
    JOIN orders o ON o.id = s.order_id AND o.paid_at IS NOT NULL
  `);
  const hours = result.rows[0]?.hours;
  return hours === null || hours === undefined ? null : Number(hours);
}

/** The median and the 90th percentile of the hours from `paid_at` to the first `shipped` change, for orders shipped in `[from, to)`. */
export async function shipHoursQuantiles(db: Executor, window: { from: Date; to: Date }): Promise<{ median: number | null; p90: number | null }> {
  const result = await db.execute<{ median: string | null; p90: string | null }>(sql`
    SELECT
      percentile_cont(0.5) WITHIN GROUP (ORDER BY hours) AS median,
      percentile_cont(0.9) WITHIN GROUP (ORDER BY hours) AS p90
    FROM (
      SELECT extract(epoch FROM (s.shipped_at - o.paid_at)) / 3600 AS hours
      FROM (
        SELECT order_id, min(created_at) AS shipped_at FROM order_state_history
        WHERE to_state = 'shipped' AND created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
        GROUP BY order_id
      ) s
      JOIN orders o ON o.id = s.order_id AND o.paid_at IS NOT NULL
    ) h
  `);
  const row = result.rows[0];
  return { median: row?.median == null ? null : Number(row.median), p90: row?.p90 == null ? null : Number(row.p90) };
}

/** Payment completion per Tehran day of order creation: orders that became paid and orders decided (paid, expired or cancelled before payment). */
export async function paymentCompletionByDay(db: Executor, window: { from: Date; to: Date }): Promise<{ day: string; completed: number; decided: number }[]> {
  const result = await db.execute<{ day: string; completed: string; decided: string }>(sql`
    SELECT (created_at AT TIME ZONE 'Asia/Tehran')::date::text AS day,
      count(*) FILTER (WHERE paid_at IS NOT NULL) AS completed,
      count(*) FILTER (WHERE paid_at IS NOT NULL OR state IN ('expired', 'cancelled')) AS decided
    FROM orders
    WHERE created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
    GROUP BY 1 ORDER BY 1
  `);
  return result.rows.map((row) => ({ day: row.day, completed: Number(row.completed), decided: Number(row.decided) }));
}
