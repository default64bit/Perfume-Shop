import { createError, defineEventHandler, getQuery, getRouterParams, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { favoriteItemsQuerySchema, favoriteLookupQuerySchema, perfumeIdParamSchema, type FavoriteItemsResponse, type FavoriteLookupResult } from "../../shared/schemas/favorites";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface FavoriteHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  favorites: {
    add: (userId: string, perfumeId: string) => Promise<void>;
    remove: (userId: string, perfumeId: string) => Promise<void>;
    among: (userId: string, perfumeIds: string[]) => Promise<string[]>;
    items: (userId: string, cursor: string | undefined) => Promise<FavoriteItemsResponse>;
  };
}

const validation = () => createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed" } });

/**
 * The shopper's private favorites endpoints. Each one needs a signed-in user (401 otherwise, before
 * any data is touched), validates its input, acts only on that user's rows, and is never cacheable.
 */
export function createFavoriteHandlers({ resolveSession, favorites }: FavoriteHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };
  const perfumeId = (event: H3Event) => {
    const params = perfumeIdParamSchema.safeParse(getRouterParams(event));
    if (!params.success) throw validation();
    return params.data.perfumeId;
  };

  return {
    lookup: defineEventHandler(async (event): Promise<FavoriteLookupResult> => {
      const { userId } = await user(event);
      const query = favoriteLookupQuerySchema.safeParse(getQuery(event));
      if (!query.success) throw validation();
      return { favoriteIds: await favorites.among(userId, query.data.ids) };
    }),
    items: defineEventHandler(async (event): Promise<FavoriteItemsResponse> => {
      const { userId } = await user(event);
      const query = favoriteItemsQuerySchema.safeParse(getQuery(event));
      if (!query.success) throw createError({ statusCode: 400, statusMessage: "Bad Request", data: { code: "validation_failed", fieldErrors: { cursor: ["invalid"] } } });
      return favorites.items(userId, query.data.cursor);
    }),
    add: defineEventHandler(async (event) => {
      const { userId } = await user(event);
      await favorites.add(userId, perfumeId(event));
      setResponseStatus(event, 204);
      return null;
    }),
    remove: defineEventHandler(async (event) => {
      const { userId } = await user(event);
      await favorites.remove(userId, perfumeId(event));
      setResponseStatus(event, 204);
      return null;
    }),
  };
}
