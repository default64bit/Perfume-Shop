import { and, eq, inArray, isNull, like, or, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { brands, mediaObjects, perfumeImages, perfumes } from "../database/schema";

export interface ProductListFilters {
  /** `%text%` with LIKE metacharacters escaped, matched against the search text and the slug. */
  pattern?: string;
  status?: "draft" | "published" | "archived";
  availability?: "available" | "unavailable";
  /** A brand id, or `none` for perfumes without a brand. */
  brand?: string;
  gender?: "women" | "men" | "both";
  temperature?: "cold" | "warm";
}

export interface ProductListRecord {
  id: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  brandId: string | null;
  brandNameEn: string | null;
  brandNameFa: string | null;
  status: "draft" | "published" | "archived";
  availability: "available" | "unavailable";
  gender: "women" | "men" | "both" | null;
  updatedAt: Date;
}

export interface ProductImageRecord {
  perfumeId: string;
  mediaObjectId: string;
  bucket: "private" | "public";
  objectKey: string;
  width: number;
  height: number;
  altFa: string | null;
  altEn: string | null;
}

const filtersToWhere = (f: ProductListFilters): SQL | undefined => {
  const conditions: (SQL | undefined)[] = [
    f.pattern ? or(like(perfumes.searchText, f.pattern), like(perfumes.slug, f.pattern)) : undefined,
    f.status ? eq(perfumes.status, f.status) : undefined,
    f.availability ? eq(perfumes.availability, f.availability) : undefined,
    f.gender ? eq(perfumes.gender, f.gender) : undefined,
    f.temperature ? eq(perfumes.temperature, f.temperature) : undefined,
    f.brand === "none" ? isNull(perfumes.brandId) : f.brand ? eq(perfumes.brandId, f.brand) : undefined,
  ];
  const present = conditions.filter((c): c is SQL => c !== undefined);
  return present.length ? and(...present) : undefined;
};

/** Newest-updated first; the id is the stable tie-break. Matches the `perfumes_updated_idx` index. */
export async function listProducts(db: Executor, filters: ProductListFilters, page: { offset: number; limit: number }) {
  const where = filtersToWhere(filters);
  const [rows, [count]] = await Promise.all([
    db
      .select({
        id: perfumes.id,
        slug: perfumes.slug,
        nameFa: perfumes.nameFa,
        nameEn: perfumes.nameEn,
        brandId: perfumes.brandId,
        brandNameEn: brands.nameEn,
        brandNameFa: brands.nameFa,
        status: perfumes.status,
        availability: perfumes.availability,
        gender: perfumes.gender,
        updatedAt: perfumes.updatedAt,
      })
      .from(perfumes)
      .leftJoin(brands, eq(perfumes.brandId, brands.id))
      .where(where)
      .orderBy(sql`${perfumes.updatedAt} DESC NULLS LAST`, sql`${perfumes.id} DESC NULLS LAST`)
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(perfumes).where(where),
  ]);
  return { rows: rows as ProductListRecord[], total: count?.total ?? 0 };
}

/** The image to show for each perfume: the one flagged primary, else the first by position. */
export async function primaryImages(db: Executor, perfumeIds: string[]): Promise<Map<string, ProductImageRecord>> {
  if (perfumeIds.length === 0) return new Map();
  const rows = await db
    .select({
      perfumeId: perfumeImages.perfumeId,
      mediaObjectId: mediaObjects.id,
      bucket: mediaObjects.bucket,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
      altFa: perfumeImages.altFa,
      altEn: perfumeImages.altEn,
    })
    .from(perfumeImages)
    .innerJoin(mediaObjects, eq(perfumeImages.mediaObjectId, mediaObjects.id))
    .where(inArray(perfumeImages.perfumeId, perfumeIds))
    .orderBy(perfumeImages.perfumeId, sql`${perfumeImages.isPrimary} DESC`, perfumeImages.position, perfumeImages.id);
  const first = new Map<string, ProductImageRecord>();
  for (const row of rows as ProductImageRecord[]) if (!first.has(row.perfumeId)) first.set(row.perfumeId, row);
  return first;
}
