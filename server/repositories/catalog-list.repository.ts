import { and, asc, desc, eq, exists, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import {
  bottleSizes,
  brands,
  mediaObjects,
  perfumeImages,
  perfumeOccasions,
  occasions,
  perfumeScentNotes,
  perfumeSizePrices,
  perfumes,
  promotions,
  reviews,
  scentNotes,
} from "../database/schema";
import { categoryMatchFor } from "../../shared/utils/catalog-categories";
import { normalizeSearchText } from "../../shared/utils/search-normalize";
import type { ShopGender, ShopState } from "../../shared/schemas/shop-query";
import type { CatalogCursorPosition } from "../utils/catalog-cursor";
import { promotionMatchesPerfume, unitPriceSql, winningPercentageSql } from "../services/promotion-pricing";
import { rankingSubquery, type RankingSort } from "./catalog-ranking.repository";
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
  /** The price the shopper pays for the lowest enabled size, or the selected size: integer Toman. */
  price: number;
  /** The list price of the size that produced `price`. */
  listPrice: number;
  /** The winning Promotion's percentage, or null when the list price is what the shopper pays. */
  promotionPercentage: number | null;
  /** The sort key components the next cursor continues from (see `sortKeyShape`). */
  keys: (string | number)[];
}

export interface CatalogListParams {
  state: ShopState;
  cursor: CatalogCursorPosition | null;
  limit: number;
  /** The request time: the Popular window is evaluated against it. */
  now: Date;
}

/** One component of a sort's ordering key, with how to compare it with a cursor value and how to report it. */
interface SortKey {
  expr: SQL;
  desc: boolean;
  cast: "bigint" | "timestamptz";
  /** The value reported for the cursor: an ISO timestamp text (microseconds) or an integer. */
  out: SQL;
}

const timestampText = (value: SQL | typeof perfumes.publishedAt) => sql<string>`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const RANKING_SORTS: readonly string[] = ["popular", "bestseller", "suggested"];

/**
 * One keyset page of the public catalog (shop-page spec "Public catalog list endpoint"). A perfume
 * is listed only when it is published and complete (slug, brand, an image and an enabled-size
 * price), so every page except the last is full. Filters AND across groups and OR within one.
 */
export async function listCatalogPage(db: Executor, params: CatalogListParams): Promise<CatalogListRow[]> {
  const { state, cursor, limit, now } = params;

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
  // One percentage covers every size, and the markdown is monotonic, so the lowest promoted price
  // is the markdown of the lowest list price. The struck list is that size's list price.
  const percentageSql = winningPercentageSql(
    { id: sql`${perfumes.id}`, brandId: sql`${perfumes.brandId}`, gender: sql`${perfumes.gender}`, temperature: sql`${perfumes.temperature}` },
    now,
  );
  const rate = sql`coalesce(${percentageSql}, 0)`;
  const promoted = (list: SQL) => unitPriceSql(list, rate);
  if (state.available) conditions.push(eq(perfumes.availability, "available"));
  // Target membership of the one named Promotion. It does not ask whether that Promotion wins the price.
  if (state.promotion) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(promotions)
          .where(
            and(
              eq(promotions.id, state.promotion),
              promotionMatchesPerfume({ id: sql`${perfumes.id}`, brandId: sql`${perfumes.brandId}`, gender: sql`${perfumes.gender}`, temperature: sql`${perfumes.temperature}` }),
            ),
          ),
      ),
    );
  }
  if (state.priceMin !== undefined) conditions.push(sql`${promoted(sql`${prices.lo}`)} >= ${state.priceMin}`);
  if (state.priceMax !== undefined) conditions.push(sql`${promoted(sql`${prices.lo}`)} <= ${state.priceMax}`);
  const normalizedQuery = state.q ? normalizeSearchText(state.q) : "";
  if (normalizedQuery) conditions.push(perfumeSearchCondition(db, containsPattern(normalizedQuery), categoryMatchFor(normalizedQuery)));

  // The sort: ordering key components, then the slug as the final, unique tie-break.
  const isRanking = RANKING_SORTS.includes(state.sort);
  const ranking = isRanking ? rankingSubquery(db, state.sort as RankingSort, now) : undefined;
  const keys: SortKey[] = [];
  if (ranking) {
    // Score, then the latest qualifying event (the epoch when there is none), then publication time.
    const score = sql<number>`coalesce(${ranking.score}, 0)`;
    const lastAt = sql`coalesce(${ranking.lastAt}, 'epoch'::timestamptz)`;
    keys.push(
      { expr: score, desc: true, cast: "bigint", out: sql<number>`${score}`.mapWith(Number) },
      { expr: lastAt, desc: true, cast: "timestamptz", out: timestampText(lastAt) },
      { expr: sql`${perfumes.publishedAt}`, desc: true, cast: "timestamptz", out: timestampText(perfumes.publishedAt) },
    );
  } else if (state.sort === "cheapest" || state.sort === "expensive") {
    const price = state.sort === "cheapest" ? promoted(sql`${prices.lo}`) : promoted(sql`${prices.hi}`);
    keys.push({ expr: price, desc: state.sort === "expensive", cast: "bigint", out: sql<number>`${price}`.mapWith(Number) });
  } else {
    keys.push({ expr: sql`${perfumes.publishedAt}`, desc: state.sort === "newest", cast: "timestamptz", out: timestampText(perfumes.publishedAt) });
  }
  if (cursor) {
    const at = (index: number) => (keys[index]!.cast === "bigint" ? sql`${cursor.keys[index]}::bigint` : sql`${cursor.keys[index]}::timestamptz`);
    const equalsBefore = (count: number) => keys.slice(0, count).map((key, index) => sql`${key.expr} = ${at(index)}`);
    const after = keys.map((key, index) => and(...equalsBefore(index), key.desc ? sql`${key.expr} < ${at(index)}` : sql`${key.expr} > ${at(index)}`));
    after.push(and(...equalsBefore(keys.length), sql`${perfumes.slug} > ${cursor.slug}`));
    conditions.push(or(...after));
  }
  const keyColumns = Object.fromEntries(keys.map((key, index) => [`key${index}`, key.out]));

  const query = db
    .select({
      id: perfumes.id,
      slug: sql<string>`${perfumes.slug}`,
      nameFa: perfumes.nameFa,
      nameEn: perfumes.nameEn,
      availability: perfumes.availability,
      brandNameFa: brands.nameFa,
      brandNameEn: brands.nameEn,
      price: sql<number>`${promoted(sql`${prices.lo}`)}`.mapWith(Number),
      listPrice: sql<number>`${prices.lo}`.mapWith(Number),
      promotionPercentage: sql<number | null>`${percentageSql}`.mapWith((value) => (value == null ? null : Number(value))),
      ...keyColumns,
    })
    .from(perfumes)
    .innerJoin(prices, eq(prices.perfumeId, perfumes.id))
    .innerJoin(brands, eq(brands.id, perfumes.brandId));
  const joined = ranking ? query.leftJoin(ranking, eq(ranking.perfumeId, perfumes.id)) : query;
  const rows = await joined
    .where(and(...conditions))
    .orderBy(...keys.map((key) => (key.desc ? desc(key.expr) : asc(key.expr))), asc(perfumes.slug))
    .limit(limit);
  return rows.map((row) => {
    const { id, slug, nameFa, nameEn, availability, brandNameFa, brandNameEn, price, listPrice, promotionPercentage } = row;
    return {
      id,
      slug,
      nameFa,
      nameEn,
      availability,
      brandNameFa,
      brandNameEn,
      price,
      listPrice,
      promotionPercentage,
      keys: keys.map((_, index) => (row as Record<string, unknown>)[`key${index}`] as string | number),
    };
  });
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

/** The verified-review summary of the given perfumes; a perfume with none is absent from the map. */
export async function ratingsOfPerfumes(db: Executor, perfumeIds: string[]): Promise<Map<string, { average: number; count: number }>> {
  if (perfumeIds.length === 0) return new Map();
  const rows = await db
    .select({
      perfumeId: reviews.perfumeId,
      average: sql<number>`avg(${reviews.ranking})::float8`,
      count: sql<number>`count(*)::int`,
    })
    .from(reviews)
    .where(and(inArray(reviews.perfumeId, perfumeIds), eq(reviews.status, "verified")))
    .groupBy(reviews.perfumeId);
  return new Map(rows.map((row) => [row.perfumeId, { average: row.average, count: row.count }]));
}

/** The enabled bottle sizes in ml: the only sizes a `size` parameter may name. */
export async function enabledSizeMls(db: Executor): Promise<number[]> {
  const rows = await db.select({ sizeMl: bottleSizes.sizeMl }).from(bottleSizes).where(eq(bottleSizes.enabled, true));
  return rows.map((row) => row.sizeMl);
}

/** The subset of the given brand, note and occasion ids that name an existing entity (published perfumes or not). */
export async function existingEntityIds(db: Executor, ids: { brand: string[]; note: string[]; occasion: string[] }): Promise<Set<string>> {
  const known = new Set<string>();
  const lookups: Array<[string[], typeof brands | typeof scentNotes | typeof occasions]> = [
    [ids.brand, brands],
    [ids.note, scentNotes],
    [ids.occasion, occasions],
  ];
  await Promise.all(
    lookups.map(async ([list, table]) => {
      if (list.length === 0) return;
      for (const row of await db.select({ id: table.id }).from(table).where(inArray(table.id, list))) known.add(row.id);
    }),
  );
  return known;
}

/**
 * The Promotion a shop address names, when it is live at `at` (enabled, started, not yet ended): its id and
 * both titles. Unknown, disabled, scheduled and ended all answer null, so the page treats them alike.
 */
export async function liveFilterPromotion(db: Executor, id: string, at: Date): Promise<{ id: string; titleFa: string; titleEn: string } | null> {
  const instant = sql`${at.toISOString()}::timestamptz`;
  const [row] = await db
    .select({ id: promotions.id, titleFa: promotions.titleFa, titleEn: promotions.titleEn })
    .from(promotions)
    .where(and(eq(promotions.id, id), eq(promotions.enabled, true), sql`${promotions.startsAt} <= ${instant}`, sql`${promotions.endsAt} > ${instant}`))
    .limit(1);
  return row ?? null;
}
