export interface WalletCursorPosition {
  /** The last entry's `created_at` as an ISO-8601 UTC timestamp with microseconds. */
  createdAt: string;
  id: string;
}

const VERSION = 1;
const MAX_TOKEN_LENGTH = 1024;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An opaque keyset cursor over `(created_at, id)` for the wallet history: URL-safe base64url JSON
 * holding only the last entry's key, so it can never address another user's rows. The timestamp keeps
 * its microseconds; a millisecond key would skip entries that differ only below it.
 */
export function encodeWalletCursor(position: WalletCursorPosition): string {
  return Buffer.from(JSON.stringify({ v: VERSION, t: position.createdAt, i: position.id })).toString("base64url");
}

/** The position a cursor encodes, or null when it is malformed. */
export function decodeWalletCursor(token: string): WalletCursorPosition | null {
  if (!token || token.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { v, t, i } = value as Record<string, unknown>;
  if (v !== VERSION || typeof t !== "string" || !TIMESTAMP.test(t) || typeof i !== "string" || !UUID.test(i)) return null;
  return { createdAt: t, id: i };
}
