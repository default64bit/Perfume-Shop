import { and, desc, asc, eq, exists, inArray, like, or, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  brands,
  mediaObjects,
  occasions,
  perfumeOccasions,
  perfumeScentNotes,
  perfumes,
  scentNotes,
} from "../database/schema";
import type { CategoryMatch } from "../../shared/utils/catalog-categories";
import type { TaxonomyRow } from "./catalog-menu.repository";

/** `%q%` with the LIKE metacharacters escaped, so a query is always matched literally. */
export const containsPattern = (normalizedQuery: string) => `%${normalizedQuery.replace(/[\\%_]/g, "\\$&")}%`;

export interface PerfumeCandidate {
  id: string;
  nameFa: string | null;
  nameEn: string | null;
}

/**
 * The search predicate shared by the landing suggestions and the shop results: the perfume's own
 * searchable text, its brand, a scent note or an occasion contains the query, or the caller matched
 * its category (gender / temperature).
 */
export function perfumeSearchCondition(db: Executor, pattern: string, category: CategoryMatch): SQL {
  const viaBrand = exists(
    db.select({ one: sql`1` }).from(brands).where(and(eq(brands.id, perfumes.brandId), like(brands.searchText, pattern))),
  );
  const viaNote = exists(
    db
      .select({ one: sql`1` })
      .from(perfumeScentNotes)
      .innerJoin(scentNotes, eq(scentNotes.id, perfumeScentNotes.scentNoteId))
      .where(and(eq(perfumeScentNotes.perfumeId, perfumes.id), like(scentNotes.searchText, pattern))),
  );
  const viaOccasion = exists(
    db
      .select({ one: sql`1` })
      .from(perfumeOccasions)
      .innerJoin(occasions, eq(occasions.id, perfumeOccasions.occasionId))
      .where(and(eq(perfumeOccasions.perfumeId, perfumes.id), like(occasions.searchText, pattern))),
  );
  const matches: SQL[] = [like(perfumes.searchText, pattern), viaBrand, viaNote, viaOccasion];
  if (category.genders.length) matches.push(inArray(perfumes.gender, category.genders));
  if (category.temperatures.length) matches.push(inArray(perfumes.temperature, category.temperatures));
  return or(...matches)!;
}

/**
 * Published perfumes matching the search predicate. Newest first, then slug; the caller re-ranks a
 * bounded window.
 */
export async function matchingPerfumes(
  db: Executor,
  pattern: string,
  category: CategoryMatch,
  limit: number,
): Promise<PerfumeCandidate[]> {
  return db
    .select({ id: perfumes.id, nameFa: perfumes.nameFa, nameEn: perfumes.nameEn })
    .from(perfumes)
    .where(and(eq(perfumes.status, "published"), perfumeSearchCondition(db, pattern, category)))
    .orderBy(desc(perfumes.publishedAt), asc(perfumes.slug))
    .limit(limit);
}

const count = sql<number>`count(${perfumes.id})::int`;

/** Brands matching the query that at least one published perfume references. */
export function matchingBrands(db: Executor, pattern: string, limit: number): Promise<TaxonomyRow[]> {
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
    .where(like(brands.searchText, pattern))
    .groupBy(brands.id, mediaObjects.id)
    .orderBy(desc(count), asc(brands.nameEn))
    .limit(limit);
}

/** Scent notes matching the query that at least one published perfume references. */
export function matchingNotes(db: Executor, pattern: string, limit: number): Promise<TaxonomyRow[]> {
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
    .where(like(scentNotes.searchText, pattern))
    .groupBy(scentNotes.id, mediaObjects.id)
    .orderBy(desc(count), asc(scentNotes.nameEn))
    .limit(limit);
}

/** Brand names of the given perfumes (a perfume without a brand is absent from the map). */
export async function brandNamesByPerfumeId(
  db: Executor,
  perfumeIds: string[],
): Promise<Map<string, { nameFa: string | null; nameEn: string }>> {
  if (perfumeIds.length === 0) return new Map();
  const rows = await db
    .select({ perfumeId: perfumes.id, nameFa: brands.nameFa, nameEn: brands.nameEn })
    .from(perfumes)
    .innerJoin(brands, eq(brands.id, perfumes.brandId))
    .where(inArray(perfumes.id, perfumeIds));
  return new Map(rows.map((row) => [row.perfumeId, { nameFa: row.nameFa, nameEn: row.nameEn }]));
}
