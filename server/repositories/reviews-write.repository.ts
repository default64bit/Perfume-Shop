import { and, asc, eq, gte, inArray } from "drizzle-orm";
import type { Executor } from "../database/types";
import { reviews } from "../database/schema";

/** The status of the user's pending or verified review of the perfume, if any (rejected and hidden never block). */
export async function activeStatus(db: Executor, userId: string, perfumeId: string): Promise<"pending" | "verified" | undefined> {
  const [row] = await db
    .select({ status: reviews.status })
    .from(reviews)
    .where(and(eq(reviews.userId, userId), eq(reviews.perfumeId, perfumeId), inArray(reviews.status, ["pending", "verified"])))
    .limit(1);
  return row?.status === "pending" || row?.status === "verified" ? row.status : undefined;
}

/** Creation times of this user's reviews since `since`, oldest first (every stored submission counts, whatever happened to it). */
export async function submissionTimesSince(db: Executor, userId: string, since: Date): Promise<Date[]> {
  const rows = await db
    .select({ createdAt: reviews.createdAt })
    .from(reviews)
    .where(and(eq(reviews.userId, userId), gte(reviews.createdAt, since)))
    .orderBy(asc(reviews.createdAt));
  return rows.map((row) => row.createdAt);
}

/** Stores a pending review. Returns false when the one-active-review unique index refused it (a concurrent submission). */
export async function insertPending(db: Executor, values: { userId: string; perfumeId: string; ranking: number; body: string }): Promise<boolean> {
  const rows = await db.insert(reviews).values({ ...values, status: "pending" }).onConflictDoNothing().returning({ id: reviews.id });
  return rows.length > 0;
}

