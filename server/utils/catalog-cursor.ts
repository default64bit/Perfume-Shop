import type { ShopSort } from "../../shared/schemas/shop-query";

/** What one component of a cursor's key holds. */
export type CursorKeyKind = "timestamp" | "price" | "count";

/**
 * The ordering key a sort continues from, component by component (the slug is always the final,
 * unique tie-break and is carried separately):
 * - newest, oldest: the publication time;
 * - cheapest, most expensive: an integer-Toman price;
 * - popular, best seller, suggested: the ranking score, the time of the latest qualifying event
 *   (the Unix epoch when there is none), then the publication time.
 */
export function sortKeyShape(sort: ShopSort): CursorKeyKind[] {
  switch (sort) {
    case "cheapest":
    case "expensive":
      return ["price"];
    case "popular":
    case "bestseller":
    case "suggested":
      return ["count", "timestamp", "timestamp"];
    default:
      return ["timestamp"];
  }
}

/** A later catalog page keeps the first batch's prices only this long, then prices at the current time. */
export const CATALOG_EVALUATION_MAX_AGE_MS = 10 * 60 * 1000;

export interface CatalogCursorPosition {
  /** The last item's sort key components: ISO-8601 UTC timestamps (microseconds), integer Toman or counts. */
  keys: (string | number)[];
  /** The last item's canonical slug: the final tie-break of every sort. */
  slug: string;
  /**
   * The evaluation instant of the first batch. Absent on a cursor from before Promotions, which is
   * priced at the current time.
   */
  at?: string;
}

/** The instant a page prices and sorts at. A missing instant, a future one, or one older than ten minutes is `requestNow`. */
export function catalogEvaluationInstant(stored: string | undefined, requestNow: Date): Date {
  if (!stored) return requestNow;
  const instant = new Date(stored);
  if (Number.isNaN(instant.getTime())) return requestNow;
  const age = requestNow.getTime() - instant.getTime();
  if (age < 0 || age > CATALOG_EVALUATION_MAX_AGE_MS) return requestNow;
  return instant;
}

const VERSION = 1;
const MAX_TOKEN_LENGTH = 1024;
const MAX_SLUG_LENGTH = 200;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

const validKey = (kind: CursorKeyKind, value: unknown): value is string | number =>
  kind === "timestamp" ? typeof value === "string" && TIMESTAMP.test(value) : typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * An opaque keyset cursor (shop-page spec "Public catalog list endpoint"): the sort, the last
 * item's sort key and its slug, as URL-safe base64url JSON. It is bound to the sort it was issued
 * for and is never placed in the page URL.
 */
export function encodeCatalogCursor(input: CatalogCursorPosition & { sort: ShopSort }): string {
  const body: Record<string, unknown> = { v: VERSION, s: input.sort, k: input.keys, l: input.slug };
  if (input.at) body.at = input.at;
  return Buffer.from(JSON.stringify(body)).toString("base64url");
}

/** The position a cursor encodes for `sort`, or null when it is malformed or was issued for another sort. */
export function decodeCatalogCursor(token: string, sort: ShopSort): CatalogCursorPosition | null {
  if (!token || token.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { v, s, k, l, at } = value as Record<string, unknown>;
  if (v !== VERSION || s !== sort || typeof l !== "string" || l.length === 0 || l.length > MAX_SLUG_LENGTH) return null;
  if (at !== undefined && (typeof at !== "string" || !TIMESTAMP.test(at))) return null;
  const shape = sortKeyShape(sort);
  if (!Array.isArray(k) || k.length !== shape.length) return null;
  if (!k.every((component, index) => validKey(shape[index]!, component))) return null;
  return { keys: k as (string | number)[], slug: l, ...(typeof at === "string" ? { at } : {}) };
}
