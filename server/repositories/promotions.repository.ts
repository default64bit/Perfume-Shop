import { and, asc, desc, eq, gt, lte, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { promotions } from "../database/schema";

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

/** Newest first, then id, so two Promotions saved in one step stay in a stable order. */
export async function listPromotions(db: Executor, page: { offset: number; limit: number }) {
  const [rows, [counted]] = await Promise.all([
    db.select(columns).from(promotions).orderBy(desc(promotions.createdAt), desc(promotions.id)).limit(page.limit).offset(page.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(promotions),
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
