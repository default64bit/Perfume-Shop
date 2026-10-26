import { decodeKeysetCursor, encodeKeysetCursor, type KeysetPosition } from "./keyset-cursor";

/** The position of the last favorite of a batch: when it was favorited and which perfume it is. */
export type FavoritesCursorPosition = KeysetPosition;

/** The Favorites page's opaque keyset cursor over `(created_at, perfume_id)` (see `keyset-cursor`). */
export const encodeFavoritesCursor = (position: FavoritesCursorPosition): string => encodeKeysetCursor("favorites", position);

/** The position a favorites cursor encodes, or null when it is malformed or belongs to another list. */
export const decodeFavoritesCursor = (token: string): FavoritesCursorPosition | null => decodeKeysetCursor("favorites", token);
