import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { contactMessages } from "../database/schema";

export interface NewContactMessage {
  userId: string | null;
  givenName: string;
  familyName: string;
  phoneE164: string;
  body: string;
  locale: "fa" | "en";
  ipHash: string;
  tokenId: string;
  createdAt: Date;
}

export async function tokenIsUsed(db: Executor, tokenId: string): Promise<boolean> {
  const [row] = await db.select({ id: contactMessages.id }).from(contactMessages).where(eq(contactMessages.tokenId, tokenId)).limit(1);
  return row !== undefined;
}

/**
 * Serialises submissions that share an address, a phone or an account until the transaction ends, so the counts
 * below cannot be raced past their limit. The keys are taken in a fixed order, which keeps two submissions from
 * waiting on each other.
 */
export async function lockSubmissionKeys(tx: Executor, keys: readonly string[]): Promise<void> {
  for (const key of [...new Set(keys)].sort()) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`contact:${key}`}, 0))`);
}

export interface WindowCounts {
  lastHour: number;
  lastDay: number;
}

/** Stored messages by one key in the last hour and the last day (a purged row has no key left, so it no longer counts). */
export async function countSince(
  db: Executor,
  by: { ipHash: string } | { phoneE164: string } | { userId: string },
  now: Date,
): Promise<WindowCounts> {
  const column = "ipHash" in by ? contactMessages.ipHash : "phoneE164" in by ? contactMessages.phoneE164 : contactMessages.userId;
  const value = "ipHash" in by ? by.ipHash : "phoneE164" in by ? by.phoneE164 : by.userId;
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({
      lastHour: sql<number>`count(*) FILTER (WHERE ${contactMessages.createdAt} > ${hourAgo})::int`,
      lastDay: sql<number>`count(*)::int`,
    })
    .from(contactMessages)
    .where(and(eq(column, value), gt(contactMessages.createdAt, dayAgo)));
  return row ?? { lastHour: 0, lastDay: 0 };
}

/** Stores a message; undefined when the token id was already used (a retry, or a concurrent duplicate). */
export async function insertMessage(tx: Executor, message: NewContactMessage): Promise<string | undefined> {
  const [row] = await tx.insert(contactMessages).values(message).onConflictDoNothing({ target: contactMessages.tokenId }).returning({ id: contactMessages.id });
  return row?.id;
}

export interface PurgeCounts {
  handled: number;
  unhandled: number;
}

/**
 * Removes the personal details of messages past their retention clock: handled before `handledBefore`, or still
 * new and received before `receivedBefore`. A row keeps its id, language, status and timestamps. The purged-time
 * guard makes a rerun, and a run that waited on another one's row locks, skip rows that are already done.
 */
export async function purgePersonalDetails(tx: Executor, cutoffs: { handledBefore: Date; receivedBefore: Date; now: Date }): Promise<PurgeCounts> {
  const t = contactMessages;
  const rows = await tx
    .update(t)
    .set({ givenName: null, familyName: null, phoneE164: null, body: null, ipHash: null, userId: null, personalPurgedAt: cutoffs.now })
    .where(
      and(
        isNull(t.personalPurgedAt),
        or(and(eq(t.status, "handled"), lt(t.handledAt, cutoffs.handledBefore)), and(eq(t.status, "new"), lt(t.createdAt, cutoffs.receivedBefore))),
      ),
    )
    .returning({ status: t.status });
  const handled = rows.filter((r) => r.status === "handled").length;
  return { handled, unhandled: rows.length - handled };
}
