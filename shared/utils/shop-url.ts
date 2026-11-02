import { SHOP_DEFAULT_SORT, parseShopQuery, type ParseShopQueryOptions, type ShopState } from "../schemas/shop-query";
import { isShopStateSharedCacheable } from "./route-rules";

/** The one stable order parameters are written in, so equivalent states produce identical URLs. */
const PARAMETER_ORDER = ["q", "brand", "note", "occasion", "gender", "temperature", "priceMin", "priceMax", "size", "available", "promotion", "sort"] as const;

const MULTI_KEYS = ["brand", "note", "occasion", "gender", "temperature"] as const;

const canonicalList = <T extends string>(values: readonly T[] | undefined): T[] => [...new Set(values ?? [])].sort();

/**
 * The URL query for a state: only what differs from the defaults (catalog-browsing: `sort` is
 * omitted when `newest`, absent parameters mean no constraint). A group with one value is a plain
 * string and a group with several repeats the key.
 */
export function buildShopQuery(state: Partial<ShopState>): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  if (state.q) query.q = state.q;
  for (const key of MULTI_KEYS) {
    const values = canonicalList<string>(state[key]);
    if (values.length === 1) query[key] = values[0]!;
    else if (values.length > 1) query[key] = values;
  }
  if (state.priceMin !== undefined) query.priceMin = String(state.priceMin);
  if (state.priceMax !== undefined) query.priceMax = String(state.priceMax);
  if (state.size !== undefined) query.size = String(state.size);
  if (state.available) query.available = "1";
  if (state.promotion) query.promotion = state.promotion;
  if (state.sort && state.sort !== SHOP_DEFAULT_SORT) query.sort = state.sort;
  return query;
}

/** The query string (no leading `?`) for a state, in the stable parameter order with encoded values. */
export function shopQueryString(state: Partial<ShopState>): string {
  const query = buildShopQuery(state);
  const parts: string[] = [];
  for (const key of PARAMETER_ORDER) {
    const value = query[key];
    if (value === undefined) continue;
    for (const single of Array.isArray(value) ? value : [value]) parts.push(`${key}=${encodeURIComponent(single)}`);
  }
  return parts.join("&");
}

export interface NormalizedShopQuery {
  /** The canonical state: what the API, the page and the cache all work with. */
  state: ShopState;
  /** The canonical query string (no `?`), identical for equivalent URLs. */
  queryString: string;
  /** The shared-cache key part for this state: the canonical query string (empty for the plain page). */
  cacheKey: string;
  /** Whether the page for this state may be shared-cached (see `isShopStateSharedCacheable`). */
  cacheable: boolean;
}

/**
 * Parses a raw `/shop` query and returns its canonical form: invalid values and junk parameters
 * are dropped, values are deduplicated and sorted, and the canonical string doubles as the cache
 * key, so `?gender=women&brand=B&utm_source=x` and `?brand=B&gender=women` share one entry.
 */
export function normalizeShopQuery(query: Record<string, unknown>, options?: ParseShopQueryOptions): NormalizedShopQuery {
  const state = parseShopQuery(query, options);
  const queryString = shopQueryString(state);
  return { state, queryString, cacheKey: queryString, cacheable: isShopStateSharedCacheable(state) };
}
