import { decodeKeysetCursor, encodeKeysetCursor, type KeysetPosition } from "./keyset-cursor";

export type WalletCursorPosition = KeysetPosition;

/** The wallet history's opaque keyset cursor over `(created_at, id)` (see `keyset-cursor`). */
export const encodeWalletCursor = (position: WalletCursorPosition): string => encodeKeysetCursor("wallet", position);

/** The position a wallet cursor encodes, or null when it is malformed or belongs to another list. */
export const decodeWalletCursor = (token: string): WalletCursorPosition | null => decodeKeysetCursor("wallet", token);
