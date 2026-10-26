/** Where the next page of a perfume's reviews continues: the last item's sort key. */
export interface ReviewCursorPosition {
  /** `verified_at` and `created_at` as ISO-8601 UTC timestamps with microseconds, and the review id. */
  verifiedAt: string;
  createdAt: string;
  id: string;
}

const VERSION = 1;
const MAX_TOKEN_LENGTH = 512;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An opaque keyset cursor as URL-safe base64url JSON. */
export const encodeReviewCursor = (position: ReviewCursorPosition): string =>
  Buffer.from(JSON.stringify({ v: VERSION, a: position.verifiedAt, c: position.createdAt, i: position.id })).toString("base64url");

/** The position a cursor encodes, or null when it is malformed. */
export function decodeReviewCursor(token: string): ReviewCursorPosition | null {
  if (!token || token.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { v, a, c, i } = value as Record<string, unknown>;
  if (v !== VERSION || typeof a !== "string" || typeof c !== "string" || typeof i !== "string") return null;
  if (!TIMESTAMP.test(a) || !TIMESTAMP.test(c) || !UUID.test(i)) return null;
  return { verifiedAt: a, createdAt: c, id: i };
}
