import type { Db } from "../database/types";
import { CARD_NOTES_LIMIT, CATALOG_PAGE_SIZE, catalogListPageSchema, type CatalogListPage, type ShopPerfumeCard } from "../../shared/schemas/catalog-list";
import { parseShopQuery } from "../../shared/schemas/shop-query";
import * as menuRepository from "../repositories/catalog-menu.repository";
import * as repository from "../repositories/catalog-list.repository";
import { DomainError } from "../utils/domain-errors";
import { catalogEvaluationInstant, decodeCatalogCursor, encodeCatalogCursor } from "../utils/catalog-cursor";
import { faName, imageOf, ordered } from "./catalog-notes";

export interface ListPerfumesDeps {
  db: Db;
  mediaBaseUrl: string;
  /** The raw `/shop` query; parsed leniently, so a bad value is dropped and never an error. */
  query: Record<string, unknown>;
  /** The opaque cursor of the batch to continue from; absent for the first batch. */
  cursor?: string | null;
  /** The request time (the Popular window is evaluated against it); defaults to now. */
  now?: Date;
}

/** A malformed cursor, or one issued for another sort: the client restarts from the first batch. */
export const invalidCursor = () => new DomainError(400, "Bad Request", "invalid_cursor");

/**
 * The public catalog in batches of 24 (shop-page spec "Public catalog list endpoint"): published,
 * complete perfumes filtered by the `/shop` state, in the requested sort, with a keyset cursor.
 */
export async function listPerfumes(deps: ListPerfumesDeps): Promise<CatalogListPage> {
  const { db, mediaBaseUrl } = deps;
  const parsed = parseShopQuery(deps.query, { enabledSizes: await repository.enabledSizeMls(db) });
  // An id that names no brand, note or occasion is ignored individually; an id that exists but has no
  // published perfume still filters (and so yields the empty state).
  const known = await repository.existingEntityIds(db, parsed);
  const isKnown = (id: string) => known.has(id);
  const state: typeof parsed = { ...parsed, brand: parsed.brand.filter(isKnown), note: parsed.note.filter(isKnown), occasion: parsed.occasion.filter(isKnown) };
  const unknownIds = [...parsed.brand, ...parsed.note, ...parsed.occasion].filter((id) => !known.has(id));
  const cursor = deps.cursor ? decodeCatalogCursor(deps.cursor, state.sort) : null;
  if (deps.cursor && !cursor) throw invalidCursor();

  const requestNow = deps.now ?? new Date();
  // Later batches keep the first batch's instant. One older than ten minutes, or a cursor from
  // before Promotions (no instant), is priced at the current time.
  const at = catalogEvaluationInstant(cursor?.at, requestNow);
  // A Promotion that is not live (unknown, disabled, scheduled or ended) is dropped and every perfume is listed.
  const livePromotion = state.promotion ? await repository.liveFilterPromotion(db, state.promotion, at) : null;
  const promotionUnavailable = Boolean(state.promotion) && !livePromotion;
  if (promotionUnavailable) delete state.promotion;
  const rows = await repository.listCatalogPage(db, { state, cursor, limit: CATALOG_PAGE_SIZE + 1, now: at });
  const page = rows.slice(0, CATALOG_PAGE_SIZE);
  const last = page[page.length - 1];
  const nextCursor = rows.length > CATALOG_PAGE_SIZE && last ? encodeCatalogCursor({ sort: state.sort, keys: last.keys, slug: last.slug, at: at.toISOString() }) : null;

  const ids = page.map((row) => row.id);
  const [images, noteRows, ratings] = await Promise.all([
    menuRepository.cardImages(db, ids),
    repository.notesOfPerfumes(db, ids),
    repository.ratingsOfPerfumes(db, ids),
  ]);
  const notesByPerfume = Map.groupBy(noteRows, (row) => row.perfumeId);

  const items: ShopPerfumeCard[] = [];
  for (const row of page) {
    const image = images.get(row.id);
    const imageValue = image && imageOf(image, { fa: image.altFa, en: image.altEn }, mediaBaseUrl);
    if (!imageValue) continue;
    const notes = (notesByPerfume.get(row.id) ?? []).map((note) => ({ id: note.noteId, nameFa: note.nameFa, nameEn: note.nameEn, publishedCount: note.publishedCount }));
    items.push({
      id: row.id,
      slug: row.slug,
      name: { fa: row.nameFa ?? row.nameEn ?? "", en: row.nameEn ?? row.nameFa ?? "" },
      image: imageValue,
      fromPriceToman: row.price,
      listFromPriceToman: row.listPrice,
      promotionPercentage: row.promotionPercentage,
      unavailable: row.availability === "unavailable",
      brand: { fa: faName({ nameFa: row.brandNameFa, nameEn: row.brandNameEn }), en: row.brandNameEn },
      notes: {
        fa: ordered(notes, "fa", CARD_NOTES_LIMIT).map((note) => faName(note)),
        en: ordered(notes, "en", CARD_NOTES_LIMIT).map((note) => note.nameEn),
      },
      sizeMl: state.size ?? null,
      rating: ratings.get(row.id) ?? { average: null, count: 0 },
    });
  }
  return catalogListPageSchema.parse({
    items,
    nextCursor,
    unknownIds,
    promotion: livePromotion ? { id: livePromotion.id, title: { fa: livePromotion.titleFa, en: livePromotion.titleEn } } : null,
    promotionUnavailable,
  });
}
