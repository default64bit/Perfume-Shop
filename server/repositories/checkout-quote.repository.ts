import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { checkoutQuotes, discountCodes, discountReservations } from "../database/schema";

export interface DiscountCodeRow {
  id: string;
  code: string;
  percentage: number;
  startsAt: Date;
  endsAt: Date;
  enabled: boolean;
  minSubtotalToman: number | null;
  maxRedemptions: number | null;
  usedCount: number;
}

/** The code with this text, trimmed and case-insensitive (the stored value is unique under that rule). */
export async function findDiscountByCode(db: Executor, code: string, lock = false): Promise<DiscountCodeRow | null> {
  const query = db
    .select({
      id: discountCodes.id,
      code: discountCodes.code,
      percentage: discountCodes.percentage,
      startsAt: discountCodes.startsAt,
      endsAt: discountCodes.endsAt,
      enabled: discountCodes.enabled,
      minSubtotalToman: discountCodes.minSubtotalToman,
      maxRedemptions: discountCodes.maxRedemptions,
      usedCount: discountCodes.usedCount,
    })
    .from(discountCodes)
    .where(sql`lower(${discountCodes.code}) = lower(${code})`)
    .limit(1);
  const [row] = await (lock ? query.for("update") : query);
  return row ?? null;
}

/** Whether the user holds a reserved or consumed use of the code (a released one frees the slot). */
export async function userHoldsDiscount(db: Executor, discountCodeId: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: discountReservations.id })
    .from(discountReservations)
    .where(and(eq(discountReservations.discountCodeId, discountCodeId), eq(discountReservations.userId, userId), inArray(discountReservations.status, ["reserved", "consumed"])))
    .limit(1);
  return Boolean(row);
}

export interface NewQuote {
  userId: string;
  tokenHash: string;
  fingerprint: string;
  totalToman: number;
  settingsRevision: number;
  locale: "fa" | "en";
  expiresAt: Date;
}

export async function insertQuote(db: Executor, quote: NewQuote): Promise<void> {
  await db.insert(checkoutQuotes).values(quote);
}

/** Drops this user's quotes that expired more than an hour ago without creating an order (every re-quote writes one). */
export async function pruneExpiredQuotes(db: Executor, userId: string, before: Date): Promise<void> {
  await db.delete(checkoutQuotes).where(and(eq(checkoutQuotes.userId, userId), lt(checkoutQuotes.expiresAt, before), isNull(checkoutQuotes.orderId)));
}
