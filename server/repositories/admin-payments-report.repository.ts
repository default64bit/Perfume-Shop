import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The Payments report (`.specs/admin-analytics/spec.md` "Payments"). An attempt is dated by when it was redirected (the same
// moment the Dashboard's Payment health uses). Succeeded out of finished bank-gateway attempts; an attempt abandoned when its
// intent expired or was cancelled counts as failed; superseded, open, unknown and pending attempts are not finished.

type Window = { from: Date; to: Date };

const outcomes = (window: Window) => sql`(
  SELECT i.kind, a.safe_response_code, (a.redirected_at AT TIME ZONE 'Asia/Tehran')::date::text AS day,
    CASE
      WHEN a.status = 'succeeded' THEN 'succeeded'
      WHEN a.status IN ('failed', 'cancelled', 'expired') THEN 'failed'
      WHEN a.status = 'redirected' AND i.status IN ('expired', 'cancelled') THEN 'failed'
      WHEN a.status = 'superseded' AND a.callback_received_at IS NULL AND i.status IN ('expired', 'cancelled')
        AND a.sequence = (SELECT max(x.sequence) FROM payment_attempts x WHERE x.intent_id = a.intent_id) THEN 'failed'
    END AS outcome
  FROM payment_attempts a JOIN payment_intents i ON i.id = a.intent_id
  WHERE a.redirected_at >= ${window.from.toISOString()}::timestamptz AND a.redirected_at < ${window.to.toISOString()}::timestamptz
) attempts`;

export interface GatewayDay {
  day: string;
  kind: "order" | "wallet_topup";
  succeeded: number;
  finished: number;
}

/** Succeeded and finished attempts per Tehran day and kind; days with none are absent. */
export async function gatewayAttemptsByDay(db: Executor, window: Window): Promise<GatewayDay[]> {
  const result = await db.execute<{ day: string; kind: GatewayDay["kind"]; succeeded: string; finished: string }>(sql`
    SELECT day, kind, count(*) FILTER (WHERE outcome = 'succeeded') AS succeeded, count(*) FILTER (WHERE outcome IS NOT NULL) AS finished
    FROM ${outcomes(window)} GROUP BY day, kind HAVING count(*) FILTER (WHERE outcome IS NOT NULL) > 0 ORDER BY day
  `);
  return result.rows.map((row) => ({ day: row.day, kind: row.kind, succeeded: Number(row.succeeded), finished: Number(row.finished) }));
}

/** Finished failed attempts grouped by the provider's safe response code (null: no code), most first. */
export async function failureCodes(db: Executor, window: Window): Promise<{ code: string | null; count: number }[]> {
  const result = await db.execute<{ code: string | null; n: string }>(sql`
    SELECT safe_response_code AS code, count(*) AS n FROM ${outcomes(window)} WHERE outcome = 'failed' GROUP BY safe_response_code ORDER BY count(*) DESC, safe_response_code NULLS LAST
  `);
  return result.rows.map((row) => ({ code: row.code, count: Number(row.n) }));
}

/** Reconciliation cases resolved as a manual return in the window: how many and the confirmed Toman (never added to refunds). */
export async function manualReturns(db: Executor, window: Window): Promise<{ count: number; toman: number }> {
  const result = await db.execute<{ n: string; toman: string }>(sql`
    SELECT count(*) AS n, coalesce(sum(confirmed_amount_toman), 0)::bigint AS toman FROM payment_reconciliation_cases
    WHERE resolution = 'manual_return' AND resolved_at >= ${window.from.toISOString()}::timestamptz AND resolved_at < ${window.to.toISOString()}::timestamptz
  `);
  return { count: Number(result.rows[0]!.n), toman: Number(result.rows[0]!.toman) };
}
