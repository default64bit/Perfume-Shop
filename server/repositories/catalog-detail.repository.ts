import { and, asc, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  bottleSizes,
  brands,
  mediaObjects,
  occasions,
  perfumeDetailRows,
  perfumeImages,
  perfumeOccasions,
  perfumeSizePrices,
  perfumeSlugs,
  perfumes,
  reviews,
} from "../database/schema";

export interface PerfumeDetailRow {
  id: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  descriptionFa: string | null;
  descriptionEn: string | null;
  gender: "women" | "men" | "both" | null;
  temperature: "cold" | "warm" | null;
  availability: "available" | "unavailable";
  brandNameFa: string | null;
  brandNameEn: string;
}

/**
 * The published perfume that ever held `slug` (current or historical). A draft, archived or unknown
 * slug yields undefined, so the caller cannot tell them apart.
 */
export async function findPublishedBySlug(db: Executor, slug: string): Promise<PerfumeDetailRow | undefined> {
  const [row] = await db
    .select({
      id: perfumes.id,
      slug: perfumes.slug,
      nameFa: perfumes.nameFa,
      nameEn: perfumes.nameEn,
      descriptionFa: perfumes.descriptionFa,
      descriptionEn: perfumes.descriptionEn,
      gender: perfumes.gender,
      temperature: perfumes.temperature,
      availability: perfumes.availability,
      brandNameFa: brands.nameFa,
      brandNameEn: brands.nameEn,
    })
    .from(perfumeSlugs)
    .innerJoin(perfumes, and(eq(perfumes.id, perfumeSlugs.perfumeId), eq(perfumes.status, "published")))
    .innerJoin(brands, eq(brands.id, perfumes.brandId))
    .where(eq(perfumeSlugs.slug, slug))
    .limit(1);
  return row;
}

/** Every image with its media, primary first, then saved position, then id. */
export async function imagesOf(db: Executor, perfumeId: string) {
  return db
    .select({
      altFa: perfumeImages.altFa,
      altEn: perfumeImages.altEn,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
    })
    .from(perfumeImages)
    .innerJoin(mediaObjects, eq(mediaObjects.id, perfumeImages.mediaObjectId))
    .where(eq(perfumeImages.perfumeId, perfumeId))
    .orderBy(sql`${perfumeImages.isPrimary} DESC`, asc(perfumeImages.position), asc(perfumeImages.id));
}

/** The perfume's price in each ENABLED bottle size, ascending by ml. */
export async function enabledSizesOf(db: Executor, perfumeId: string) {
  return db
    .select({ ml: bottleSizes.sizeMl, priceToman: sql<number>`${perfumeSizePrices.priceToman}::bigint`.mapWith(Number) })
    .from(perfumeSizePrices)
    .innerJoin(bottleSizes, and(eq(bottleSizes.id, perfumeSizePrices.bottleSizeId), eq(bottleSizes.enabled, true)))
    .where(eq(perfumeSizePrices.perfumeId, perfumeId))
    .orderBy(asc(bottleSizes.sizeMl));
}

export async function occasionsOf(db: Executor, perfumeId: string) {
  return db
    .select({ id: occasions.id, nameFa: occasions.nameFa, nameEn: occasions.nameEn })
    .from(perfumeOccasions)
    .innerJoin(occasions, eq(occasions.id, perfumeOccasions.occasionId))
    .where(eq(perfumeOccasions.perfumeId, perfumeId));
}

export async function detailRowsOf(db: Executor, perfumeId: string) {
  return db
    .select({
      labelFa: perfumeDetailRows.labelFa,
      valueFa: perfumeDetailRows.valueFa,
      labelEn: perfumeDetailRows.labelEn,
      valueEn: perfumeDetailRows.valueEn,
    })
    .from(perfumeDetailRows)
    .where(eq(perfumeDetailRows.perfumeId, perfumeId))
    .orderBy(asc(perfumeDetailRows.position), asc(perfumeDetailRows.id));
}

/** Verified reviews only; the average is unrounded and null when there are none. */
export async function ratingOf(db: Executor, perfumeId: string): Promise<{ average: number | null; count: number }> {
  const [row] = await db
    .select({
      average: sql<number | null>`avg(${reviews.ranking})::float8`,
      count: sql<number>`count(*)::int`,
    })
    .from(reviews)
    .where(and(eq(reviews.perfumeId, perfumeId), eq(reviews.status, "verified")));
  return { average: row?.average ?? null, count: row?.count ?? 0 };
}

/** The current slug of the published perfume that ever held `slug`; undefined for any other slug. */
export async function currentSlugOfPublished(db: Executor, slug: string): Promise<string | undefined> {
  const [row] = await db
    .select({ slug: perfumes.slug })
    .from(perfumeSlugs)
    .innerJoin(perfumes, and(eq(perfumes.id, perfumeSlugs.perfumeId), eq(perfumes.status, "published")))
    .where(eq(perfumeSlugs.slug, slug))
    .limit(1);
  return row?.slug ?? undefined;
}

/** Every published perfume's current slug, for the sitemap. */
export async function publishedSlugs(db: Executor): Promise<{ slug: string; updatedAt: Date }[]> {
  const rows = await db
    .select({ slug: perfumes.slug, updatedAt: perfumes.updatedAt })
    .from(perfumes)
    .where(eq(perfumes.status, "published"))
    .orderBy(asc(perfumes.slug));
  return rows.flatMap((row) => (row.slug ? [{ slug: row.slug, updatedAt: row.updatedAt }] : []));
}
