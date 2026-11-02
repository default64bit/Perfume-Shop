import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The Wallet report (`.specs/admin-analytics/spec.md` "Wallet"): flows by ledger entry date, never added together.

type Window = { from: Date; to: Date };

export interface WalletFlowTotals {
  topUpsToman: number;
  spentToman: number;
  refundsToman: number;
  adminCreditsToman: number;
  adminDebitsToman: number;
}

/** Every flow of the window: top-ups, spent on orders, refunds to wallet, admin credits and admin debits (positive amounts). */
export async function walletFlowTotals(db: Executor, window: Window): Promise<WalletFlowTotals> {
  const result = await db.execute<Record<string, string>>(sql`
    SELECT
      coalesce(sum(amount_toman) FILTER (WHERE type IN ('topup_credit', 'late_topup_credit')), 0)::bigint AS topups,
      coalesce(-sum(amount_toman) FILTER (WHERE type = 'order_debit'), 0)::bigint AS spent,
      coalesce(sum(amount_toman) FILTER (WHERE type = 'refund_credit'), 0)::bigint AS refunds,
      coalesce(sum(amount_toman) FILTER (WHERE type = 'adjustment' AND amount_toman > 0), 0)::bigint AS credits,
      coalesce(-sum(amount_toman) FILTER (WHERE type = 'adjustment' AND amount_toman < 0), 0)::bigint AS debits
    FROM wallet_ledger_entries
    WHERE created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
  `);
  const row = result.rows[0]!;
  return { topUpsToman: Number(row.topups), spentToman: Number(row.spent), refundsToman: Number(row.refunds), adminCreditsToman: Number(row.credits), adminDebitsToman: Number(row.debits) };
}

/** Top-ups and spent per Tehran day. */
export async function walletFlowsByDay(db: Executor, window: Window): Promise<{ day: string; topUpsToman: number; spentToman: number }[]> {
  const result = await db.execute<{ day: string; topups: string; spent: string }>(sql`
    SELECT (created_at AT TIME ZONE 'Asia/Tehran')::date::text AS day,
      coalesce(sum(amount_toman) FILTER (WHERE type IN ('topup_credit', 'late_topup_credit')), 0)::bigint AS topups,
      coalesce(-sum(amount_toman) FILTER (WHERE type = 'order_debit'), 0)::bigint AS spent
    FROM wallet_ledger_entries
    WHERE type IN ('topup_credit', 'late_topup_credit', 'order_debit') AND created_at >= ${window.from.toISOString()}::timestamptz AND created_at < ${window.to.toISOString()}::timestamptz
    GROUP BY 1 ORDER BY 1
  `);
  return result.rows.map((row) => ({ day: row.day, topUpsToman: Number(row.topups), spentToman: Number(row.spent) }));
}
