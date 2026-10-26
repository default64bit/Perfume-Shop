import { createError, defineEventHandler, getQuery, setResponseHeader, type H3Event } from "h3";
import { searchSuggestionsQuerySchema, type SearchSuggestions } from "../../shared/schemas/search-suggestions";
import { PRIVATE_CACHE_CONTROL } from "../../shared/utils/route-rules";

/**
 * Landing search suggestions read. Public (no session), validated before any data is touched, never
 * cacheable, and it records nothing: a suggestion is not a search-result appearance for Popular.
 */
export const createSearchSuggestionsHandler = (suggest: (event: H3Event, q: string) => Promise<SearchSuggestions>) =>
  defineEventHandler((event) => {
    setResponseHeader(event, "cache-control", PRIVATE_CACHE_CONTROL);
    const query = searchSuggestionsQuerySchema.safeParse(getQuery(event));
    if (!query.success) {
      throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });
    }
    return suggest(event, query.data.q);
  });
