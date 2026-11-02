import { eq, inArray } from "drizzle-orm";
import type { Executor } from "../database/types";
import { bottleSizes, perfumeSizePrices, perfumes } from "../database/schema";

export async function perfumeStates(db: Executor, ids: string[]) {
  if (ids.length === 0) return [];
  return db.select({ id: perfumes.id, status: perfumes.status, availability: perfumes.availability }).from(perfumes).where(inArray(perfumes.id, ids));
}

/** Each requested perfume's price in each bottle size, with whether that size is globally enabled. */
export async function sizePrices(db: Executor, ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      perfumeId: perfumeSizePrices.perfumeId,
      sizeMl: bottleSizes.sizeMl,
      enabled: bottleSizes.enabled,
      priceToman: perfumeSizePrices.priceToman,
    })
    .from(perfumeSizePrices)
    .innerJoin(bottleSizes, eq(bottleSizes.id, perfumeSizePrices.bottleSizeId))
    .where(inArray(perfumeSizePrices.perfumeId, ids));
}
