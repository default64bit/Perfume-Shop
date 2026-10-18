import type { Db } from "../database/types";
import { MENU_LIMITS, catalogMenuSchema, type CatalogMenu, type MenuImage } from "../../shared/schemas/catalog-menu";
import * as repository from "../repositories/catalog-menu.repository";
import type { PopularRanking } from "./popular-ranking";

export interface CatalogMenuDeps {
  db: Db;
  ranking: PopularRanking;
  /** `public.mediaBaseUrl`: the public bucket's base URL; image URLs are this plus the object key. */
  mediaBaseUrl: string;
  /** Locale used for ordering by name; the response carries both locales. */
  locale: "fa" | "en";
}

type Localized = { nameFa: string | null; nameEn: string };

/** A brand without a Persian alias shows its English name in Persian too. */
const faName = (row: Localized) => row.nameFa?.trim() || row.nameEn;

function imageOf(
  row: { objectKey: string | null; width: number | null; height: number | null },
  alt: { fa: string | null; en: string | null },
  mediaBaseUrl: string,
): MenuImage | undefined {
  if (!row.objectKey || !row.width || !row.height) return undefined;
  return {
    url: `${mediaBaseUrl.replace(/\/+$/, "")}/${row.objectKey.replace(/^\/+/, "")}`,
    alt: { fa: alt.fa ?? "", en: alt.en ?? "" },
    width: row.width,
    height: row.height,
  };
}

function ordered<T extends Localized & { id: string; publishedCount: number }>(rows: T[], locale: "fa" | "en", limit: number): T[] {
  const collator = new Intl.Collator(locale === "fa" ? "fa" : "en");
  const nameOf = (row: T) => (locale === "fa" ? faName(row) : row.nameEn);
  return [...rows]
    .sort(
      (a, b) =>
        b.publishedCount - a.publishedCount || collator.compare(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, limit);
}

/**
 * Builds the Shop mega-menu data from published catalog data only. Perfumes come exclusively from
 * the Popular ranking interface; an empty ranking is a normal, successful result.
 */
export async function getCatalogMenu(deps: CatalogMenuDeps): Promise<CatalogMenu> {
  const { db, ranking, mediaBaseUrl, locale } = deps;

  const [brandRows, noteRows, rankedIds] = await Promise.all([
    repository.brandsWithPublishedPerfumes(db),
    repository.notesWithPublishedPerfumes(db),
    ranking.top(MENU_LIMITS.popular),
  ]);

  const perfumeRows = await repository.publishedPerfumesByIds(db, rankedIds);
  const [images, prices] = await Promise.all([
    repository.cardImages(db, perfumeRows.map((row) => row.id)),
    repository.lowestEnabledPrices(db, perfumeRows.map((row) => row.id)),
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
    popular.push({
      slug: perfume.slug,
      name: { fa: perfume.nameFa ?? perfume.nameEn ?? "", en: perfume.nameEn ?? perfume.nameFa ?? "" },
      image,
      fromPriceToman: price,
      unavailable: perfume.availability === "unavailable",
    });
    if (popular.length === MENU_LIMITS.popular) break;
  }

  const entry = (row: (typeof brandRows)[number]) => {
    const image = imageOf(row, { fa: row.altFa, en: row.altEn }, mediaBaseUrl);
    return { id: row.id, name: { fa: faName(row), en: row.nameEn }, ...(image ? { image } : {}) };
  };

  return catalogMenuSchema.parse({
    brands: ordered(brandRows, locale, MENU_LIMITS.brands).map(entry),
    notes: ordered(noteRows, locale, MENU_LIMITS.notes).map(entry),
    popular,
  });
}
