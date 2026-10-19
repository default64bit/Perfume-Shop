import type { PopularFilter } from "../schemas/popular";
import { localizedPath, type PathLocale } from "./locale-path";

/**
 * Typed catalog link builders (catalog-browsing owns the names): brand and note filters carry the
 * entity id, the perfume page carries its current slug. Callers never hand-write these strings.
 */
export function catalogLinks(locale: PathLocale) {
  const shop = () => localizedPath("/shop", locale);
  return {
    shop,
    brand: (id: string) => `${shop()}?brand=${encodeURIComponent(id)}`,
    note: (id: string) => `${shop()}?note=${encodeURIComponent(id)}`,
    /** The catalog results for a search text (the raw text, encoded; normalized only server-side). */
    search: (q: string) => `${shop()}?q=${encodeURIComponent(q)}`,
    /** The Popular sort, optionally narrowed by one landing-tab filter. */
    popular: (filter?: PopularFilter) => {
      const extra = filter ? `&${filter.gender ? `gender=${filter.gender}` : `temperature=${filter.temperature}`}` : "";
      return `${shop()}?sort=popular${extra}`;
    },
    perfume: (slug: string) => localizedPath(`/perfume/${encodeURIComponent(slug)}`, locale),
  };
}
