import { POLICY_PAGE_KEYS } from "../constants/database-enums";
import { SHOP_GENDERS, SHOP_MAX_MULTI_VALUES, SHOP_Q_MAX_LENGTH, SHOP_SIZE_MAX_ML, SHOP_SORTS, SHOP_TEMPERATURES } from "../schemas/shop-query";
import { isValidSlug } from "./slug";

const MAX_INTERNAL_PATH_LENGTH = 500;
const BLOG_CATEGORY_SLUG_MAX_LENGTH = 80;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLICY_KEY_SET = new Set<string>(POLICY_PAGE_KEYS);
const SHOP_GENDER_SET = new Set<string>(SHOP_GENDERS);
const SHOP_TEMPERATURE_SET = new Set<string>(SHOP_TEMPERATURES);
const SHOP_SORT_SET = new Set<string>(SHOP_SORTS);
const ALLOWED_SHOP_PARAMS = new Set([
  "brand",
  "note",
  "occasion",
  "gender",
  "temperature",
  "available",
  "sort",
  "priceMin",
  "priceMax",
  "size",
  "promotion",
  "q",
]);

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasUnsafePathChars(value: string): boolean {
  // Reject control chars, whitespace, hashes, backslashes, double slashes, dot-segments, or colons (schemes).
  if (hasControlChar(value) || /[\s#\\:]/.test(value)) return true;
  if (value.includes("//") || value.includes("..")) return true;
  return false;
}

function isAllowedShopQuery(rawQuery: string): boolean {
  if (rawQuery.length === 0) return false;
  if (hasControlChar(rawQuery) || /[#\\]/.test(rawQuery)) return false;

  const params = new URLSearchParams(rawQuery);
  let multiCount = 0;
  let priceMin: number | undefined;
  let priceMax: number | undefined;
  const seenSingle = new Set<string>();

  for (const [key, value] of params.entries()) {
    if (!ALLOWED_SHOP_PARAMS.has(key)) return false;
    if (value.length === 0) return false;

    switch (key) {
      case "brand":
      case "note":
      case "occasion":
        if (!UUID_PATTERN.test(value)) return false;
        multiCount += 1;
        if (multiCount > SHOP_MAX_MULTI_VALUES) return false;
        break;
      case "gender":
        if (!SHOP_GENDER_SET.has(value)) return false;
        multiCount += 1;
        if (multiCount > SHOP_MAX_MULTI_VALUES) return false;
        break;
      case "temperature":
        if (!SHOP_TEMPERATURE_SET.has(value)) return false;
        multiCount += 1;
        if (multiCount > SHOP_MAX_MULTI_VALUES) return false;
        break;
      case "available":
        if (seenSingle.has(key) || value !== "1") return false;
        seenSingle.add(key);
        break;
      case "sort":
        if (seenSingle.has(key) || !SHOP_SORT_SET.has(value)) return false;
        seenSingle.add(key);
        break;
      case "priceMin": {
        if (seenSingle.has(key) || !/^\d+$/.test(value)) return false;
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed)) return false;
        priceMin = parsed;
        seenSingle.add(key);
        break;
      }
      case "priceMax": {
        if (seenSingle.has(key) || !/^\d+$/.test(value)) return false;
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed)) return false;
        priceMax = parsed;
        seenSingle.add(key);
        break;
      }
      case "size": {
        if (seenSingle.has(key) || !/^\d+$/.test(value)) return false;
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > SHOP_SIZE_MAX_ML) return false;
        seenSingle.add(key);
        break;
      }
      case "promotion":
        if (seenSingle.has(key) || !UUID_PATTERN.test(value)) return false;
        seenSingle.add(key);
        break;
      case "q": {
        const trimmed = value.trim();
        if (seenSingle.has(key) || trimmed.length === 0 || Array.from(trimmed).length > SHOP_Q_MAX_LENGTH) return false;
        seenSingle.add(key);
        break;
      }
    }
  }

  if (priceMin !== undefined && priceMax !== undefined && priceMin > priceMax) return false;
  return true;
}

function isAllowedStaticOrDynamicPathname(pathname: string): boolean {
  if (pathname === "/" || pathname === "/shop" || pathname === "/about" || pathname === "/contact" || pathname === "/blog") {
    return true;
  }
  if (pathname.startsWith("/blog/category/")) {
    const slug = pathname.slice("/blog/category/".length);
    return slug.length > 0 && slug.length <= BLOG_CATEGORY_SLUG_MAX_LENGTH && isValidSlug(slug);
  }
  if (pathname.startsWith("/blog/")) {
    const slug = pathname.slice("/blog/".length);
    return slug !== "category" && isValidSlug(slug);
  }
  if (pathname.startsWith("/policies/")) {
    const key = pathname.slice("/policies/".length);
    return POLICY_KEY_SET.has(key);
  }
  return false;
}

/**
 * Strict allowlist for typed `shop` internal links inside Blog Articles (ADR-0035, .specs/admin-blog/spec.md).
 * Paths must be locale-neutral (no `/en` or `/fa` prefix) and are validated both raw and after
 * `decodeURIComponent`, rejecting schemes, protocol-relative URLs, backslashes, path traversal,
 * encoded slashes/nulls, and private/admin routes. Only `/shop` may carry validated filter query params.
 */
export function isAllowedInternalShopPath(path: string): boolean {
  if (typeof path !== "string" || path.length === 0 || path.length > MAX_INTERNAL_PATH_LENGTH) return false;
  if (!path.startsWith("/")) return false;

  const queryIndex = path.indexOf("?");
  const rawPathname = queryIndex === -1 ? path : path.slice(0, queryIndex);
  const rawQuery = queryIndex === -1 ? null : path.slice(queryIndex + 1);

  if (hasUnsafePathChars(rawPathname)) return false;
  // Reject percent-encoded slashes, backslashes, or null bytes in the pathname before decoding.
  if (/%2f|%5c|%00/i.test(rawPathname)) return false;

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return false;
  }

  if (hasUnsafePathChars(decodedPathname)) return false;
  // Reject any percent-encoding tricks where decoded pathname differs from raw pathname.
  if (decodedPathname !== rawPathname) return false;

  // Explicitly forbid locale prefixes (paths are stored locale-neutrally and localized at render time).
  if (decodedPathname === "/en" || decodedPathname.startsWith("/en/") || decodedPathname === "/fa" || decodedPathname.startsWith("/fa/")) {
    return false;
  }

  if (!isAllowedStaticOrDynamicPathname(decodedPathname)) return false;

  if (rawQuery !== null) {
    if (decodedPathname !== "/shop") return false;
    return isAllowedShopQuery(rawQuery);
  }

  return true;
}
