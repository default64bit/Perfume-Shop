import type { Db } from "../database/types";
import { MENU_LIMITS, catalogMenuSchema, type CatalogMenu } from "../../shared/schemas/catalog-menu";
import * as repository from "../repositories/catalog-menu.repository";
import { imageOf, ordered, taxonomyEntry, topNotes } from "./catalog-notes";
import type { PopularRanking } from "./popular-ranking";
import { priceOf, winnersForPerfumes } from "./promotion-pricing";

export interface CatalogMenuDeps {
  db: Db;
  ranking: PopularRanking;
  /** `public.mediaBaseUrl`: the public bucket's base URL; image URLs are this plus the object key. */
  mediaBaseUrl: string;
  /** Locale used for ordering by name; the response carries both locales. */
  locale: "fa" | "en";
}

/**
 * Builds the Shop mega-menu data from published catalog data only. Perfumes come exclusively from
 * the Popular ranking interface; an empty ranking is a normal, successful result.
 */
export async function getCatalogMenu(deps: CatalogMenuDeps): Promise<CatalogMenu> {
  const { db, ranking, mediaBaseUrl, locale } = deps;

  const [brandRows, notes, rankedIds] = await Promise.all([
    repository.brandsWithPublishedPerfumes(db),
    topNotes(db, mediaBaseUrl, locale),
    ranking.top(MENU_LIMITS.popular),
  ]);

  const perfumeRows = await repository.publishedPerfumesByIds(db, rankedIds);
  const perfumeIds = perfumeRows.map((row) => row.id);
  const [images, prices, winners] = await Promise.all([
    repository.cardImages(db, perfumeIds),
    repository.lowestEnabledPrices(db, perfumeIds),
    winnersForPerfumes(db, perfumeIds, new Date()),
  ]);
  const byId = new Map(perfumeRows.map((row) => [row.id, row]));

  const popular: CatalogMenu["popular"] = [];
  for (const id of rankedIds) {
    const perfume = byId.get(id);
    const imageRow = images.get(id);
    const price = prices.get(id);
    const image = imageRow && imageOf(imageRow, { fa: imageRow.altFa, en: imageRow.altEn }, mediaBaseUrl);
    // A card needs a slug, an image and a price; anything else is dropped rather than half-shown.
    if (!perfume?.slug || !image || price === undefined) continue;
    const priced = priceOf(price, winners.get(id) ?? null);
    popular.push({
      slug: perfume.slug,
      name: { fa: perfume.nameFa ?? perfume.nameEn ?? "", en: perfume.nameEn ?? perfume.nameFa ?? "" },
      image,
      fromPriceToman: priced.unitToman,
      listFromPriceToman: priced.listToman,
      promotionPercentage: priced.promotion?.percentage ?? null,
      unavailable: perfume.availability === "unavailable",
    });
    if (popular.length === MENU_LIMITS.popular) break;
  }

  return catalogMenuSchema.parse({
    brands: ordered(brandRows, locale, MENU_LIMITS.brands).map((row) => taxonomyEntry(row, mediaBaseUrl)),
    notes,
    popular,
  });
}
