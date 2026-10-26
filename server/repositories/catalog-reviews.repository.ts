import { and, asc, desc, eq, exists, isNotNull, notInArray, or, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { orderItems, orders, reviews, users } from "../database/schema";
import type { ReviewCursorPosition } from "../utils/review-cursor";

export interface PublicReviewRow {
  id: string;
  ranking: number;
  body: string;
  buyer: boolean;
  givenName: string | null;
  familyName: string | null;
  /** The sort key the next cursor continues from. */
  position: ReviewCursorPosition;
}

const timestampText = (value: ReturnType<typeof sql>) => sql<string>`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * The Buyer badge, as one SQL expression over the `reviews` row: the author has an order containing
 * the perfume whose payment was verified (`paid_at` set) and that is neither cancelled nor refunded. The storefront
 * list and the admin moderation queue both use it, so the two never disagree.
 */
export const buyerBadge = (db: Executor) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(orders)
      .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
      .where(and(eq(orders.userId, reviews.userId), eq(orderItems.perfumeId, reviews.perfumeId), isNotNull(orders.paidAt), notInArray(orders.state, ["cancelled", "refunded"]))),
  );

/**
 * One keyset page of a perfume's verified reviews: `verified_at` descending, `created_at` descending,
 * then id. Buyer is true when the author has an order containing the perfume whose payment was
 * verified (`paid_at` set) and that is neither cancelled nor refunded; it is computed here, never supplied.
 */
export async function listVerifiedReviews(db: Executor, perfumeId: string, cursor: ReviewCursorPosition | null, limit: number): Promise<PublicReviewRow[]> {
  const buyer = buyerBadge(db);
  const after = cursor
    ? or(
        sql`${reviews.verifiedAt} < ${cursor.verifiedAt}::timestamptz`,
        and(sql`${reviews.verifiedAt} = ${cursor.verifiedAt}::timestamptz`, sql`${reviews.createdAt} < ${cursor.createdAt}::timestamptz`),
        and(sql`${reviews.verifiedAt} = ${cursor.verifiedAt}::timestamptz`, sql`${reviews.createdAt} = ${cursor.createdAt}::timestamptz`, sql`${reviews.id} > ${cursor.id}`),
      )
    : undefined;
  const rows = await db
    .select({
      id: reviews.id,
      ranking: reviews.ranking,
      body: reviews.body,
      buyer: sql<boolean>`${buyer}`,
      givenName: users.givenName,
      familyName: users.familyName,
      verifiedAt: timestampText(sql`${reviews.verifiedAt}`),
      createdAt: timestampText(sql`${reviews.createdAt}`),
    })
    .from(reviews)
    .innerJoin(users, eq(users.id, reviews.userId))
    .where(and(eq(reviews.perfumeId, perfumeId), eq(reviews.status, "verified"), after))
    .orderBy(desc(reviews.verifiedAt), desc(reviews.createdAt), asc(reviews.id))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    ranking: row.ranking,
    body: row.body,
    buyer: row.buyer,
    givenName: row.givenName,
    familyName: row.familyName,
    position: { verifiedAt: row.verifiedAt, createdAt: row.createdAt, id: row.id },
  }));
}
