import { and, asc, eq, inArray, like, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { brands, mediaObjects, perfumes } from "../database/schema";

export interface BrandRecord {
  id: string;
  nameEn: string;
  nameFa: string | null;
  perfumeCount: number;
  updatedAt: Date;
  /** The brand's image (public object), or null when it has none. */
  image: { mediaObjectId: string; objectKey: string; width: number; height: number; altFa: string; altEn: string } | null;
}

/** Image columns to write: omitted leaves the stored image alone, `null` removes it. */
export type BrandImageValues = { mediaObjectId: string; altFa: string; altEn: string } | null;

const perfumeCount = sql<number>`(SELECT count(*)::int FROM perfumes WHERE perfumes.brand_id = brands.id) + (SELECT count(*)::int FROM promotion_targets WHERE promotion_targets.brand_id = brands.id)`;
const columns = {
  id: brands.id,
  nameEn: brands.nameEn,
  nameFa: brands.nameFa,
  perfumeCount,
  updatedAt: brands.updatedAt,
  mediaObjectId: brands.imageMediaObjectId,
  objectKey: mediaObjects.objectKey,
  width: mediaObjects.width,
  height: mediaObjects.height,
  altFa: brands.imageAltFa,
  altEn: brands.imageAltEn,
};
type BrandSelectRow = { id: string; nameEn: string; nameFa: string | null; perfumeCount: number; updatedAt: Date; mediaObjectId: string | null; objectKey: string | null; width: number | null; height: number | null; altFa: string | null; altEn: string | null };
const toRecord = (row: BrandSelectRow): BrandRecord => ({
  id: row.id,
  nameEn: row.nameEn,
  nameFa: row.nameFa,
  perfumeCount: row.perfumeCount,
  updatedAt: row.updatedAt,
  image:
    row.mediaObjectId && row.objectKey && row.width && row.height
      ? { mediaObjectId: row.mediaObjectId, objectKey: row.objectKey, width: row.width, height: row.height, altFa: row.altFa ?? "", altEn: row.altEn ?? "" }
      : null,
});
const inOrder = [asc(sql`lower(${brands.nameEn})`), asc(brands.id)];

export async function listBrands(db: Executor, query: { pattern?: string; offset: number; limit: number }) {
  const where: SQL | undefined = query.pattern ? like(brands.searchText, query.pattern) : undefined;
  const [rows, [count]] = await Promise.all([
    db.select(columns).from(brands).leftJoin(mediaObjects, eq(brands.imageMediaObjectId, mediaObjects.id)).where(where).orderBy(...inOrder).limit(query.limit).offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(brands).where(where),
  ]);
  return { rows: (rows as BrandSelectRow[]).map(toRecord), total: count?.total ?? 0 };
}

export async function findBrand(db: Executor, id: string): Promise<BrandRecord | undefined> {
  const [row] = await db.select(columns).from(brands).leftJoin(mediaObjects, eq(brands.imageMediaObjectId, mediaObjects.id)).where(eq(brands.id, id));
  return row ? toRecord(row as BrandSelectRow) : undefined;
}

const imageColumns = (image: BrandImageValues) => ({
  imageMediaObjectId: image?.mediaObjectId ?? null,
  imageAltFa: image?.altFa ?? null,
  imageAltEn: image?.altEn ?? null,
});

export async function insertBrand(db: Executor, values: { nameEn: string; nameFa: string | null; searchText: string; image?: BrandImageValues }): Promise<string> {
  const { image, ...fields } = values;
  const [row] = await db.insert(brands).values({ ...fields, ...imageColumns(image ?? null) }).returning({ id: brands.id });
  return row!.id;
}

export async function updateBrand(db: Executor, id: string, values: { nameEn: string; nameFa: string | null; searchText: string; image?: BrandImageValues }): Promise<boolean> {
  const { image, ...fields } = values;
  const rows = await db.update(brands).set({ ...fields, ...(image === undefined ? {} : imageColumns(image)) }).where(eq(brands.id, id)).returning({ id: brands.id });
  return rows.length > 0;
}

export async function deleteBrand(db: Executor, id: string): Promise<boolean> {
  const rows = await db.delete(brands).where(eq(brands.id, id)).returning({ id: brands.id });
  return rows.length > 0;
}

export async function countPerfumesOfBrand(db: Executor, brandId: string): Promise<number> {
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(perfumes).where(eq(perfumes.brandId, brandId));
  return row?.total ?? 0;
}

export async function brandOptionRows(db: Executor, query: { pattern?: string; ids?: string[]; limit: number }) {
  const filters = [query.pattern ? like(brands.searchText, query.pattern) : undefined, query.ids ? inArray(brands.id, query.ids) : undefined].filter(
    (filter): filter is SQL => filter !== undefined,
  );
  return db
    .select({ id: brands.id, nameEn: brands.nameEn, nameFa: brands.nameFa, objectKey: mediaObjects.objectKey })
    .from(brands)
    .leftJoin(mediaObjects, eq(brands.imageMediaObjectId, mediaObjects.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...inOrder)
    .limit(query.limit);
}
