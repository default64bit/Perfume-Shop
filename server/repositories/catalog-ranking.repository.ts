import { and, eq, gte, isNotNull, notInArray, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { catalogEvents, favorites, orderItems, orders, users } from "../database/schema";

/** Popular scores are kept in fifths so the 1.0 / 0.2 weights stay exact integers (5 and 1). */
export const DETAIL_VIEW_FIFTHS = 5;
export const SEARCH_APPEARANCE_FIFTHS = 1;
/** The Popular window: events newer than this are scored, evaluated against the request time. */
export const POPULAR_WINDOW_DAYS = 30;

export type RankingSort = "popular" | "bestseller" | "suggested";

/**
 * Each canonical ranking (catalog-browsing "Popular ranking", "Best seller ranking", "Suggested
 * ranking") as one aggregate per perfume: an integer `score` and the time of the latest qualifying
 * event, `lastAt`. A perfume with no qualifying event has no row (the caller treats it as score 0).
 * This is the only place a score is computed: the catalog sort reads it and a future
 * `PopularRanking.top` implementation must too, never a second copy of the definition.
 *
 * - popular: detail views x5 + search appearances x1 (fifths) in the 30 days before `now`; the
 *   latest such event;
 * - bestseller: bottle quantities in orders with verified payment (`paid_at` set) that are neither
 *   cancelled nor refunded (a cancelled purchase is not a sale); the latest such `paid_at`;
 * - suggested: favorites of accounts that are not disabled; the latest such favorite.
 */
export function rankingSubquery(db: Executor, sort: RankingSort, now: Date) {
  if (sort === "popular") {
    const since = new Date(now.getTime() - POPULAR_WINDOW_DAYS * 24 * 3_600_000);
    return db
      .select({
        perfumeId: catalogEvents.perfumeId,
        score: sql<number>`sum(case ${catalogEvents.kind} when 'detail_view' then ${DETAIL_VIEW_FIFTHS}::int else ${SEARCH_APPEARANCE_FIFTHS}::int end)::int`.as("score"),
        lastAt: sql<Date>`max(${catalogEvents.occurredAt})`.as("last_at"),
      })
      .from(catalogEvents)
      .where(gte(catalogEvents.occurredAt, since))
      .groupBy(catalogEvents.perfumeId)
      .as("ranking");
  }
  if (sort === "bestseller") {
    return db
      .select({
        perfumeId: orderItems.perfumeId,
        score: sql<number>`sum(${orderItems.quantity})::int`.as("score"),
        lastAt: sql<Date>`max(${orders.paidAt})`.as("last_at"),
      })
      .from(orderItems)
      .innerJoin(orders, and(eq(orders.id, orderItems.orderId), isNotNull(orders.paidAt), notInArray(orders.state, ["cancelled", "refunded"])))
      .groupBy(orderItems.perfumeId)
      .as("ranking");
  }
  return db
    .select({
      perfumeId: favorites.perfumeId,
      score: sql<number>`count(*)::int`.as("score"),
      lastAt: sql<Date>`max(${favorites.createdAt})`.as("last_at"),
    })
    .from(favorites)
    .innerJoin(users, and(eq(users.id, favorites.userId), eq(users.status, "active")))
    .groupBy(favorites.perfumeId)
    .as("ranking");
}
