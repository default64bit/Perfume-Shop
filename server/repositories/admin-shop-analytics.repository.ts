import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";

// The figures behind the Cancellations, Wallet, Discounts & promotions and Reviews modules
// (`.specs/admin-analytics/spec.md` "Wallet", "Discounts and promotions", "Cancellations and refunds", "Reviews").

type Window = { from: Date; to: Date };
const bounds = (window: Window) => ({ from: window.from.toISOString(), to: window.to.toISOString() });

/** Cancellation requests created in the window. */
export async function countCancellationRequests(db: Executor, window: Window): Promise<number> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM order_cancellation_requests WHERE created_at >= ${from}::timestamptz AND created_at < ${to}::timestamptz`);
  return Number(result.rows[0]!.n);
}

/** The reason chosen most often by requests created in the window (ties go to the code that sorts first), or null. */
export async function topCancellationReason(db: Executor, window: Window): Promise<{ reason: string; count: number } | null> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ reason: string; n: string }>(sql`
    SELECT reason, count(*) AS n FROM order_cancellation_requests
    WHERE created_at >= ${from}::timestamptz AND created_at < ${to}::timestamptz
    GROUP BY reason ORDER BY count(*) DESC, reason LIMIT 1
  `);
  const row = result.rows[0];
  return row ? { reason: row.reason, count: Number(row.n) } : null;
}

/** Money owed (the sum of posted balances) and its held part, now. */
export async function walletOwed(db: Executor): Promise<{ owedToman: number; heldToman: number }> {
  const result = await db.execute<{ owed: string; held: string }>(sql`SELECT coalesce(sum(posted_balance_toman), 0)::bigint AS owed, coalesce(sum(held_total_toman), 0)::bigint AS held FROM wallet_accounts`);
  return { owedToman: Number(result.rows[0]!.owed), heldToman: Number(result.rows[0]!.held) };
}

/** Top-ups credited and wallet spent on orders, by ledger entry date. The two flows are never added together. */
export async function walletFlows(db: Executor, window: Window): Promise<{ topUpsToman: number; spentToman: number }> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ topups: string; spent: string }>(sql`
    SELECT
      coalesce(sum(amount_toman) FILTER (WHERE type IN ('topup_credit', 'late_topup_credit')), 0)::bigint AS topups,
      coalesce(-sum(amount_toman) FILTER (WHERE type = 'order_debit'), 0)::bigint AS spent
    FROM wallet_ledger_entries
    WHERE created_at >= ${from}::timestamptz AND created_at < ${to}::timestamptz
  `);
  return { topUpsToman: Number(result.rows[0]!.topups), spentToman: Number(result.rows[0]!.spent) };
}

/** Discount given and Promotion savings of the orders paid in the window. */
export async function discountTotals(db: Executor, window: Window): Promise<{ discountGivenToman: number; promotionSavingsToman: number }> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ discount: string; promotion: string }>(sql`
    SELECT coalesce(sum(discount_toman), 0)::bigint AS discount, coalesce(sum(promotion_savings_toman), 0)::bigint AS promotion
    FROM orders WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz
  `);
  return { discountGivenToman: Number(result.rows[0]!.discount), promotionSavingsToman: Number(result.rows[0]!.promotion) };
}

/** The codes with the most paid redemptions in the window (a code is matched case-insensitively), then more discount given, then the code. */
export async function topDiscountCodes(db: Executor, window: Window, limit: number): Promise<{ code: string; redemptions: number }[]> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ code: string; n: string }>(sql`
    SELECT min(discount_code) AS code, count(*) AS n
    FROM orders
    WHERE paid_at >= ${from}::timestamptz AND paid_at < ${to}::timestamptz AND discount_code IS NOT NULL
    GROUP BY lower(discount_code)
    ORDER BY count(*) DESC, sum(discount_toman) DESC, lower(discount_code)
    LIMIT ${limit}
  `);
  return result.rows.map((row) => ({ code: row.code, redemptions: Number(row.n) }));
}

/** Average ranking (one decimal is applied by the service) and count of the verified reviews verified in the window. */
export async function reviewAverage(db: Executor, window: Window, perfumeId?: string): Promise<{ average: number | null; count: number }> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ average: string | null; n: string }>(sql`
    SELECT avg(ranking) AS average, count(*) AS n FROM reviews
    WHERE status = 'verified' AND verified_at >= ${from}::timestamptz AND verified_at < ${to}::timestamptz${perfumeId ? sql` AND perfume_id = ${perfumeId}::uuid` : sql``}
  `);
  const row = result.rows[0]!;
  return { average: row.average === null ? null : Number(row.average), count: Number(row.n) };
}

export interface LowReview {
  id: string;
  ranking: number;
  perfumeId: string;
  perfumeNameFa: string | null;
  perfumeNameEn: string | null;
  verifiedAt: Date;
}

/** The latest verified reviews ranked 1 or 2 that were verified in the window. */
export async function latestLowReviews(db: Executor, window: Window, limit: number): Promise<LowReview[]> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ id: string; ranking: number; perfume_id: string; name_fa: string | null; name_en: string | null; verified_at: string | Date }>(sql`
    SELECT r.id, r.ranking, r.perfume_id, p.name_fa, p.name_en, r.verified_at
    FROM reviews r JOIN perfumes p ON p.id = r.perfume_id
    WHERE r.status = 'verified' AND r.ranking <= 2 AND r.verified_at >= ${from}::timestamptz AND r.verified_at < ${to}::timestamptz
    ORDER BY r.verified_at DESC, r.id DESC
    LIMIT ${limit}
  `);
  return result.rows.map((row) => ({ id: row.id, ranking: Number(row.ranking), perfumeId: row.perfume_id, perfumeNameFa: row.name_fa, perfumeNameEn: row.name_en, verifiedAt: new Date(row.verified_at) }));
}

/** Verified reviews ranked 1 or 2 that were verified in the window. */
export async function countLowReviews(db: Executor, window: Window): Promise<number> {
  const { from, to } = bounds(window);
  const result = await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM reviews WHERE status = 'verified' AND ranking <= 2 AND verified_at >= ${from}::timestamptz AND verified_at < ${to}::timestamptz`);
  return Number(result.rows[0]!.n);
}
