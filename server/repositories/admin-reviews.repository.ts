import { and, asc, desc, eq, like, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Executor } from "../database/types";
import { perfumes, reviews, users } from "../database/schema";
import type { AdminReviewStatus } from "../../shared/schemas/admin-reviews";
import { buyerBadge } from "./catalog-reviews.repository";

export interface AdminReviewFilters {
  status: AdminReviewStatus;
  /** An exact author phone (`+989...`); takes precedence over `pattern`. */
  phoneE164?: string;
  /** `%text%` with LIKE metacharacters escaped, matched against the perfume's search text. */
  pattern?: string;
  ranking?: number;
}

export interface AdminReviewRecord {
  id: string;
  status: AdminReviewStatus;
  ranking: number;
  body: string;
  buyer: boolean;
  createdAt: Date;
  verifiedAt: Date | null;
  moderatedAt: Date | null;
  moderationReason: string | null;
  perfumeId: string;
  perfumeNameFa: string | null;
  perfumeNameEn: string | null;
  perfumeStatus: "draft" | "published" | "archived";
  authorId: string;
  authorGivenName: string | null;
  authorFamilyName: string | null;
  authorPhoneE164: string;
  authorDisabled: boolean;
  moderatorId: string | null;
  moderatorGivenName: string | null;
  moderatorFamilyName: string | null;
  ownReview: boolean;
}

const authors = alias(users, "review_authors");
const moderators = alias(users, "review_moderators");

/** The row columns, joined to the perfume, the author and the latest moderator; `actorId` marks the actor's own reviews. */
function selectRecords(db: Executor, actorId: string) {
  return db
    .select({
      id: reviews.id,
      status: reviews.status,
      ranking: reviews.ranking,
      body: reviews.body,
      buyer: sql<boolean>`${buyerBadge(db)}`,
      createdAt: reviews.createdAt,
      verifiedAt: reviews.verifiedAt,
      moderatedAt: reviews.moderatedAt,
      moderationReason: reviews.moderationReason,
      perfumeId: perfumes.id,
      perfumeNameFa: perfumes.nameFa,
      perfumeNameEn: perfumes.nameEn,
      perfumeStatus: perfumes.status,
      authorId: authors.id,
      authorGivenName: authors.givenName,
      authorFamilyName: authors.familyName,
      authorPhoneE164: authors.phoneE164,
      authorDisabled: sql<boolean>`${authors.status} = 'disabled'`,
      moderatorId: moderators.id,
      moderatorGivenName: moderators.givenName,
      moderatorFamilyName: moderators.familyName,
      ownReview: sql<boolean>`${reviews.userId} = ${actorId}`,
    })
    .from(reviews)
    .innerJoin(perfumes, eq(perfumes.id, reviews.perfumeId))
    .innerJoin(authors, eq(authors.id, reviews.userId))
    .leftJoin(moderators, eq(moderators.id, reviews.moderatedBy));
}

/** The tab's order (admin-reviews spec): the queue is first in first out; the others show the latest decision first. */
const orderFor = (status: AdminReviewStatus): SQL[] => {
  switch (status) {
    case "pending":
      return [asc(reviews.createdAt), asc(reviews.id)];
    case "verified":
      return [desc(reviews.verifiedAt), desc(reviews.id)];
    default:
      return [desc(reviews.moderatedAt), desc(reviews.id)];
  }
};

const filtersToWhere = (f: AdminReviewFilters): SQL =>
  and(
    eq(reviews.status, f.status),
    f.ranking ? eq(reviews.ranking, f.ranking) : undefined,
    f.phoneE164 ? eq(authors.phoneE164, f.phoneE164) : f.pattern ? like(perfumes.searchText, f.pattern) : undefined,
  )!;

/** One page of a tab, plus the total of the filtered tab. */
export async function listReviews(db: Executor, actorId: string, filters: AdminReviewFilters, page: { offset: number; limit: number }) {
  const where = filtersToWhere(filters);
  const [rows, [count]] = await Promise.all([
    selectRecords(db, actorId)
      .where(where)
      .orderBy(...orderFor(filters.status))
      .limit(page.limit)
      .offset(page.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(reviews)
      .innerJoin(perfumes, eq(perfumes.id, reviews.perfumeId))
      .innerJoin(authors, eq(authors.id, reviews.userId))
      .where(where),
  ]);
  return { rows: rows as AdminReviewRecord[], total: count?.total ?? 0 };
}

export async function findReview(db: Executor, actorId: string, id: string): Promise<AdminReviewRecord | undefined> {
  const [row] = await selectRecords(db, actorId).where(eq(reviews.id, id)).limit(1);
  return row as AdminReviewRecord | undefined;
}

/** Every pending review, uncut by the tab's search and filter. Served by `reviews_moderation_queue_idx`. */
export async function countPendingReviews(db: Executor): Promise<number> {
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(reviews).where(eq(reviews.status, "pending"));
  return row?.total ?? 0;
}

/** When the longest-waiting pending review was written. Null when none waits. */
export async function oldestPendingReviewSince(db: Executor): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`min(${reviews.createdAt})`.mapWith((value) => (value === null ? null : new Date(value as string))) })
    .from(reviews)
    .where(eq(reviews.status, "pending"));
  return row?.at ?? null;
}

export interface LockedReview {
  id: string;
  status: AdminReviewStatus;
  userId: string;
  perfumeId: string;
  ranking: number;
}

/** Locks one review row until the transaction ends, so two moderators cannot both decide it. */
export async function lockReview(tx: Executor, id: string): Promise<LockedReview | undefined> {
  const [row] = await tx
    .select({ id: reviews.id, status: reviews.status, userId: reviews.userId, perfumeId: reviews.perfumeId, ranking: reviews.ranking })
    .from(reviews)
    .where(eq(reviews.id, id))
    .for("update")
    .limit(1);
  return row;
}

/** Writes the latest moderation onto the review; `verifiedAt` is set by a verify and kept by every other action. */
export async function applyModeration(
  tx: Executor,
  id: string,
  patch: { status: AdminReviewStatus; moderatedBy: string; at: Date; reason?: string; verifiedAt?: Date },
): Promise<void> {
  await tx
    .update(reviews)
    .set({
      status: patch.status,
      moderatedBy: patch.moderatedBy,
      moderatedAt: patch.at,
      updatedAt: patch.at,
      ...(patch.reason !== undefined ? { moderationReason: patch.reason } : {}),
      ...(patch.verifiedAt ? { verifiedAt: patch.verifiedAt } : {}),
    })
    .where(eq(reviews.id, id));
}
