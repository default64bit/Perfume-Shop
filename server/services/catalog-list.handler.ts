import { defineEventHandler, getQuery, setResponseHeader, type H3Event } from "h3";
import type { CatalogListPage } from "../../shared/schemas/catalog-list";
import { parseShopQuery } from "../../shared/schemas/shop-query";
import { shopApiCacheControl } from "../../shared/utils/route-rules";
import { invalidCursor } from "./catalog-list.service";

export interface CatalogListInput {
  /** The raw `/shop` query; the service parses it leniently, so a bad value is never an error. */
  query: Record<string, unknown>;
  cursor: string | null;
}

/**
 * Public catalog list read (`GET /api/v1/catalog/perfumes`): no session, no cookie, no audit. Bad
 * filter, sort and price values are dropped by the service, never answered with a 400; only a
 * malformed cursor is (`invalid_cursor`). The response is public-cacheable, except that a request
 * carrying `q`, `priceMin`, `priceMax` or `size` is `no-store` (unbounded cache cardinality).
 */
export const createCatalogListHandler = (list: (event: H3Event, input: CatalogListInput) => Promise<CatalogListPage>) =>
  defineEventHandler(async (event) => {
    const query = getQuery(event);
    const rawCursor = query.cursor;
    if (rawCursor !== undefined && typeof rawCursor !== "string") throw invalidCursor();
    const page = await list(event, { query, cursor: rawCursor || null });
    // Set only once the page exists, so an error response never carries the public header.
    setResponseHeader(event, "cache-control", shopApiCacheControl(parseShopQuery(query)));
    return page;
  });
