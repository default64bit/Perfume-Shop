import { and, asc, eq, inArray, like, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { mediaObjects, occasions, perfumeOccasions, perfumeScentNotes, promotionTargets, scentNotes } from "../database/schema";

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
  /** The image columns, for the record types that carry one (scent notes). */
  image?: { mediaId: typeof scentNotes.imageMediaObjectId; altFa: typeof scentNotes.imageAltFa; altEn: typeof scentNotes.imageAltEn };
}

export const SCENT_NOTE: TaxonomyDescriptor = { kind: "scent-note", table: scentNotes, link: perfumeScentNotes, linkRef: perfumeScentNotes.scentNoteId, image: { mediaId: scentNotes.imageMediaObjectId, altFa: scentNotes.imageAltFa, altEn: scentNotes.imageAltEn } };
export const OCCASION: TaxonomyDescriptor = { kind: "occasion", table: occasions, link: perfumeOccasions, linkRef: perfumeOccasions.occasionId };

export interface TaxonomyRecord {
  id: string;
  nameFa: string;
  nameEn: string;
  perfumeCount: number;
  updatedAt: Date;
  /** Only for record types that carry an image: the attached public object, or null. */
  image?: { mediaObjectId: string; objectKey: string; width: number; height: number; altFa: string; altEn: string } | null;
}

/** Image columns to write: omitted leaves the stored image alone, `null` removes it. */
export type TaxonomyImageValues = { mediaObjectId: string; altFa: string; altEn: string } | null;

const columns = (d: TaxonomyDescriptor) => ({
  id: d.table.id,
  nameFa: d.table.nameFa,
  nameEn: d.table.nameEn,
  perfumeCount: sql<number>`(SELECT count(*)::int FROM ${d.link} WHERE ${d.linkRef} = ${d.table.id})`.mapWith(Number),
  updatedAt: d.table.updatedAt,
  mediaObjectId: d.image ? d.image.mediaId : sql<string | null>`NULL`,
  objectKey: d.image ? mediaObjects.objectKey : sql<string | null>`NULL`,
  width: d.image ? mediaObjects.width : sql<number | null>`NULL`,
  height: d.image ? mediaObjects.height : sql<number | null>`NULL`,
  altFa: d.image ? d.image.altFa : sql<string | null>`NULL`,
  altEn: d.image ? d.image.altEn : sql<string | null>`NULL`,
});
type SelectedRow = {
  id: string;
  nameFa: string;
  nameEn: string;
  perfumeCount: number;
  updatedAt: Date;
  mediaObjectId: string | null;
  objectKey: string | null;
  width: number | null;
  height: number | null;
  altFa: string | null;
  altEn: string | null;
};
async function promotionUse(db: Executor, d: TaxonomyDescriptor, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = d.kind === "occasion"
    ? await db.select({ id: promotionTargets.occasionId, total: sql<number>`count(*)::int`.mapWith(Number) }).from(promotionTargets).where(inArray(promotionTargets.occasionId, ids)).groupBy(promotionTargets.occasionId)
    : await db.select({ id: promotionTargets.scentNoteId, total: sql<number>`count(*)::int`.mapWith(Number) }).from(promotionTargets).where(inArray(promotionTargets.scentNoteId, ids)).groupBy(promotionTargets.scentNoteId);
  return new Map(rows.flatMap((row) => (row.id ? [[row.id, row.total]] : [])));
}

async function withPromotionUse(db: Executor, d: TaxonomyDescriptor, records: TaxonomyRecord[]): Promise<TaxonomyRecord[]> {
  const extra = await promotionUse(db, d, records.map((record) => record.id));
  return records.map((record) => ({ ...record, perfumeCount: record.perfumeCount + (extra.get(record.id) ?? 0) }));
}

const toRecord = (d: TaxonomyDescriptor, row: SelectedRow): TaxonomyRecord => ({
  id: row.id,
  nameFa: row.nameFa,
  nameEn: row.nameEn,
  perfumeCount: row.perfumeCount,
  updatedAt: row.updatedAt,
  ...(d.image
    ? {
        image:
          row.mediaObjectId && row.objectKey && row.width && row.height
            ? { mediaObjectId: row.mediaObjectId, objectKey: row.objectKey, width: row.width, height: row.height, altFa: row.altFa ?? "", altEn: row.altEn ?? "" }
            : null,
      }
    : {}),
});
/** The select for a record type, joined to its image object when it has one. */
const selectRecords = (db: Executor, d: TaxonomyDescriptor) => {
  const base = db.select(columns(d)).from(d.table).$dynamic();
  return d.image ? base.leftJoin(mediaObjects, eq(d.image.mediaId, mediaObjects.id)) : base;
};
const imageColumns = (d: TaxonomyDescriptor, image: TaxonomyImageValues) =>
  d.image ? { imageMediaObjectId: image?.mediaObjectId ?? null, imageAltFa: image?.altFa ?? null, imageAltEn: image?.altEn ?? null } : {};
const inOrder = (d: TaxonomyDescriptor) => [asc(sql`lower(${d.table.nameEn})`), asc(d.table.id)];

export async function listRecords(db: Executor, d: TaxonomyDescriptor, query: { pattern?: string; offset: number; limit: number }) {
  const where: SQL | undefined = query.pattern ? like(d.table.searchText, query.pattern) : undefined;
  const [rows, [count]] = await Promise.all([
    selectRecords(db, d).where(where).orderBy(...inOrder(d)).limit(query.limit).offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(d.table).where(where),
  ]);
  return { rows: await withPromotionUse(db, d, (rows as SelectedRow[]).map((row) => toRecord(d, row))), total: count?.total ?? 0 };
}

export async function findRecord(db: Executor, d: TaxonomyDescriptor, id: string): Promise<TaxonomyRecord | undefined> {
  const [row] = await selectRecords(db, d).where(eq(d.table.id, id));
  if (!row) return undefined;
  const [record] = await withPromotionUse(db, d, [toRecord(d, row as SelectedRow)]);
  return record;
}

export async function insertRecord(db: Executor, d: TaxonomyDescriptor, values: { nameFa: string; nameEn: string; searchText: string; image?: TaxonomyImageValues }): Promise<string> {
  const { image, ...fields } = values;
  const [row] = await db.insert(d.table as typeof scentNotes).values({ ...fields, ...imageColumns(d, image ?? null) }).returning({ id: d.table.id });
  return row!.id;
}

export async function updateRecord(db: Executor, d: TaxonomyDescriptor, id: string, values: { nameFa: string; nameEn: string; searchText: string; image?: TaxonomyImageValues }): Promise<void> {
  const { image, ...fields } = values;
  await db.update(d.table as typeof scentNotes).set({ ...fields, ...(image === undefined ? {} : imageColumns(d, image)) }).where(eq(d.table.id, id));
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
  const base = db
    .select({ id: d.table.id, nameEn: d.table.nameEn, nameFa: d.table.nameFa, objectKey: d.image ? mediaObjects.objectKey : sql<string | null>`NULL` })
    .from(d.table)
    .$dynamic();
  return (d.image ? base.leftJoin(mediaObjects, eq(d.image.mediaId, mediaObjects.id)) : base)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...inOrder(d))
    .limit(query.limit);
}
