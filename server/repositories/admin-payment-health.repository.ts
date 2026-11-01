import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The payment-health figures behind the Dashboard (`.specs/admin-analytics/spec.md` "Orders and fulfilment" and
// "Payments"). Each is a numerator and a denominator, so a window with nothing to measure is told from 0%.

export interface Ratio {
  numerator: number;
  denominator: number;
}

/**
 * Payment completion: orders created in `[from, to)` that became paid, out of those that were paid, expired or
 * cancelled before payment. Orders still `pending_payment` are left out. A paid order cancelled later still counts as paid.
 */
export async function paymentCompletion(db: Executor, window: { from: Date; to: Date }): Promise<Ratio> {
  const result = await db.execute<{ completed: string; decided: string }>(sql`
    SELECT
      count(*) FILTER (WHERE paid_at IS NOT NULL) AS completed,
      count(*) FILTER (WHERE paid_at IS NOT NULL OR state IN ('expired', 'cancelled')) AS decided
    FROM orders
    WHERE created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
  `);
  const row = result.rows[0]!;
  return { numerator: Number(row.completed), denominator: Number(row.decided) };
}

/**
 * Bank-gateway success of order payments, for attempts redirected in `[from, to)`: succeeded out of finished.
 * Failed, cancelled and expired attempts are failures, and so is an abandoned one: redirected with no callback
 * when its order ended (expired or cancelled), whether it still reads `redirected` or was superseded by the ending
 * (the last attempt of the intent, with no callback). Superseded by a later redirect, still open, unknown, pending,
 * unsupported and never-redirected attempts are not finished and are left out. Wallet top-ups are not counted.
 */
export async function gatewaySuccessOfOrders(db: Executor, window: { from: Date; to: Date }): Promise<Ratio> {
  const result = await db.execute<{ succeeded: string; finished: string }>(sql`
    SELECT
      count(*) FILTER (WHERE outcome = 'succeeded') AS succeeded,
      count(*) FILTER (WHERE outcome IS NOT NULL) AS finished
    FROM (
      SELECT CASE
        WHEN a.status = 'succeeded' THEN 'succeeded'
        WHEN a.status IN ('failed', 'cancelled', 'expired') THEN 'failed'
        WHEN a.status = 'redirected' AND i.status IN ('expired', 'cancelled') THEN 'failed'
        WHEN a.status = 'superseded' AND a.callback_received_at IS NULL AND i.status IN ('expired', 'cancelled')
          AND a.sequence = (SELECT max(x.sequence) FROM payment_attempts x WHERE x.intent_id = a.intent_id) THEN 'failed'
      END AS outcome
      FROM payment_attempts a
      JOIN payment_intents i ON i.id = a.intent_id
      WHERE i.kind = 'order' AND a.redirected_at >= ${window.from.toISOString()}::timestamptz AND a.redirected_at < ${window.to.toISOString()}::timestamptz
    ) attempts
  `);
  const row = result.rows[0]!;
  return { numerator: Number(row.succeeded), denominator: Number(row.finished) };
}
