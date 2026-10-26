import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { bottleSizes, checkoutQuotes, discountCodes, discountReservations, mediaObjects, orderItems, orders, paymentIntents, perfumeImages, perfumes } from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";

/** Serialises one shopper's order creations for the rest of the transaction (the open and hourly limits, replays). */
export async function lockUserOrders(tx: Executor, userId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`orders:${userId}`}, 0))`);
}

export interface LockedQuote {
  id: string;
  userId: string;
  fingerprint: string;
  expiresAt: Date;
  orderId: string | null;
}

/** The quote with this token hash, locked; its `orderId` says whether the token already made an order. */
export async function lockQuote(tx: Executor, tokenHash: string): Promise<LockedQuote | undefined> {
  const [row] = await tx
    .select({ id: checkoutQuotes.id, userId: checkoutQuotes.userId, fingerprint: checkoutQuotes.fingerprint, expiresAt: checkoutQuotes.expiresAt, orderId: checkoutQuotes.orderId })
    .from(checkoutQuotes)
    .where(eq(checkoutQuotes.tokenHash, tokenHash))
    .for("update")
    .limit(1);
  return row;
}

/** Makes the token single-use: set once, in the order's own transaction. */
export async function markQuoteUsed(tx: Executor, quoteId: string, orderId: string): Promise<void> {
  await tx.update(checkoutQuotes).set({ orderId }).where(and(eq(checkoutQuotes.id, quoteId), isNull(checkoutQuotes.orderId)));
}

export async function countPending(tx: Executor, userId: string): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(orders).where(and(eq(orders.userId, userId), eq(orders.state, "pending_payment")));
  return row?.n ?? 0;
}

/** Creation times of the user's orders since `since`, newest first (every state counts toward the hourly limit). */
export async function creationTimesSince(tx: Executor, userId: string, since: Date): Promise<Date[]> {
  const rows = await tx.select({ createdAt: orders.createdAt }).from(orders).where(and(eq(orders.userId, userId), gte(orders.createdAt, since))).orderBy(desc(orders.createdAt));
  return rows.map((row) => row.createdAt);
}

export interface LineSource {
  perfumeId: string;
  slug: string;
  nameFa: string;
  nameEn: string;
  imageMediaObjectId: string;
  imageObjectKey: string;
}

/** What an order line snapshots about a perfume: identity, both names and the primary image. */
export async function lineSources(tx: Executor, perfumeIds: string[]): Promise<LineSource[]> {
  const rows = await tx
    .select({
      perfumeId: perfumes.id,
      slug: perfumes.slug,
      nameFa: perfumes.nameFa,
      nameEn: perfumes.nameEn,
      imageMediaObjectId: mediaObjects.id,
      imageObjectKey: mediaObjects.objectKey,
    })
    .from(perfumes)
    .innerJoin(perfumeImages, and(eq(perfumeImages.perfumeId, perfumes.id), eq(perfumeImages.isPrimary, true)))
    .innerJoin(mediaObjects, eq(mediaObjects.id, perfumeImages.mediaObjectId))
    .where(inArray(perfumes.id, perfumeIds));
  // A perfume missing a slug or a name is a draft: it has no snapshot (and is not purchasable anyway).
  return rows.flatMap((row) => (row.slug && row.nameFa && row.nameEn ? [{ ...row, slug: row.slug, nameFa: row.nameFa, nameEn: row.nameEn }] : []));
}

export async function bottleSizeIds(tx: Executor, sizesMl: number[]): Promise<{ sizeMl: number; id: string }[]> {
  return tx.select({ sizeMl: bottleSizes.sizeMl, id: bottleSizes.id }).from(bottleSizes).where(inArray(bottleSizes.sizeMl, sizesMl));
}

export type NewOrder = typeof orders.$inferInsert;
export type NewOrderItem = typeof orderItems.$inferInsert;

export async function insertOrder(tx: Executor, values: NewOrder): Promise<{ id: string; orderNumber: number }> {
  const [row] = await tx.insert(orders).values(values).returning({ id: orders.id, orderNumber: orders.orderNumber });
  return row!;
}

export async function insertItems(tx: Executor, values: NewOrderItem[]): Promise<void> {
  await tx.insert(orderItems).values(values);
}

/** Takes one unit of the code's global capacity (the CHECK keeps `used_count` within the cap) and records the consumed redemption. */
export async function consumeDiscount(tx: Executor, discountCodeId: string, userId: string, orderId: string): Promise<void> {
  await tx.update(discountCodes).set({ usedCount: sql`${discountCodes.usedCount} + 1` }).where(eq(discountCodes.id, discountCodeId));
  await tx.insert(discountReservations).values({ discountCodeId, userId, orderId, status: "consumed", resolvedAt: sql`now()` });
}

export interface OrderSummary {
  id: string;
  orderNumber: number;
  state: OrderState;
}

export async function orderSummary(tx: Executor, orderId: string): Promise<OrderSummary> {
  const [row] = await tx.select({ id: orders.id, orderNumber: orders.orderNumber, state: orders.state }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return row!;
}

/** Takes one unit of the code's global capacity and the shopper's one use while the order waits for the bank; paying consumes it, cancelling or expiring releases it. */
export async function reserveDiscount(tx: Executor, discountCodeId: string, userId: string, orderId: string): Promise<void> {
  await tx.update(discountCodes).set({ usedCount: sql`${discountCodes.usedCount} + 1` }).where(eq(discountCodes.id, discountCodeId));
  await tx.insert(discountReservations).values({ discountCodeId, userId, orderId, status: "reserved" });
}

/** The payment intent for the bank remainder of a pending order. */
export async function insertOrderIntent(tx: Executor, values: { userId: string; orderId: string; amountToman: number; locale: "fa" | "en"; createdAt: Date; deadlineAt: Date }) {
  const [row] = await tx.insert(paymentIntents).values({ kind: "order", ...values }).returning({ id: paymentIntents.id });
  return row!;
}

export interface RedirectableIntent {
  id: string;
  orderId: string;
  amountToman: number;
  redirectCount: number;
  createdAt: Date;
  locale: "fa" | "en";
}

/** The order's intent, locked: redirects, callbacks and settlement of one order serialize on it. */
export async function lockOrderIntent(tx: Executor, orderId: string): Promise<(RedirectableIntent & { userId: string; status: "open" | "settled" | "expired" | "cancelled"; deadlineAt: Date }) | undefined> {
  const [row] = await tx
    .select({ id: paymentIntents.id, orderId: paymentIntents.orderId, userId: paymentIntents.userId, amountToman: paymentIntents.amountToman, redirectCount: paymentIntents.redirectCount, createdAt: paymentIntents.createdAt, locale: paymentIntents.locale, status: paymentIntents.status, deadlineAt: paymentIntents.deadlineAt })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.orderId, orderId), eq(paymentIntents.kind, "order")))
    .for("update")
    .limit(1);
  return row ? { ...row, orderId: row.orderId! } : undefined;
}
