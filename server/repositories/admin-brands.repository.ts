import { and, asc, eq, inArray, like, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { brands, perfumes } from "../database/schema";

export interface BrandRecord {
  id: string;
  nameEn: string;
  nameFa: string | null;
  perfumeCount: number;
  updatedAt: Date;
}

const perfumeCount = sql<number>`(SELECT count(*)::int FROM perfumes WHERE perfumes.brand_id = brands.id)`;
const columns = {
  id: brands.id,
  nameEn: brands.nameEn,
  nameFa: brands.nameFa,
  perfumeCount,
  updatedAt: brands.updatedAt,
};
const inOrder = [asc(sql`lower(${brands.nameEn})`), asc(brands.id)];

export async function listBrands(db: Executor, query: { pattern?: string; offset: number; limit: number }) {
  const where: SQL | undefined = query.pattern ? like(brands.searchText, query.pattern) : undefined;
  const [rows, [count]] = await Promise.all([
    db.select(columns).from(brands).where(where).orderBy(...inOrder).limit(query.limit).offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(brands).where(where),
  ]);
  return { rows: rows as BrandRecord[], total: count?.total ?? 0 };
}

export async function findBrand(db: Executor, id: string): Promise<BrandRecord | undefined> {
  const [row] = await db.select(columns).from(brands).where(eq(brands.id, id));
  return row as BrandRecord | undefined;
}

export async function insertBrand(db: Executor, values: { nameEn: string; nameFa: string | null; searchText: string }): Promise<string> {
  const [row] = await db.insert(brands).values(values).returning({ id: brands.id });
  return row!.id;
}

export async function updateBrand(db: Executor, id: string, values: { nameEn: string; nameFa: string | null; searchText: string }): Promise<boolean> {
  const rows = await db.update(brands).set(values).where(eq(brands.id, id)).returning({ id: brands.id });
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
    .select({ id: brands.id, nameEn: brands.nameEn, nameFa: brands.nameFa })
    .from(brands)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...inOrder)
    .limit(query.limit);
}
