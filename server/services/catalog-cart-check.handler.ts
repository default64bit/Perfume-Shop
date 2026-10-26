import { createError, defineEventHandler, getQuery, setResponseHeader } from "h3";
import { cartCheckQuerySchema, type CartCheckResult } from "../../shared/schemas/cart-check";
import { PRIVATE_CACHE_CONTROL } from "../../shared/utils/route-rules";

/**
 * Cart availability read: public catalog data only (no session, no cookie, no audit), validated
 * before any data is touched, and never cacheable. The per-IP rate limit is a route rule.
 */
export const createCartCheckHandler = (check: (lines: { perfumeId: string; sizeMl: number }[]) => Promise<CartCheckResult>) =>
  defineEventHandler((event) => {
    setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
    const query = cartCheckQuerySchema.safeParse(getQuery(event));
    if (!query.success) throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });
    return check(query.data.lines);
  });
