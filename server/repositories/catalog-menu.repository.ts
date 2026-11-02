import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  bottleSizes,
  brands,
  mediaObjects,
  perfumeImages,
  perfumeScentNotes,
  perfumeSizePrices,
  perfumes,
  scentNotes,
} from "../database/schema";

export interface MediaRow {
  objectKey: string | null;
  width: number | null;
  height: number | null;
}

export interface TaxonomyRow extends MediaRow {
  id: string;
  nameFa: string | null;
  nameEn: string;
  altFa: string | null;
  altEn: string | null;
  publishedCount: number;
}

/** Brands referenced by at least one published perfume (published-but-unavailable counts). */
export async function brandsWithPublishedPerfumes(db: Executor): Promise<TaxonomyRow[]> {
  const count = sql<number>`count(${perfumes.id})::int`;
  return db
    .select({
      id: brands.id,
      nameFa: brands.nameFa,
      nameEn: brands.nameEn,
      altFa: brands.imageAltFa,
      altEn: brands.imageAltEn,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
      publishedCount: count,
    })
    .from(brands)
    .innerJoin(perfumes, and(eq(perfumes.brandId, brands.id), eq(perfumes.status, "published")))
    .leftJoin(mediaObjects, eq(mediaObjects.id, brands.imageMediaObjectId))
    .groupBy(brands.id, mediaObjects.id);
}

export async function notesWithPublishedPerfumes(db: Executor): Promise<TaxonomyRow[]> {
  const count = sql<number>`count(${perfumes.id})::int`;
  return db
    .select({
      id: scentNotes.id,
      nameFa: scentNotes.nameFa,
      nameEn: scentNotes.nameEn,
      altFa: scentNotes.imageAltFa,
      altEn: scentNotes.imageAltEn,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
      publishedCount: count,
    })
    .from(scentNotes)
    .innerJoin(perfumeScentNotes, eq(perfumeScentNotes.scentNoteId, scentNotes.id))
    .innerJoin(perfumes, and(eq(perfumes.id, perfumeScentNotes.perfumeId), eq(perfumes.status, "published")))
    .leftJoin(mediaObjects, eq(mediaObjects.id, scentNotes.imageMediaObjectId))
    .groupBy(scentNotes.id, mediaObjects.id);
}

export interface PerfumeCardRow {
  id: string;
  slug: string | null;
  nameFa: string | null;
  nameEn: string | null;
  availability: "available" | "unavailable";
}

/** Published perfumes only: a draft or archived id from the ranking is silently dropped. */
export async function publishedPerfumesByIds(db: Executor, ids: string[]): Promise<PerfumeCardRow[]> {
  if (ids.length === 0) return [];
  return db
    .select({
      id: perfumes.id,
      slug: perfumes.slug,
      nameFa: perfumes.nameFa,
      nameEn: perfumes.nameEn,
      availability: perfumes.availability,
    })
    .from(perfumes)
    .where(and(inArray(perfumes.id, ids), eq(perfumes.status, "published")));
}

export interface PerfumeImageRow extends MediaRow {
  perfumeId: string;
  altFa: string | null;
  altEn: string | null;
}

/** Each perfume's primary image, else its first by position, then id. */
export async function cardImages(db: Executor, perfumeIds: string[]): Promise<Map<string, PerfumeImageRow>> {
  if (perfumeIds.length === 0) return new Map();
  const rows = await db
    .select({
      perfumeId: perfumeImages.perfumeId,
      altFa: perfumeImages.altFa,
      altEn: perfumeImages.altEn,
      objectKey: mediaObjects.objectKey,
      width: mediaObjects.width,
      height: mediaObjects.height,
    })
    .from(perfumeImages)
    .innerJoin(mediaObjects, eq(mediaObjects.id, perfumeImages.mediaObjectId))
    .where(inArray(perfumeImages.perfumeId, perfumeIds))
    .orderBy(
      asc(perfumeImages.perfumeId),
      sql`${perfumeImages.isPrimary} DESC`,
      asc(perfumeImages.position),
      asc(perfumeImages.id),
    );
  const first = new Map<string, PerfumeImageRow>();
  for (const row of rows) if (!first.has(row.perfumeId)) first.set(row.perfumeId, row);
  return first;
}

/** Lowest price among each perfume's ENABLED bottle sizes, in integer Toman. */
export async function lowestEnabledPrices(db: Executor, perfumeIds: string[]): Promise<Map<string, number>> {
  if (perfumeIds.length === 0) return new Map();
  const rows = await db
    .select({
      perfumeId: perfumeSizePrices.perfumeId,
      price: sql<number>`min(${perfumeSizePrices.priceToman})::bigint`.mapWith(Number),
    })
    .from(perfumeSizePrices)
    .innerJoin(bottleSizes, and(eq(bottleSizes.id, perfumeSizePrices.bottleSizeId), eq(bottleSizes.enabled, true)))
    .where(inArray(perfumeSizePrices.perfumeId, perfumeIds))
    .groupBy(perfumeSizePrices.perfumeId);
  return new Map(rows.map((row) => [row.perfumeId, row.price]));
}

/** Newest published perfumes: publication time descending, then slug ascending. */
export async function newestPublishedPerfumeIds(db: Executor, limit: number, excludeIds: string[]): Promise<string[]> {
  const rows = await db
    .select({ id: perfumes.id })
    .from(perfumes)
    .where(and(eq(perfumes.status, "published"), excludeIds.length ? notInArray(perfumes.id, excludeIds) : undefined))
    .orderBy(desc(perfumes.publishedAt), asc(perfumes.slug))
    .limit(limit);
  return rows.map((row) => row.id);
}

/** Gender and temperature of the given perfumes, for filter checks on already-ranked ids. */
export async function perfumeFacets(
  db: Executor,
  ids: string[],
): Promise<Map<string, { gender: "women" | "men" | "both"; temperature: "cold" | "warm" }>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: perfumes.id, gender: perfumes.gender, temperature: perfumes.temperature })
    .from(perfumes)
    .where(inArray(perfumes.id, ids));
  // Draft perfumes may lack these; a published perfume always has both (database check constraint).
  const facets = new Map<string, { gender: "women" | "men" | "both"; temperature: "cold" | "warm" }>();
  for (const row of rows) if (row.gender && row.temperature) facets.set(row.id, { gender: row.gender, temperature: row.temperature });
  return facets;
}
