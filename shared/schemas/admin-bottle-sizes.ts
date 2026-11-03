import { z } from "zod";
import { requiredOrInvalid, typeError } from "./issue-messages";
import { adminListQuerySchema } from "./admin-list";
import { normalizeDigits } from "../utils/phone";

export const BOTTLE_SIZE_MIN_ML = 1;
export const BOTTLE_SIZE_MAX_ML = 1000;

/** The Bottle sizes list takes only `page` (the list is short, so there is no search). */
export const bottleSizeListQuerySchema = adminListQuerySchema.pick({ page: true });
export type BottleSizeListQuery = z.output<typeof bottleSizeListQuerySchema>;

/**
 * Create body (admin-bottle-sizes spec): one whole number of millilitres from 1 to 1000. Text is read
 * in Persian, Arabic-Indic or Western digits; the failure names are `required`, `invalid` and `out_of_range`.
 */
export const bottleSizeInputSchema = z.object({
  sizeMl: z.unknown().transform((value, ctx): number => {
    const fail = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    if (value === undefined || value === null) return fail("required");
    let ml: number;
    if (typeof value === "string") {
      const text = normalizeDigits(value.trim());
      if (text === "") return fail("required");
      if (!/^\d+$/.test(text)) return fail("invalid");
      ml = Number(text);
    } else if (typeof value === "number" && Number.isInteger(value)) {
      ml = value;
    } else {
      return fail("invalid");
    }
    if (ml < BOTTLE_SIZE_MIN_ML || ml > BOTTLE_SIZE_MAX_ML) return fail("out_of_range");
    return ml;
  }),
});
export type BottleSizeInput = z.output<typeof bottleSizeInputSchema>;

/** How many perfumes have a price for a size, by lifecycle (admin-bottle-sizes spec, "Coverage"). */
export interface BottleSizeCoverage {
  /** Published perfumes, including published-but-unavailable ones. */
  publishedTotal: number;
  publishedPriced: number;
  /** Drafts and archived perfumes without a price: they never block enabling the size. */
  draftMissing: number;
  archivedMissing: number;
}

export interface AdminBottleSizeRow {
  id: string;
  sizeMl: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  coverage: BottleSizeCoverage;
  /** Perfumes (any status) that have a price for the size. */
  pricedCount: number;
  /** What keeps the size from being deleted: perfume price rows and order lines. */
  usage: { prices: number; orderLines: number };
}

export interface AdminBottleSizeList {
  items: AdminBottleSizeRow[];
  total: number;
  /** Enabled sizes in all (not just this page): the Disable dialog warns when it is the last one. */
  enabledCount: number;
  page: number;
  pageSize: number;
}

// ---- Price panel (bulk price entry for a disabled size) ----

export const BOTTLE_SIZE_PRICE_SCOPES = ["missing", "all"] as const;
export type BottleSizePriceScope = (typeof BOTTLE_SIZE_PRICE_SCOPES)[number];
/** At most this many prices per save: the panel saves one page of entries at a time. */
export const MAX_BOTTLE_SIZE_PRICES_PER_SAVE = 100;

/** `scope=missing` (the default) lists the perfumes with no price for the size; `all` lists every perfume. */
export const bottleSizePricesQuerySchema = adminListQuerySchema.pick({ page: true }).extend({ scope: z.enum(BOTTLE_SIZE_PRICE_SCOPES).default("missing") });
export type BottleSizePricesQuery = z.output<typeof bottleSizePricesQuerySchema>;

/** Save body: whole positive Toman by perfume id, the same price rule as the product document. */
export const bottleSizePricesBodySchema = z.object({
  prices: z
    .record(z.string().uuid("invalid"), z.number(typeError({ invalid: "invalid" })).int("invalid").positive("invalid"), requiredOrInvalid)
    .refine((prices) => Object.keys(prices).length <= MAX_BOTTLE_SIZE_PRICES_PER_SAVE, "too_many"),
});
export type BottleSizePricesBody = z.output<typeof bottleSizePricesBodySchema>;

export interface AdminBottleSizePriceRow {
  perfumeId: string;
  /** Either name may be missing on a draft. */
  name: { fa: string | null; en: string | null };
  status: "draft" | "published" | "archived";
  availability: "available" | "unavailable";
  priceToman: number | null;
}

export interface AdminBottleSizePricePanel {
  size: { id: string; sizeMl: number; enabled: boolean };
  coverage: BottleSizeCoverage;
  items: AdminBottleSizePriceRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BottleSizePricesSaved {
  /** Prices that actually changed (an entry equal to the stored price is not counted). */
  updated: number;
}
