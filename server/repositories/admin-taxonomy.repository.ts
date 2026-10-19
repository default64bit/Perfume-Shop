import { and, asc, eq, inArray, like, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { occasions, perfumeOccasions, perfumeScentNotes, scentNotes } from "../database/schema";

/**
 * Scent notes and occasions are the same shape (Persian and English names) and are linked to
 * perfumes by one join table each, so one set of queries serves both; a descriptor names the tables.
 */
export interface TaxonomyDescriptor {
  /** Audit entity type and action prefix, e.g. `scent-note`. */
  kind: "scent-note" | "occasion";
  table: typeof scentNotes | typeof occasions;
  link: typeof perfumeScentNotes | typeof perfumeOccasions;
  linkRef: typeof perfumeScentNotes.scentNoteId | typeof perfumeOccasions.occasionId;
}

export const SCENT_NOTE: TaxonomyDescriptor = { kind: "scent-note", table: scentNotes, link: perfumeScentNotes, linkRef: perfumeScentNotes.scentNoteId };
export const OCCASION: TaxonomyDescriptor = { kind: "occasion", table: occasions, link: perfumeOccasions, linkRef: perfumeOccasions.occasionId };

export interface TaxonomyRecord {
  id: string;
  nameFa: string;
  nameEn: string;
  perfumeCount: number;
  updatedAt: Date;
}

const columns = (d: TaxonomyDescriptor) => ({
  id: d.table.id,
  nameFa: d.table.nameFa,
  nameEn: d.table.nameEn,
  perfumeCount: sql<number>`(SELECT count(*)::int FROM ${d.link} WHERE ${d.linkRef} = ${d.table.id})`,
  updatedAt: d.table.updatedAt,
});
const inOrder = (d: TaxonomyDescriptor) => [asc(sql`lower(${d.table.nameEn})`), asc(d.table.id)];

export async function listRecords(db: Executor, d: TaxonomyDescriptor, query: { pattern?: string; offset: number; limit: number }) {
  const where: SQL | undefined = query.pattern ? like(d.table.searchText, query.pattern) : undefined;
  const [rows, [count]] = await Promise.all([
    db.select(columns(d)).from(d.table).where(where).orderBy(...inOrder(d)).limit(query.limit).offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(d.table).where(where),
  ]);
  return { rows: rows as TaxonomyRecord[], total: count?.total ?? 0 };
}

export async function findRecord(db: Executor, d: TaxonomyDescriptor, id: string): Promise<TaxonomyRecord | undefined> {
  const [row] = await db.select(columns(d)).from(d.table).where(eq(d.table.id, id));
  return row as TaxonomyRecord | undefined;
}

export async function insertRecord(db: Executor, d: TaxonomyDescriptor, values: { nameFa: string; nameEn: string; searchText: string }): Promise<string> {
  const [row] = await db.insert(d.table as typeof scentNotes).values(values).returning({ id: d.table.id });
  return row!.id;
}

export async function updateRecord(db: Executor, d: TaxonomyDescriptor, id: string, values: { nameFa: string; nameEn: string; searchText: string }): Promise<void> {
  await db.update(d.table as typeof scentNotes).set(values).where(eq(d.table.id, id));
}

export async function deleteRecord(db: Executor, d: TaxonomyDescriptor, id: string): Promise<void> {
  await db.delete(d.table).where(eq(d.table.id, id));
}

export async function perfumeIdsOf(db: Executor, d: TaxonomyDescriptor, id: string): Promise<string[]> {
  return (await db.select({ id: d.link.perfumeId }).from(d.link).where(eq(d.linkRef, id))).map((row) => row.id);
}

export async function optionRows(db: Executor, d: TaxonomyDescriptor, query: { pattern?: string; ids?: string[]; limit: number }) {
  const filters = [query.pattern ? like(d.table.searchText, query.pattern) : undefined, query.ids ? inArray(d.table.id, query.ids) : undefined].filter(
    (filter): filter is SQL => filter !== undefined,
  );
  return db
    .select({ id: d.table.id, nameEn: d.table.nameEn, nameFa: d.table.nameFa })
    .from(d.table)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...inOrder(d))
    .limit(query.limit);
}
