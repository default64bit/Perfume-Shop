import { and, asc, eq, notExists, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { bottleSizes, perfumes, perfumeSizePrices } from "../database/schema";
import type { BottleSizeCoverage } from "../../shared/schemas/admin-bottle-sizes";

export interface BottleSizeRecord {
  id: string;
  sizeMl: number;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  coverage: BottleSizeCoverage;
  pricedCount: number;
  usage: { prices: number; orderLines: number };
}

// Counts are correlated subqueries, as in the taxonomy repositories: the list is short, so one
// round trip per page is simpler than joins. A "price" is a `perfume_size_prices` row (any status).
const count = (query: ReturnType<typeof sql>) => sql<number>`(${query})::int`;
const pricesOfSize = sql`SELECT count(*) FROM perfume_size_prices WHERE perfume_size_prices.bottle_size_id = ${bottleSizes.id}`;
const perfumesWithStatus = (status: string) => sql`SELECT count(*) FROM perfumes WHERE perfumes.status = ${status}`;
const pricedWithStatus = (status: string) =>
  sql`SELECT count(*) FROM perfume_size_prices JOIN perfumes ON perfumes.id = perfume_size_prices.perfume_id WHERE perfume_size_prices.bottle_size_id = ${bottleSizes.id} AND perfumes.status = ${status}`;

const columns = {
  id: bottleSizes.id,
  sizeMl: bottleSizes.sizeMl,
  enabled: bottleSizes.enabled,
  createdAt: bottleSizes.createdAt,
  updatedAt: bottleSizes.updatedAt,
  prices: count(pricesOfSize),
  orderLines: count(sql`SELECT count(*) FROM order_items WHERE order_items.bottle_size_id = ${bottleSizes.id}`),
  publishedTotal: count(perfumesWithStatus("published")),
  publishedPriced: count(pricedWithStatus("published")),
  draftTotal: count(perfumesWithStatus("draft")),
  draftPriced: count(pricedWithStatus("draft")),
  archivedTotal: count(perfumesWithStatus("archived")),
  archivedPriced: count(pricedWithStatus("archived")),
};
type SelectRow = { [K in keyof typeof columns]: K extends "id" ? string : K extends "enabled" ? boolean : K extends "createdAt" | "updatedAt" ? Date : number };

const toRecord = (row: SelectRow): BottleSizeRecord => ({
  id: row.id,
  sizeMl: row.sizeMl,
  enabled: row.enabled,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  coverage: {
    publishedTotal: row.publishedTotal,
    publishedPriced: row.publishedPriced,
    draftMissing: row.draftTotal - row.draftPriced,
    archivedMissing: row.archivedTotal - row.archivedPriced,
  },
  pricedCount: row.prices,
  usage: { prices: row.prices, orderLines: row.orderLines },
});

export async function listBottleSizes(db: Executor, query: { offset: number; limit: number }) {
  const [rows, [counted]] = await Promise.all([
    db.select(columns).from(bottleSizes).orderBy(asc(bottleSizes.sizeMl)).limit(query.limit).offset(query.offset),
    db.select({ total: sql<number>`count(*)::int`, enabled: sql<number>`(count(*) FILTER (WHERE ${bottleSizes.enabled}))::int` }).from(bottleSizes),
  ]);
  return { rows: (rows as SelectRow[]).map(toRecord), total: counted?.total ?? 0, enabledCount: counted?.enabled ?? 0 };
}

export async function findBottleSize(db: Executor, id: string): Promise<BottleSizeRecord | undefined> {
  const [row] = await db.select(columns).from(bottleSizes).where(eq(bottleSizes.id, id));
  return row ? toRecord(row as SelectRow) : undefined;
}

/** Row-locks the size (waits for a publish that holds the sizes shared) and returns its flag, or undefined when it does not exist. */
export async function lockBottleSize(db: Executor, id: string): Promise<{ id: string; sizeMl: number; enabled: boolean } | undefined> {
  const [row] = await db.select({ id: bottleSizes.id, sizeMl: bottleSizes.sizeMl, enabled: bottleSizes.enabled }).from(bottleSizes).where(eq(bottleSizes.id, id)).for("update");
  return row;
}

/** Published perfumes (available or not) that have no price for the size: the ones that keep it from being enabled. */
export async function countPublishedWithoutPrice(db: Executor, sizeId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(perfumes)
    .where(and(eq(perfumes.status, "published"), notExists(db.select({ one: sql`1` }).from(perfumeSizePrices).where(and(eq(perfumeSizePrices.perfumeId, perfumes.id), eq(perfumeSizePrices.bottleSizeId, sizeId))))));
  return row?.total ?? 0;
}

export async function setBottleSizeEnabled(db: Executor, id: string, enabled: boolean): Promise<void> {
  await db.update(bottleSizes).set({ enabled }).where(eq(bottleSizes.id, id));
}

export async function deleteBottleSizeRow(db: Executor, id: string): Promise<void> {
  await db.delete(bottleSizes).where(eq(bottleSizes.id, id));
}

/** What references the size: perfume price rows (any perfume status) and order lines. Delete needs both at 0. */
export async function bottleSizeUsage(db: Executor, id: string): Promise<{ prices: number; orderLines: number }> {
  const [row] = await db
    .select({
      prices: count(sql`SELECT count(*) FROM perfume_size_prices WHERE perfume_size_prices.bottle_size_id = ${id}`),
      orderLines: count(sql`SELECT count(*) FROM order_items WHERE order_items.bottle_size_id = ${id}`),
    })
    .from(sql`(SELECT 1) AS one`);
  return { prices: row?.prices ?? 0, orderLines: row?.orderLines ?? 0 };
}

/** Stages a size: a new row is always disabled. */
export async function insertBottleSize(db: Executor, sizeMl: number): Promise<string> {
  const [row] = await db.insert(bottleSizes).values({ sizeMl, enabled: false }).returning({ id: bottleSizes.id });
  return row!.id;
}
