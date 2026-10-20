import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  bottleSizes,
  brands,
  mediaObjects,
  occasions,
  perfumeDetailRows,
  perfumeImages,
  perfumeOccasions,
  perfumeScentNotes,
  perfumeSizePrices,
  perfumeSlugs,
  perfumes,
  scentNotes,
} from "../database/schema";

export interface PerfumeRecord {
  id: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  descriptionFa: string | null;
  descriptionEn: string | null;
  brandId: string | null;
  gender: "women" | "men" | "both" | null;
  temperature: "cold" | "warm" | null;
  status: "draft" | "published" | "archived";
  availability: "available" | "unavailable";
  publishedAt: Date | null;
  updatedAt: Date;
}

/** The scalar columns of a perfume that the form edits (the slug is written separately, with its history). */
export interface PerfumeFields {
  nameFa: string | null;
  nameEn: string | null;
  descriptionFa: string | null;
  descriptionEn: string | null;
  brandId: string | null;
  gender: "women" | "men" | "both" | null;
  temperature: "cold" | "warm" | null;
}

export interface Reference {
  id: string;
  nameEn: string;
  nameFa: string | null;
}

const perfumeColumns = {
  id: perfumes.id,
  slug: perfumes.slug,
  nameFa: perfumes.nameFa,
  nameEn: perfumes.nameEn,
  descriptionFa: perfumes.descriptionFa,
  descriptionEn: perfumes.descriptionEn,
  brandId: perfumes.brandId,
  gender: perfumes.gender,
  temperature: perfumes.temperature,
  status: perfumes.status,
  availability: perfumes.availability,
  publishedAt: perfumes.publishedAt,
  updatedAt: perfumes.updatedAt,
};

export async function findPerfume(db: Executor, id: string): Promise<PerfumeRecord | undefined> {
  const [row] = await db.select(perfumeColumns).from(perfumes).where(eq(perfumes.id, id));
  return row as PerfumeRecord | undefined;
}

/** Reads the perfume and locks its row until the transaction ends, so saves of one perfume are serialized. */
export async function findPerfumeLocked(db: Executor, id: string): Promise<PerfumeRecord | undefined> {
  const [row] = await db.select(perfumeColumns).from(perfumes).where(eq(perfumes.id, id)).for("update");
  return row as PerfumeRecord | undefined;
}

export async function insertPerfume(db: Executor, fields: PerfumeFields): Promise<string> {
  const [row] = await db.insert(perfumes).values({ ...fields, status: "draft" }).returning({ id: perfumes.id });
  return row!.id;
}

export async function updatePerfume(db: Executor, id: string, fields: PerfumeFields, updatedAt: Date): Promise<void> {
  await db.update(perfumes).set({ ...fields, updatedAt }).where(eq(perfumes.id, id));
}

/** Moves the perfume to a lifecycle state; `publishedAt` is written only when given (the first publication). */
export async function setStatus(db: Executor, id: string, status: PerfumeRecord["status"], updatedAt: Date, publishedAt?: Date): Promise<void> {
  await db.update(perfumes).set({ status, updatedAt, ...(publishedAt ? { publishedAt } : {}) }).where(eq(perfumes.id, id));
}

export async function setAvailability(db: Executor, id: string, availability: PerfumeRecord["availability"], updatedAt: Date): Promise<void> {
  await db.update(perfumes).set({ availability, updatedAt }).where(eq(perfumes.id, id));
}

export async function setSearchText(db: Executor, id: string, searchText: string): Promise<void> {
  await db.update(perfumes).set({ searchText }).where(eq(perfumes.id, id));
}

// ---- children: classification, detail rows, prices, images ----

export async function loadNotes(db: Executor, perfumeId: string): Promise<Reference[]> {
  return db
    .select({ id: scentNotes.id, nameEn: scentNotes.nameEn, nameFa: scentNotes.nameFa })
    .from(perfumeScentNotes)
    .innerJoin(scentNotes, eq(perfumeScentNotes.scentNoteId, scentNotes.id))
    .where(eq(perfumeScentNotes.perfumeId, perfumeId))
    .orderBy(sql`lower(${scentNotes.nameEn})`, asc(scentNotes.id));
}

export async function loadOccasions(db: Executor, perfumeId: string): Promise<Reference[]> {
  return db
    .select({ id: occasions.id, nameEn: occasions.nameEn, nameFa: occasions.nameFa })
    .from(perfumeOccasions)
    .innerJoin(occasions, eq(perfumeOccasions.occasionId, occasions.id))
    .where(eq(perfumeOccasions.perfumeId, perfumeId))
    .orderBy(sql`lower(${occasions.nameEn})`, asc(occasions.id));
}

export async function loadBrand(db: Executor, brandId: string | null): Promise<Reference | null> {
  if (!brandId) return null;
  const [row] = await db.select({ id: brands.id, nameEn: brands.nameEn, nameFa: brands.nameFa }).from(brands).where(eq(brands.id, brandId));
  return row ?? null;
}

export async function loadDetailRows(db: Executor, perfumeId: string) {
  return db
    .select({ labelFa: perfumeDetailRows.labelFa, valueFa: perfumeDetailRows.valueFa, labelEn: perfumeDetailRows.labelEn, valueEn: perfumeDetailRows.valueEn })
    .from(perfumeDetailRows)
    .where(eq(perfumeDetailRows.perfumeId, perfumeId))
    .orderBy(asc(perfumeDetailRows.position), asc(perfumeDetailRows.id));
}

export async function loadPrices(db: Executor, perfumeId: string): Promise<Record<string, number>> {
  const rows = await db.select({ sizeId: perfumeSizePrices.bottleSizeId, price: perfumeSizePrices.priceToman }).from(perfumeSizePrices).where(eq(perfumeSizePrices.perfumeId, perfumeId));
  return Object.fromEntries(rows.map((row) => [row.sizeId, Number(row.price)]));
}

export async function loadImages(db: Executor, perfumeId: string) {
  return db
    .select({
      mediaObjectId: mediaObjects.id,
      bucket: mediaObjects.bucket,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
      altFa: perfumeImages.altFa,
      altEn: perfumeImages.altEn,
      isPrimary: perfumeImages.isPrimary,
    })
    .from(perfumeImages)
    .innerJoin(mediaObjects, eq(perfumeImages.mediaObjectId, mediaObjects.id))
    .where(eq(perfumeImages.perfumeId, perfumeId))
    .orderBy(asc(perfumeImages.position), asc(perfumeImages.id));
}

/**
 * Share-locks every bottle size until the transaction ends. A publish (or a save of a published
 * perfume) takes it before it reads the enabled sizes, and enabling a size takes the row `FOR UPDATE`:
 * so the two never interleave, and a published perfume cannot end up without a price for an enabled size.
 */
export async function lockBottleSizesShared(db: Executor): Promise<void> {
  await db.select({ id: bottleSizes.id }).from(bottleSizes).for("share");
}

export async function loadEnabledSizes(db: Executor): Promise<{ id: string; sizeMl: number }[]> {
  return db.select({ id: bottleSizes.id, sizeMl: bottleSizes.sizeMl }).from(bottleSizes).where(eq(bottleSizes.enabled, true)).orderBy(asc(bottleSizes.sizeMl));
}

/** Which of the given ids exist, per kind: the server never trusts the client's selection. */
export async function existingIds(db: Executor, kind: "brands" | "scent_notes" | "occasions", ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const table = kind === "brands" ? brands : kind === "scent_notes" ? scentNotes : occasions;
  const rows = await db.select({ id: table.id }).from(table).where(inArray(table.id, ids));
  return new Set(rows.map((row) => row.id));
}

export async function replaceNotes(db: Executor, perfumeId: string, noteIds: string[]): Promise<void> {
  await db.delete(perfumeScentNotes).where(eq(perfumeScentNotes.perfumeId, perfumeId));
  if (noteIds.length) await db.insert(perfumeScentNotes).values(noteIds.map((scentNoteId) => ({ perfumeId, scentNoteId })));
}

export async function replaceOccasions(db: Executor, perfumeId: string, occasionIds: string[]): Promise<void> {
  await db.delete(perfumeOccasions).where(eq(perfumeOccasions.perfumeId, perfumeId));
  if (occasionIds.length) await db.insert(perfumeOccasions).values(occasionIds.map((occasionId) => ({ perfumeId, occasionId })));
}

export async function replaceDetailRows(
  db: Executor,
  perfumeId: string,
  rows: { labelFa: string; valueFa: string; labelEn: string; valueEn: string }[],
): Promise<void> {
  await db.delete(perfumeDetailRows).where(eq(perfumeDetailRows.perfumeId, perfumeId));
  if (rows.length) await db.insert(perfumeDetailRows).values(rows.map((row, position) => ({ perfumeId, position, ...row })));
}

// ---- slugs (current and historical) ----

/** Which of the candidate slugs are in use, by which perfume and whether it is that perfume's current slug. */
export async function slugsInUse(db: Executor, candidates: string[]): Promise<Map<string, { perfumeId: string; isCurrent: boolean }>> {
  if (candidates.length === 0) return new Map();
  const rows = await db.select({ slug: perfumeSlugs.slug, perfumeId: perfumeSlugs.perfumeId, isCurrent: perfumeSlugs.isCurrent }).from(perfumeSlugs).where(inArray(perfumeSlugs.slug, candidates));
  return new Map(rows.map((row) => [row.slug, { perfumeId: row.perfumeId, isCurrent: row.isCurrent }]));
}

export async function insertSlug(db: Executor, perfumeId: string, slug: string): Promise<void> {
  await db.insert(perfumeSlugs).values({ perfumeId, slug, isCurrent: true });
}

/** Clears the "current" flag first: the one-current-slug index is not deferrable. */
export async function markSlugsNotCurrent(db: Executor, perfumeId: string): Promise<void> {
  await db.update(perfumeSlugs).set({ isCurrent: false }).where(and(eq(perfumeSlugs.perfumeId, perfumeId), eq(perfumeSlugs.isCurrent, true)));
}

export async function setPerfumeSlug(db: Executor, perfumeId: string, slug: string | null): Promise<void> {
  await db.update(perfumes).set({ slug }).where(eq(perfumes.id, perfumeId));
}

export async function deleteSlug(db: Executor, perfumeId: string, slug: string): Promise<void> {
  await db.delete(perfumeSlugs).where(and(eq(perfumeSlugs.perfumeId, perfumeId), eq(perfumeSlugs.slug, slug)));
}

// ---- prices ----

/** Which of the given bottle-size ids exist (enabled or staged): a price may be set for either. */
export async function existingSizeIds(db: Executor, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.select({ id: bottleSizes.id }).from(bottleSizes).where(inArray(bottleSizes.id, ids));
  return new Set(rows.map((row) => row.id));
}

/** Makes the perfume's price rows exactly `prices`: sizes left out lose their price, the rest are upserted. */
export async function replacePrices(db: Executor, perfumeId: string, prices: Record<string, number>): Promise<void> {
  const sizeIds = Object.keys(prices);
  if (sizeIds.length === 0) {
    await db.delete(perfumeSizePrices).where(eq(perfumeSizePrices.perfumeId, perfumeId));
    return;
  }
  await db.delete(perfumeSizePrices).where(and(eq(perfumeSizePrices.perfumeId, perfumeId), notInArray(perfumeSizePrices.bottleSizeId, sizeIds)));
  await db
    .insert(perfumeSizePrices)
    .values(sizeIds.map((bottleSizeId) => ({ perfumeId, bottleSizeId, priceToman: prices[bottleSizeId]! })))
    .onConflictDoUpdate({ target: [perfumeSizePrices.perfumeId, perfumeSizePrices.bottleSizeId], set: { priceToman: sql`excluded.price_toman`, updatedAt: new Date() } });
}

// ---- images ----

export interface ImageRow {
  mediaObjectId: string;
  altFa: string | null;
  altEn: string | null;
  position: number;
  isPrimary: boolean;
}

/**
 * Makes the perfume's image rows exactly `rows`: images left out are detached (the media stays
 * registered for media-gc), the others are updated or added, positions follow the given order, and
 * the one-primary index is respected by clearing the flag before setting it.
 */
export async function replaceImages(db: Executor, perfumeId: string, rows: ImageRow[]): Promise<void> {
  const keep = rows.map((row) => row.mediaObjectId);
  await db.delete(perfumeImages).where(keep.length ? and(eq(perfumeImages.perfumeId, perfumeId), notInArray(perfumeImages.mediaObjectId, keep)) : eq(perfumeImages.perfumeId, perfumeId));
  if (rows.length === 0) return;
  await db.update(perfumeImages).set({ isPrimary: false }).where(eq(perfumeImages.perfumeId, perfumeId));
  await db
    .insert(perfumeImages)
    .values(rows.map((row) => ({ perfumeId, ...row })))
    .onConflictDoUpdate({
      target: [perfumeImages.perfumeId, perfumeImages.mediaObjectId],
      set: { altFa: sql`excluded.alt_fa`, altEn: sql`excluded.alt_en`, position: sql`excluded.position`, isPrimary: sql`excluded.is_primary` },
    });
}
