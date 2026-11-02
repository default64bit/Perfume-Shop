import { createFavoriteHandlers } from "../services/favorites.handlers";
import { addFavorite, favoritedAmong, listFavoriteItems, removeFavorite } from "../services/favorites.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";

/** The production wiring of the favorites handlers: real session resolution and database. */
export const favoriteHandlers = createFavoriteHandlers({
  resolveSession: resolveAuthSession,
  favorites: {
    add: (userId, perfumeId) => addFavorite({ db: useDb(), userId, perfumeId }),
    remove: (userId, perfumeId) => removeFavorite({ db: useDb(), userId, perfumeId }),
    among: (userId, perfumeIds) => favoritedAmong({ db: useDb(), userId, perfumeIds }),
    items: (userId, cursor) => listFavoriteItems({ db: useDb(), userId, cursor, mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }),
  },
});
