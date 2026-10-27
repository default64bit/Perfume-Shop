import { and, asc, desc, eq, gt, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { promotions } from "../database/schema";
import type { PromotionStatus } from "../../shared/utils/promotion-status";

export interface PromotionRecord {
  id: string;
  titleFa: string;
  titleEn: string;
  percentage: number;
  startsAt: Date;
  endsAt: Date;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PromotionValues {
  titleFa: string;
  titleEn: string;
  percentage: number;
  startsAt: Date;
  endsAt: Date;
  enabled: boolean;
}

const columns = {
  id: promotions.id,
  titleFa: promotions.titleFa,
  titleEn: promotions.titleEn,
  percentage: promotions.percentage,
  startsAt: promotions.startsAt,
  endsAt: promotions.endsAt,
  enabled: promotions.enabled,
  createdAt: promotions.createdAt,
  updatedAt: promotions.updatedAt,
};

export interface PromotionListFilters {
  /** `%text%` with LIKE metacharacters escaped, matched case-insensitively against either title. */
  pattern?: string;
  status?: PromotionStatus;
}

function statusCondition(status: PromotionStatus, now: Date): SQL {
  const at = sql`${now.toISOString()}::timestamptz`;
  switch (status) {
    case "disabled":
      return sql`NOT ${promotions.enabled}`;
    case "scheduled":
      return sql`(${promotions.enabled} AND ${at} < ${promotions.startsAt})`;
    case "ended":
      return sql`(${promotions.enabled} AND ${at} >= ${promotions.endsAt})`;
    default:
      return sql`(${promotions.enabled} AND ${at} >= ${promotions.startsAt} AND ${at} < ${promotions.endsAt})`;
  }
}

/** Newest first, then id, so two Promotions saved in one step stay in a stable order. */
export async function listPromotions(db: Executor, filters: PromotionListFilters, page: { offset: number; limit: number }, now: Date) {
  const conditions = [
    filters.pattern ? or(ilike(promotions.titleFa, filters.pattern), ilike(promotions.titleEn, filters.pattern)) : undefined,
    filters.status ? statusCondition(filters.status, now) : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = conditions.length ? and(...conditions) : undefined;
  const [rows, [counted]] = await Promise.all([
    db.select(columns).from(promotions).where(where).orderBy(desc(promotions.createdAt), desc(promotions.id)).limit(page.limit).offset(page.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(promotions).where(where),
  ]);
  return { rows, total: counted?.total ?? 0 };
}

export async function findPromotion(db: Executor, id: string): Promise<PromotionRecord | undefined> {
  const [row] = await db.select(columns).from(promotions).where(eq(promotions.id, id)).limit(1);
  return row;
}

export async function insertPromotion(tx: Executor, values: PromotionValues, createdBy: string): Promise<string> {
  const [row] = await tx.insert(promotions).values({ ...values, createdBy }).returning({ id: promotions.id });
  return row!.id;
}

/**
 * The one active all-products Promotion that wins at `now`: highest percentage, then soonest end,
 * then lowest id. The end is exclusive. `now` is an argument; this does not read the clock.
 */
export async function winningAllProductsPromotion(db: Executor, now: Date): Promise<{ id: string; percentage: number } | null> {
  const [row] = await db
    .select({ id: promotions.id, percentage: promotions.percentage })
    .from(promotions)
    .where(and(eq(promotions.enabled, true), lte(promotions.startsAt, now), gt(promotions.endsAt, now)))
    .orderBy(desc(promotions.percentage), asc(promotions.endsAt), asc(promotions.id))
    .limit(1);
  return row ?? null;
}
