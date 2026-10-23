import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { favorites, perfumes } from "../database/schema";
import type { FavoritesCursorPosition } from "../utils/favorites-cursor";

export async function isPublishedPerfume(db: Executor, perfumeId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: perfumes.id })
    .from(perfumes)
    .where(and(eq(perfumes.id, perfumeId), eq(perfumes.status, "published")))
    .limit(1);
  return row !== undefined;
}

/** One active favorite per user and perfume: a repeat is a no-op. */
export async function insertFavorite(db: Executor, userId: string, perfumeId: string): Promise<void> {
  await db.insert(favorites).values({ userId, perfumeId }).onConflictDoNothing();
}

export async function deleteFavorite(db: Executor, userId: string, perfumeId: string): Promise<void> {
  await db.delete(favorites).where(and(eq(favorites.userId, userId), eq(favorites.perfumeId, perfumeId)));
}

export async function favoritedPerfumeIds(db: Executor, userId: string, perfumeIds: string[]): Promise<string[]> {
  if (perfumeIds.length === 0) return [];
  const rows = await db
    .select({ perfumeId: favorites.perfumeId })
    .from(favorites)
    .where(and(eq(favorites.userId, userId), inArray(favorites.perfumeId, perfumeIds)));
  return rows.map((row) => row.perfumeId);
}

export interface FavoriteRow {
  perfumeId: string;
  createdAt: Date;
  /** The key the cursor continues from: microsecond-precise ISO text. */
  createdAtKey: string;
}

/**
 * One keyset batch of the user's favorites, most recently favorited first, strictly after the cursor
 * position on `(created_at, perfume_id)`. Returns up to `limit` rows.
 */
export async function favoritesPage(db: Executor, userId: string, after: FavoritesCursorPosition | null, limit: number): Promise<FavoriteRow[]> {
  return db
    .select({
      perfumeId: favorites.perfumeId,
      createdAt: favorites.createdAt,
      createdAtKey: sql<string>`to_char(${favorites.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
    })
    .from(favorites)
    .where(
      and(
        eq(favorites.userId, userId),
        after ? sql`(${favorites.createdAt}, ${favorites.perfumeId}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)` : undefined,
      ),
    )
    .orderBy(desc(favorites.createdAt), desc(favorites.perfumeId))
    .limit(limit);
}

export interface PerfumeBasics {
  id: string;
  nameFa: string | null;
  nameEn: string | null;
}

/** Names of the given perfumes whatever their state: an archived favorite is still named. */
export async function perfumeBasics(db: Executor, ids: string[]): Promise<PerfumeBasics[]> {
  if (ids.length === 0) return [];
  return db.select({ id: perfumes.id, nameFa: perfumes.nameFa, nameEn: perfumes.nameEn }).from(perfumes).where(inArray(perfumes.id, ids));
}
