import type { Db } from "../database/types";
import { filterOptionsSchema, type FilterOptions } from "../../shared/schemas/filter-options";
import * as menuRepository from "../repositories/catalog-menu.repository";
import * as repository from "../repositories/catalog-filter-options.repository";
import { faName, ordered, taxonomyEntry } from "./catalog-notes";

export interface FilterOptionsDeps {
  db: Db;
  /** `public.mediaBaseUrl`: the public bucket's base URL; image URLs are this plus the object key. */
  mediaBaseUrl: string;
  /** Locale used for ordering by name; the response carries both locales. */
  locale: "fa" | "en";
}

/**
 * The shop filter options from published catalog data only. Entries are ordered by published-perfume
 * count descending, then localized name, then id, and are not capped (unlike the mega menu).
 */
export async function getFilterOptions(deps: FilterOptionsDeps): Promise<FilterOptions> {
  const { db, mediaBaseUrl, locale } = deps;
  const [brandRows, noteRows, occasionRows, priceBounds] = await Promise.all([
    menuRepository.brandsWithPublishedPerfumes(db),
    menuRepository.notesWithPublishedPerfumes(db),
    repository.occasionsWithPublishedPerfumes(db),
    repository.publishedPriceBounds(db),
  ]);
  return filterOptionsSchema.parse({
    brands: ordered(brandRows, locale, Infinity).map((row) => taxonomyEntry(row, mediaBaseUrl)),
    notes: ordered(noteRows, locale, Infinity).map((row) => taxonomyEntry(row, mediaBaseUrl)),
    occasions: ordered(occasionRows, locale, Infinity).map((row) => ({ id: row.id, name: { fa: faName(row), en: row.nameEn } })),
    priceBounds,
  });
}
