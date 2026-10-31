import { z } from "zod";

/** The `/shop` URL contract (catalog-browsing): parameter names and value formats are locale-neutral. */
export const SHOP_SORTS = ["newest", "oldest", "cheapest", "expensive", "popular", "bestseller", "suggested"] as const;
export type ShopSort = (typeof SHOP_SORTS)[number];
export const SHOP_DEFAULT_SORT: ShopSort = "newest";

export const SHOP_GENDERS = ["women", "men", "unisex"] as const;
export type ShopGender = (typeof SHOP_GENDERS)[number];

export const SHOP_TEMPERATURES = ["cold", "warm"] as const;
export type ShopTemperature = (typeof SHOP_TEMPERATURES)[number];

/** Repeated values across all multi-value groups beyond this are dropped. */
export const SHOP_MAX_MULTI_VALUES = 50;
export const SHOP_Q_MAX_LENGTH = 100;
/** A bottle size in whole ml; the admin catalog bounds sizes to 1 to 1000. */
export const SHOP_SIZE_MAX_ML = 1000;

/** The canonical, fully parsed state of a `/shop` URL: what every later layer works with. */
export interface ShopState {
  /** The shopper's raw search text, trimmed and cut; normalized only on the server. */
  q?: string;
  /** Brand, note and occasion ids: lowercase UUIDs, deduplicated and sorted. */
  brand: string[];
  note: string[];
  occasion: string[];
  gender: ShopGender[];
  temperature: ShopTemperature[];
  priceMin?: number;
  priceMax?: number;
  /** The price basis: an enabled bottle size in whole ml. */
  size?: number;
  /** `available=1`: only published perfumes whose purchase availability is `available`. */
  available: boolean;
  /**
   * One Promotion id (lowercase UUID), after `available` and before `sort`: only perfumes that are among
   * that Promotion's targets. It is not "this Promotion wins the price". Whether it is still live is a
   * server question; an id that is not live is dropped from the URL.
   */
  promotion?: string;
  sort: ShopSort;
}

export interface ParseShopQueryOptions {
  /** When known (server side), a `size` outside this list is dropped. */
  enabledSizes?: readonly number[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idSchema = z
  .string()
  .regex(UUID)
  .transform((value) => value.toLowerCase());
const nonNegativeIntSchema = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .refine(Number.isSafeInteger);
const sizeSchema = nonNegativeIntSchema.refine((ml) => ml >= 1 && ml <= SHOP_SIZE_MAX_ML);
const queryTextSchema = z
  .string()
  .transform((value) => Array.from(value.trim()).slice(0, SHOP_Q_MAX_LENGTH).join(""))
  .refine((value) => value.length > 0);

/** Router and h3 query values are `string | string[]` (vue-router also allows null entries). */
const stringValues = (raw: unknown): string[] => (Array.isArray(raw) ? raw : [raw]).filter((value): value is string => typeof value === "string");

/** A single-value parameter: the first value that is valid (an invalid one is dropped, never an error). */
function firstValid<T>(schema: z.ZodType<T, z.ZodTypeDef, string>, raw: unknown): T | undefined {
  for (const value of stringValues(raw)) {
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
  }
  return undefined;
}

/** A multi-value parameter: every valid value, deduplicated, in request order. */
function allValid<T>(schema: z.ZodType<T, z.ZodTypeDef, string>, raw: unknown): T[] {
  const seen = new Set<T>();
  for (const value of stringValues(raw)) {
    const parsed = schema.safeParse(value);
    if (parsed.success) seen.add(parsed.data);
  }
  return [...seen];
}

const sortOrder = <T extends string>(values: T[]): T[] => [...values].sort();

/**
 * Reads a `/shop` query leniently (catalog-browsing "Filters and sorting are reflected in the URL"):
 * unknown parameters and unknown, malformed or contradictory values are dropped individually and
 * never raise an error, so shared and old links keep working. The result is canonical: ids are
 * lowercase, groups are deduplicated and sorted, `sort` falls back to `newest`.
 *
 * Contradictory prices (`priceMin` greater than `priceMax`) drop both bounds. Whether an id still
 * names a brand, note or occasion is a server question and is not decided here.
 */
export function parseShopQuery(query: Record<string, unknown>, options: ParseShopQueryOptions = {}): ShopState {
  let budget = SHOP_MAX_MULTI_VALUES;
  const take = <T>(values: T[]): T[] => {
    const kept = values.slice(0, budget);
    budget -= kept.length;
    return kept;
  };
  const brand = take(allValid(idSchema, query.brand));
  const note = take(allValid(idSchema, query.note));
  const occasion = take(allValid(idSchema, query.occasion));
  const gender = take(allValid(z.enum(SHOP_GENDERS), query.gender));
  const temperature = take(allValid(z.enum(SHOP_TEMPERATURES), query.temperature));

  const state: ShopState = {
    brand: sortOrder(brand),
    note: sortOrder(note),
    occasion: sortOrder(occasion),
    gender: sortOrder(gender),
    temperature: sortOrder(temperature),
    available: firstValid(z.literal("1"), query.available) === "1",
    sort: firstValid(z.enum(SHOP_SORTS), query.sort) ?? SHOP_DEFAULT_SORT,
  };

  const q = firstValid(queryTextSchema, query.q);
  if (q) state.q = q;

  const priceMin = firstValid(nonNegativeIntSchema, query.priceMin);
  const priceMax = firstValid(nonNegativeIntSchema, query.priceMax);
  if (priceMin !== undefined && priceMax !== undefined && priceMin > priceMax) {
    // Contradictory bounds: neither applies.
  } else {
    if (priceMin !== undefined) state.priceMin = priceMin;
    if (priceMax !== undefined) state.priceMax = priceMax;
  }

  const promotion = firstValid(idSchema, query.promotion);
  if (promotion) state.promotion = promotion;

  const size = firstValid(sizeSchema, query.size);
  if (size !== undefined && (!options.enabledSizes || options.enabledSizes.includes(size))) state.size = size;

  return state;
}

/** A Zod schema over a raw query object that never fails: the server boundary for `/shop` reads. */
export const shopQuerySchema = z.record(z.string(), z.unknown()).transform((query) => parseShopQuery(query));
