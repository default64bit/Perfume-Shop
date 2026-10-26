import { decodeKeysetCursor, encodeKeysetCursor, type KeysetPosition } from "./keyset-cursor";

/** The profile orders list's opaque keyset cursor over `(created_at, id)` (see `keyset-cursor`). */
export const encodeOrdersCursor = (position: KeysetPosition): string => encodeKeysetCursor("orders", position);

/** The position an orders cursor encodes, or null when it is malformed or belongs to another list. */
export const decodeOrdersCursor = (token: string): KeysetPosition | null => decodeKeysetCursor("orders", token);
