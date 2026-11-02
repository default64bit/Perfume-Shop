import type { Db } from "../database/types";
import { FAVORITE_ITEMS_PAGE_SIZE, type FavoriteItem, type FavoriteItemsResponse } from "../../shared/schemas/favorites";
import * as catalog from "../repositories/catalog-menu.repository";
import * as repository from "../repositories/favorites.repository";
import { DomainError, validationFailed } from "../utils/domain-errors";
import { decodeFavoritesCursor, encodeFavoritesCursor } from "../utils/favorites-cursor";
import { mediaUrl, perfumeCards } from "./perfume-cards";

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

/**
 * One batch of the user's favorites for the Favorites page, most recently favorited first, with an
 * opaque keyset cursor on `(created_at, perfume_id)` (so adding or removing favorites between
 * batches never repeats or skips a row). A favorite whose perfume is shown in the public catalog is
 * `listed` (or `unavailable` when marked so); anything else (archived, unpublished or incomplete) is
 * `archived`: named, not linked, without a price. The favorite is retained either way. A cursor that
 * does not decode is a `400 validation_failed` naming the cursor.
 */
export async function listFavoriteItems({ db, userId, cursor, mediaBaseUrl }: Base & { cursor?: string; mediaBaseUrl: string }): Promise<FavoriteItemsResponse> {
  let after = null;
  if (cursor !== undefined) {
    after = decodeFavoritesCursor(cursor);
    if (!after) throw validationFailed({ cursor: ["invalid"] });
  }
  // One extra row says whether another batch exists.
  const rows = await repository.favoritesPage(db, userId, after, FAVORITE_ITEMS_PAGE_SIZE + 1);
  const page = rows.slice(0, FAVORITE_ITEMS_PAGE_SIZE);
  const ids = page.map((row) => row.perfumeId);

  // The public cards are the source of what the catalog shows; the rest are archived rows.
  const cards = new Map((await perfumeCards(db, ids, mediaBaseUrl)).map((card) => [card.id, card]));
  const hidden = ids.filter((id) => !cards.has(id));
  const [basics, images] = await Promise.all([repository.perfumeBasics(db, hidden), catalog.cardImages(db, hidden)]);
  const basicsById = new Map(basics.map((row) => [row.id, row]));

  const items = page.map((row): FavoriteItem => {
    const favoritedAt = row.createdAt.toISOString();
    const card = cards.get(row.perfumeId);
    if (card) {
      return {
        perfumeId: card.id,
        state: card.unavailable ? "unavailable" : "listed",
        slug: card.slug,
        name: card.name,
        image: card.image,
        fromPriceToman: card.fromPriceToman,
        listFromPriceToman: card.listFromPriceToman ?? card.fromPriceToman,
        promotionPercentage: card.promotionPercentage ?? null,
        favoritedAt,
      };
    }
    const basic = basicsById.get(row.perfumeId);
    const image = images.get(row.perfumeId);
    const name = { fa: basic?.nameFa ?? basic?.nameEn ?? "", en: basic?.nameEn ?? basic?.nameFa ?? "" };
    return {
      perfumeId: row.perfumeId,
      state: "archived",
      slug: null,
      name,
      image:
        image?.objectKey && image.width && image.height
          ? { url: mediaUrl(mediaBaseUrl, image.objectKey), alt: { fa: image.altFa ?? "", en: image.altEn ?? "" }, width: image.width, height: image.height }
          : null,
      fromPriceToman: null,
      listFromPriceToman: null,
      promotionPercentage: null,
      favoritedAt,
    };
  });
  const last = page.at(-1);
  return { items, nextCursor: rows.length > FAVORITE_ITEMS_PAGE_SIZE && last ? encodeFavoritesCursor({ createdAt: last.createdAtKey, id: last.perfumeId }) : null };
}
