import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { bottleSizes, occasions, perfumeOccasions, perfumeSizePrices, perfumes } from "../database/schema";
import { unitPriceSql, winningPercentageSql } from "../services/promotion-pricing";

export interface OccasionRow {
  id: string;
  nameFa: string;
  nameEn: string;
  publishedCount: number;
}

/** Occasions referenced by at least one published perfume (published-but-unavailable counts). */
export async function occasionsWithPublishedPerfumes(db: Executor): Promise<OccasionRow[]> {
  return db
    .select({
      id: occasions.id,
      nameFa: occasions.nameFa,
      nameEn: occasions.nameEn,
      publishedCount: sql<number>`count(${perfumes.id})::int`,
    })
    .from(occasions)
    .innerJoin(perfumeOccasions, eq(perfumeOccasions.occasionId, occasions.id))
    .innerJoin(perfumes, and(eq(perfumes.id, perfumeOccasions.perfumeId), eq(perfumes.status, "published")))
    .groupBy(occasions.id);
}

/**
 * The lowest and highest "From" price: each published perfume's lowest ENABLED-size price, then the
 * minimum and maximum of those, in integer Toman. Both null when no published perfume has one.
 */
export async function publishedPriceBounds(db: Executor, now: Date = new Date()): Promise<{ min: number | null; max: number | null }> {
  const percentageSql = winningPercentageSql(
    { id: sql`${perfumes.id}`, brandId: sql`${perfumes.brandId}`, gender: sql`${perfumes.gender}`, temperature: sql`${perfumes.temperature}` },
    now,
  );
  const promoted = unitPriceSql(sql`${perfumeSizePrices.priceToman}`, sql`coalesce(${percentageSql}, 0)`);
  const lowest = db
    .select({ price: sql<number>`min(${promoted})`.as("price") })
    .from(perfumeSizePrices)
    .innerJoin(bottleSizes, and(eq(bottleSizes.id, perfumeSizePrices.bottleSizeId), eq(bottleSizes.enabled, true)))
    .innerJoin(perfumes, and(eq(perfumes.id, perfumeSizePrices.perfumeId), eq(perfumes.status, "published")))
    .groupBy(perfumeSizePrices.perfumeId, perfumes.id)
    .as("lowest");
  const [row] = await db
    .select({
      min: sql<number | null>`min(${lowest.price})::bigint`.mapWith(Number),
      max: sql<number | null>`max(${lowest.price})::bigint`.mapWith(Number),
    })
    .from(lowest);
  return { min: row?.min ?? null, max: row?.max ?? null };
}
