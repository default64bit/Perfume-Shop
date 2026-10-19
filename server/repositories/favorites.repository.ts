import { and, eq, inArray } from "drizzle-orm";
import type { Executor } from "../database/types";
import { favorites, perfumes } from "../database/schema";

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
