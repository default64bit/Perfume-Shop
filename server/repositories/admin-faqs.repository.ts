import { asc, eq, sql } from "drizzle-orm";
import type { Executor, Tx } from "../database/types";
import { faqs } from "../database/schema";

// FAQ rows for the admin FAQ tab (.specs/admin-shop-content/spec.md "FAQ tab"). Positions are not unique: the public
// order is (position, id), a reorder rewrites every position in one transaction and a delete leaves a gap.

export interface FaqTexts {
  questionFa: string;
  questionEn: string;
  answerFa: string;
  answerEn: string;
}

export interface FaqRecord extends FaqTexts {
  id: string;
  updatedAt: Date;
}

const columns = {
  id: faqs.id,
  questionFa: faqs.questionFa,
  questionEn: faqs.questionEn,
  answerFa: faqs.answerFa,
  answerEn: faqs.answerEn,
  updatedAt: faqs.updatedAt,
};

/** Every entry in public order. */
export function listFaqRecords(db: Executor): Promise<FaqRecord[]> {
  return db.select(columns).from(faqs).orderBy(asc(faqs.position), asc(faqs.id));
}

/** Every entry in public order, each row locked for the rest of the transaction. */
export function lockFaqRecords(tx: Tx): Promise<FaqRecord[]> {
  return tx.select(columns).from(faqs).orderBy(asc(faqs.position), asc(faqs.id)).for("update");
}

/**
 * Serializes the writers that change which entries exist or where they stand (create, delete, reorder): row locks
 * cannot stop two concurrent creates from taking the same last place.
 */
export async function lockFaqList(tx: Tx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('perfume-shop-faqs'))`);
}

export async function lockFaq(tx: Tx, id: string): Promise<FaqRecord | null> {
  const [row] = await tx.select(columns).from(faqs).where(eq(faqs.id, id)).for("update");
  return row ?? null;
}

/** Appends an entry after the current last position. Call with the list lock held. */
export async function insertFaq(tx: Tx, texts: FaqTexts): Promise<FaqRecord> {
  const [max] = await tx.select({ value: sql<number>`coalesce(max(${faqs.position}), 0)::int` }).from(faqs);
  const [row] = await tx.insert(faqs).values({ ...texts, position: (max?.value ?? 0) + 1 }).returning(columns);
  return row!;
}

export async function updateFaqTexts(tx: Tx, id: string, texts: FaqTexts): Promise<FaqRecord> {
  const [row] = await tx.update(faqs).set({ ...texts, updatedAt: sql`clock_timestamp()` }).where(eq(faqs.id, id)).returning(columns);
  return row!;
}

export async function deleteFaq(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.delete(faqs).where(eq(faqs.id, id)).returning({ id: faqs.id });
  return rows.length > 0;
}

/**
 * Rewrites the positions as 1..n in the given order. `updatedAt` versions the texts, so it is kept as it is here
 * (the column's `$onUpdate` would otherwise bump it and make an open Edit dialog stale).
 */
export async function writeFaqOrder(tx: Tx, ids: readonly string[]): Promise<void> {
  for (const [index, id] of ids.entries()) await tx.update(faqs).set({ position: index + 1, updatedAt: sql`${faqs.updatedAt}` }).where(eq(faqs.id, id));
}
