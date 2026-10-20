import { and, asc, desc, eq, exists, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  bottleSizes,
  brands,
  mediaObjects,
  perfumeImages,
  perfumeOccasions,
  perfumeScentNotes,
  perfumeSizePrices,
  perfumes,
  scentNotes,
} from "../database/schema";
import { categoryMatchFor } from "../../shared/utils/catalog-categories";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import type { ShopGender, ShopState } from "../../shared/schemas/shop-query";
import { sortKeyKind, type CatalogCursorPosition } from "../utils/catalog-cursor";
import { containsPattern, perfumeSearchCondition } from "./search.repository";

/** The stored gender values a gender filter value stands for: Women and Men include `both`, Unisex is `both` only. */
const GENDER_VALUES: Record<ShopGender, ("women" | "men" | "both")[]> = {
  women: ["women", "both"],
  men: ["men", "both"],
  unisex: ["both"],
};

export interface CatalogListRow {
  id: string;
  slug: string;
  nameFa: string | null;
  nameEn: string | null;
  availability: "available" | "unavailable";
  brandNameFa: string | null;
  brandNameEn: string;
  /** The lowest enabled-size price, or the selected size's price: integer Toman. */
  price: number;
  /** The sort key the next cursor continues from: an ISO timestamp (microseconds) or integer Toman. */
  key: string | number;
}

export interface CatalogListParams {
  state: ShopState;
  cursor: CatalogCursorPosition | null;
  limit: number;
}

/**
 * One keyset page of the public catalog (shop-page spec "Public catalog list endpoint"). A perfume
 * is listed only when it is published and complete (slug, brand, an image and an enabled-size
 * price), so every page except the last is full. Filters AND across groups and OR within one.
 */
export async function listCatalogPage(db: Executor, params: CatalogListParams): Promise<CatalogListRow[]> {
  const { state, cursor, limit } = params;

  // The prices a perfume is listed and sorted by: its enabled sizes, narrowed to the selected size.
  const prices = db
    .select({
      perfumeId: perfumeSizePrices.perfumeId,
      lo: sql<number>`min(${perfumeSizePrices.priceToman})`.as("lo"),
      hi: sql<number>`max(${perfumeSizePrices.priceToman})`.as("hi"),
    })
    .from(perfumeSizePrices)
    .innerJoin(
      bottleSizes,
      and(
        eq(bottleSizes.id, perfumeSizePrices.bottleSizeId),
        eq(bottleSizes.enabled, true),
        state.size === undefined ? undefined : eq(bottleSizes.sizeMl, state.size),
      ),
    )
    .groupBy(perfumeSizePrices.perfumeId)
    .as("prices");

  const hasImage = exists(
    db
      .select({ one: sql`1` })
      .from(perfumeImages)
      .innerJoin(mediaObjects, eq(mediaObjects.id, perfumeImages.mediaObjectId))
      .where(eq(perfumeImages.perfumeId, perfumes.id)),
  );
  const conditions: (SQL | undefined)[] = [eq(perfumes.status, "published"), isNotNull(perfumes.slug), hasImage];

  if (state.brand.length) conditions.push(inArray(perfumes.brandId, state.brand));
  if (state.note.length) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(perfumeScentNotes)
          .where(and(eq(perfumeScentNotes.perfumeId, perfumes.id), inArray(perfumeScentNotes.scentNoteId, state.note))),
      ),
    );
  }
  if (state.occasion.length) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(perfumeOccasions)
          .where(and(eq(perfumeOccasions.perfumeId, perfumes.id), inArray(perfumeOccasions.occasionId, state.occasion))),
      ),
    );
  }
  if (state.gender.length) conditions.push(inArray(perfumes.gender, [...new Set(state.gender.flatMap((gender) => GENDER_VALUES[gender]))]));
  if (state.temperature.length) conditions.push(inArray(perfumes.temperature, state.temperature));
  if (state.available) conditions.push(eq(perfumes.availability, "available"));
  if (state.priceMin !== undefined) conditions.push(sql`${prices.lo} >= ${state.priceMin}`);
  if (state.priceMax !== undefined) conditions.push(sql`${prices.lo} <= ${state.priceMax}`);
  const normalizedQuery = state.q ? normalizeSearchText(state.q) : "";
  if (normalizedQuery) conditions.push(perfumeSearchCondition(db, containsPattern(normalizedQuery), categoryMatchFor(normalizedQuery)));

  // The sort: a primary key plus the slug as the final, unique tie-break.
  const timestamp = sql<string>`to_char(${perfumes.publishedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const keyKind = sortKeyKind(state.sort);
  const ascending = state.sort === "oldest" || state.sort === "cheapest";
  const primary = keyKind === "price" ? (state.sort === "cheapest" ? prices.lo : prices.hi) : perfumes.publishedAt;
  if (cursor) {
    const key = keyKind === "price" ? sql`${cursor.key}::bigint` : sql`${cursor.key}::timestamptz`;
    const beyond = ascending ? sql`${primary} > ${key}` : sql`${primary} < ${key}`;
    conditions.push(sql`(${beyond} OR (${primary} = ${key} AND ${perfumes.slug} > ${cursor.slug}))`);
  }

  const rows = await db
    .select({
      id: perfumes.id,
      slug: sql<string>`${perfumes.slug}`,
      nameFa: perfumes.nameFa,
      nameEn: perfumes.nameEn,
      availability: perfumes.availability,
      brandNameFa: brands.nameFa,
      brandNameEn: brands.nameEn,
      price: sql<number>`${prices.lo}`.mapWith(Number),
      key: keyKind === "price" ? sql<number>`${primary}`.mapWith(Number) : timestamp,
    })
    .from(perfumes)
    .innerJoin(prices, eq(prices.perfumeId, perfumes.id))
    .innerJoin(brands, eq(brands.id, perfumes.brandId))
    .where(and(...conditions))
    .orderBy(ascending ? asc(primary) : desc(primary), asc(perfumes.slug))
    .limit(limit);
  return rows;
}

export interface NoteOfPerfume {
  perfumeId: string;
  noteId: string;
  nameFa: string;
  nameEn: string;
  /** Published perfumes that carry this note: the card's ordering key. */
  publishedCount: number;
}

/** The scent notes of the given perfumes, each with its published-perfume count. */
export async function notesOfPerfumes(db: Executor, perfumeIds: string[]): Promise<NoteOfPerfume[]> {
  if (perfumeIds.length === 0) return [];
  const links = await db
    .select({ perfumeId: perfumeScentNotes.perfumeId, noteId: scentNotes.id, nameFa: scentNotes.nameFa, nameEn: scentNotes.nameEn })
    .from(perfumeScentNotes)
    .innerJoin(scentNotes, eq(scentNotes.id, perfumeScentNotes.scentNoteId))
    .where(inArray(perfumeScentNotes.perfumeId, perfumeIds));
  const noteIds = [...new Set(links.map((link) => link.noteId))];
  if (noteIds.length === 0) return [];
  const counts = await db
    .select({ noteId: perfumeScentNotes.scentNoteId, count: sql<number>`count(${perfumes.id})::int` })
    .from(perfumeScentNotes)
    .innerJoin(perfumes, and(eq(perfumes.id, perfumeScentNotes.perfumeId), eq(perfumes.status, "published")))
    .where(inArray(perfumeScentNotes.scentNoteId, noteIds))
    .groupBy(perfumeScentNotes.scentNoteId);
  const countOf = new Map(counts.map((row) => [row.noteId, row.count]));
  return links.map((link) => ({ ...link, publishedCount: countOf.get(link.noteId) ?? 0 }));
}

/** The enabled bottle sizes in ml: the only sizes a `size` parameter may name. */
export async function enabledSizeMls(db: Executor): Promise<number[]> {
  const rows = await db.select({ sizeMl: bottleSizes.sizeMl }).from(bottleSizes).where(eq(bottleSizes.enabled, true));
  return rows.map((row) => row.sizeMl);
}
