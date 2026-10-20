import type { ShopSort } from "../../shared/schemas/shop-query";

/** What a cursor's key holds: the publication time (newest, oldest) or an integer-Toman price. */
export type CursorKeyKind = "timestamp" | "price";

/**
 * The ordering key a sort uses. Popular, Best seller and Suggested are served newest-first until
 * their own ranking queries exist (shop-page slice 4), so they key like `newest`.
 */
export function sortKeyKind(sort: ShopSort): CursorKeyKind {
  return sort === "cheapest" || sort === "expensive" ? "price" : "timestamp";
}

export interface CatalogCursorPosition {
  /** The last item's sort key: an ISO-8601 UTC timestamp with microseconds, or integer Toman. */
  key: string | number;
  /** The last item's canonical slug: the final tie-break of every sort. */
  slug: string;
}

const VERSION = 1;
const MAX_TOKEN_LENGTH = 1024;
const MAX_SLUG_LENGTH = 200;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

/**
 * An opaque keyset cursor (shop-page spec "Public catalog list endpoint"): the sort, the last
 * item's sort key and its slug, as URL-safe base64url JSON. It is bound to the sort it was issued
 * for and is never placed in the page URL.
 */
export function encodeCatalogCursor(input: CatalogCursorPosition & { sort: ShopSort }): string {
  return Buffer.from(JSON.stringify({ v: VERSION, s: input.sort, k: input.key, l: input.slug })).toString("base64url");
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
  const { v, s, k, l } = value as Record<string, unknown>;
  if (v !== VERSION || s !== sort || typeof l !== "string" || l.length === 0 || l.length > MAX_SLUG_LENGTH) return null;
  if (sortKeyKind(sort) === "price") {
    return typeof k === "number" && Number.isSafeInteger(k) && k >= 0 ? { key: k, slug: l } : null;
  }
  return typeof k === "string" && TIMESTAMP.test(k) ? { key: k, slug: l } : null;
}
