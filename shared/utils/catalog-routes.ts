import type { PopularFilter } from "../schemas/popular";
import type { ShopState } from "../schemas/shop-query";
import { localizedPath, type PathLocale } from "./locale-path";
import { shopQueryString } from "./shop-url";

/**
 * Typed catalog link builders (catalog-browsing owns the names): brand and note filters carry the
 * entity id, the perfume page carries its current slug. Callers never hand-write these strings.
 */
export function catalogLinks(locale: PathLocale) {
  const shop = () => localizedPath("/shop", locale);
  return {
    shop,
    /**
     * The catalog for a full `/shop` URL state, built through the one shared serializer: stable
     * parameter order, defaults omitted (`sort=newest`), locale-neutral parameters.
     */
    shopState: (state: Partial<ShopState>) => {
      const query = shopQueryString(state);
      return query ? `${shop()}?${query}` : shop();
    },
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
