import { createError, defineEventHandler, getQuery, type H3Event } from "h3";
import { popularQuerySchema, type PopularFilter, type PopularItems } from "../../shared/schemas/popular";

/**
 * Public Popular tab read (`GET /api/v1/catalog/popular`): exactly one filter, validated before any
 * data is touched. No session, no cookie, no audit; the cache header comes from the allowlisted
 * route rule.
 */
export const createPopularHandler = (itemsFor: (event: H3Event, filter: PopularFilter) => Promise<PopularItems>) =>
  defineEventHandler((event) => {
    const query = popularQuerySchema.safeParse(getQuery(event));
    if (!query.success) {
      throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });
    }
    return itemsFor(event, query.data);
  });
