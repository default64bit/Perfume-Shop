import { asc, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { bottleSizes } from "../database/schema";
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
    db.select({ total: sql<number>`count(*)::int` }).from(bottleSizes),
  ]);
  return { rows: (rows as SelectRow[]).map(toRecord), total: counted?.total ?? 0 };
}

export async function findBottleSize(db: Executor, id: string): Promise<BottleSizeRecord | undefined> {
  const [row] = await db.select(columns).from(bottleSizes).where(eq(bottleSizes.id, id));
  return row ? toRecord(row as SelectRow) : undefined;
}

/** Stages a size: a new row is always disabled. */
export async function insertBottleSize(db: Executor, sizeMl: number): Promise<string> {
  const [row] = await db.insert(bottleSizes).values({ sizeMl, enabled: false }).returning({ id: bottleSizes.id });
  return row!.id;
}
