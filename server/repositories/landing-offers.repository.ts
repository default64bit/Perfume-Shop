import { sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { bottleSizes, mediaObjects, perfumeImages, perfumeSizePrices, perfumes, promotions } from "../database/schema";
import { promotionMatchesPerfume } from "../services/promotion-pricing";

export interface OfferRecord {
  id: string;
  titleFa: string;
  titleEn: string;
  subtitleFa: string | null;
  subtitleEn: string | null;
  percentage: number;
  imageObjectKey: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  imageAltFa: string | null;
  imageAltEn: string | null;
}

/**
 * Active Promotions with the given display switch on, for which the shop would list at least one perfume
 * (published, with a slug, an image and an enabled-size price, covered by the target). Highest percentage,
 * then soonest end, then lowest id.
 */
export async function activeOffers(db: Executor, which: "marquee" | "banner", at: Date, limit: number): Promise<OfferRecord[]> {
  const instant = sql`${at.toISOString()}::timestamptz`;
  const flag = which === "marquee" ? promotions.showInMarquee : promotions.showAsBanner;
  const result = await db.execute<Record<string, unknown>>(sql`
    SELECT
      ${promotions.id} AS id,
      ${promotions.titleFa} AS title_fa,
      ${promotions.titleEn} AS title_en,
      ${promotions.subtitleFa} AS subtitle_fa,
      ${promotions.subtitleEn} AS subtitle_en,
      ${promotions.percentage} AS percentage,
      ${mediaObjects.objectKey} AS image_object_key,
      ${mediaObjects.width} AS image_width,
      ${mediaObjects.height} AS image_height,
      ${promotions.imageAltFa} AS image_alt_fa,
      ${promotions.imageAltEn} AS image_alt_en
    FROM ${promotions}
    LEFT JOIN ${mediaObjects} ON ${mediaObjects.id} = ${promotions.imageMediaObjectId}
    WHERE ${promotions.enabled}
      AND ${flag}
      AND ${promotions.startsAt} <= ${instant}
      AND ${promotions.endsAt} > ${instant}
      AND EXISTS (
        SELECT 1 FROM ${perfumes}
        WHERE ${perfumes.status} = 'published'
          AND ${perfumes.slug} IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM ${perfumeImages}
            INNER JOIN ${mediaObjects} AS listed_image ON listed_image.id = ${perfumeImages.mediaObjectId}
            WHERE ${perfumeImages.perfumeId} = ${perfumes.id}
          )
          AND EXISTS (
            SELECT 1 FROM ${perfumeSizePrices}
            INNER JOIN ${bottleSizes} ON ${bottleSizes.id} = ${perfumeSizePrices.bottleSizeId} AND ${bottleSizes.enabled}
            WHERE ${perfumeSizePrices.perfumeId} = ${perfumes.id}
          )
          AND ${promotionMatchesPerfume({ id: sql`${perfumes.id}`, brandId: sql`${perfumes.brandId}`, gender: sql`${perfumes.gender}`, temperature: sql`${perfumes.temperature}` })}
      )
    ORDER BY ${promotions.percentage} DESC, ${promotions.endsAt} ASC, ${promotions.id} ASC
    LIMIT ${limit}
  `);
  const rows = "rows" in result ? result.rows : (result as unknown as Record<string, unknown>[]);
  return rows.map((row) => ({
    id: row.id as string,
    titleFa: row.title_fa as string,
    titleEn: row.title_en as string,
    subtitleFa: (row.subtitle_fa as string | null) ?? null,
    subtitleEn: (row.subtitle_en as string | null) ?? null,
    percentage: Number(row.percentage),
    imageObjectKey: (row.image_object_key as string | null) ?? null,
    imageWidth: row.image_width === null ? null : Number(row.image_width),
    imageHeight: row.image_height === null ? null : Number(row.image_height),
    imageAltFa: (row.image_alt_fa as string | null) ?? null,
    imageAltEn: (row.image_alt_en as string | null) ?? null,
  }));
}
