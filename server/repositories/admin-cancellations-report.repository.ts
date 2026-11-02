import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The Cancellations & refunds report (`.specs/admin-analytics/spec.md` "Cancellations and refunds").

type Window = { from: Date; to: Date };
const range = (window: Window) => ({ from: window.from.toISOString(), to: window.to.toISOString() });

/** Cancellation requests created per Tehran day. */
export async function requestsByDay(db: Executor, window: Window): Promise<{ day: string; count: number }[]> {
  const { from, to } = range(window);
  const result = await db.execute<{ day: string; n: string }>(sql`
    SELECT (created_at AT TIME ZONE 'Asia/Tehran')::date::text AS day, count(*) AS n FROM order_cancellation_requests
    WHERE created_at >= ${from}::timestamptz AND created_at < ${to}::timestamptz GROUP BY 1 ORDER BY 1
  `);
  return result.rows.map((row) => ({ day: row.day, count: Number(row.n) }));
}

/** Requests created in the window by reason, most first. */
export async function requestsByReason(db: Executor, window: Window): Promise<{ reason: string; count: number }[]> {
  const { from, to } = range(window);
  const result = await db.execute<{ reason: string; n: string }>(sql`
    SELECT reason, count(*) AS n FROM order_cancellation_requests
    WHERE created_at >= ${from}::timestamptz AND created_at < ${to}::timestamptz GROUP BY reason ORDER BY count(*) DESC, reason
  `);
  return result.rows.map((row) => ({ reason: row.reason, count: Number(row.n) }));
}

/** Paid orders now cancelled and waiting for their refund: how many and their payable Toman. */
export async function refundsPending(db: Executor): Promise<{ count: number; toman: number }> {
  const result = await db.execute<{ n: string; toman: string }>(sql`SELECT count(*) AS n, coalesce(sum(payable_total_toman), 0)::bigint AS toman FROM orders WHERE state = 'cancelled' AND paid_at IS NOT NULL`);
  return { count: Number(result.rows[0]!.n), toman: Number(result.rows[0]!.toman) };
}

/** Refunds completed in the window by method, dated by the completion the admin recorded. */
export async function refundsCompleted(db: Executor, window: Window): Promise<{ method: "wallet" | "bank_transfer"; count: number; toman: number }[]> {
  const { from, to } = range(window);
  const result = await db.execute<{ method: "wallet" | "bank_transfer"; n: string; toman: string }>(sql`
    SELECT method, count(*) AS n, coalesce(sum(amount_toman), 0)::bigint AS toman FROM order_refunds
    WHERE completed_at >= ${from}::timestamptz AND completed_at < ${to}::timestamptz GROUP BY method ORDER BY method
  `);
  return result.rows.map((row) => ({ method: row.method, count: Number(row.n), toman: Number(row.toman) }));
}
