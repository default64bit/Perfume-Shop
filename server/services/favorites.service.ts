import type { Db } from "../database/types";
import { DomainError } from "../utils/domain-errors";
import * as repository from "../repositories/favorites.repository";

interface Base {
  db: Db;
  userId: string;
}

/**
 * Saves a published perfume (available or not) as the user's favorite. Idempotent. A perfume that is
 * not published (draft, archived, unknown) is refused with the same not-found error, so the caller
 * can explain why nothing was saved and nothing leaks about unpublished perfumes.
 */
export async function addFavorite({ db, userId, perfumeId }: Base & { perfumeId: string }): Promise<void> {
  if (!(await repository.isPublishedPerfume(db, perfumeId))) {
    throw new DomainError(404, "Not Found", "perfume_not_found");
  }
  await repository.insertFavorite(db, userId, perfumeId);
}

/** Removes the favorite whatever the perfume's state is now (archived favorites are retained and removable). Idempotent. */
export async function removeFavorite({ db, userId, perfumeId }: Base & { perfumeId: string }): Promise<void> {
  await repository.deleteFavorite(db, userId, perfumeId);
}

/** Which of the given perfume ids this user currently has favorited. */
export function favoritedAmong({ db, userId, perfumeIds }: Base & { perfumeIds: string[] }): Promise<string[]> {
  return repository.favoritedPerfumeIds(db, userId, perfumeIds);
}
