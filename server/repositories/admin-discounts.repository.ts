import { and, desc, eq, ilike, sql, type SQL } from "drizzle-orm";
import type { Executor } from "../database/types";
import { discountCodes } from "../database/schema";
import type { DiscountStatus } from "../../shared/utils/discount-status";

export interface DiscountRecord {
  id: string;
  code: string;
  percentage: number;
  startsAt: Date;
  endsAt: Date;
  enabled: boolean;
  minSubtotalToman: number | null;
  maxRedemptions: number | null;
  usedCount: number;
  paid: number;
  pending: number;
  used: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface DiscountListFilters {
  /** `%text%` with LIKE metacharacters escaped, matched case-insensitively against the code. */
  pattern?: string;
  status?: DiscountStatus;
}

// Usage counts come from `discount_reservations` (served by `discount_reservations_code_status_idx`). The outer
// table is named explicitly: Drizzle renders a bare column name here, which the reservations' own `id` would shadow.
const count = (query: ReturnType<typeof sql>) => sql<number>`(${query})::int`;
const reservationsOf = (status?: string) =>
  sql`SELECT count(*) FROM discount_reservations r WHERE r.discount_code_id = discount_codes.id${status ? sql` AND r.status = ${status}` : sql``}`;

const columns = {
  id: discountCodes.id,
  code: discountCodes.code,
  percentage: discountCodes.percentage,
  startsAt: discountCodes.startsAt,
  endsAt: discountCodes.endsAt,
  enabled: discountCodes.enabled,
  minSubtotalToman: discountCodes.minSubtotalToman,
  maxRedemptions: discountCodes.maxRedemptions,
  usedCount: discountCodes.usedCount,
  paid: count(reservationsOf("consumed")),
  pending: count(reservationsOf("reserved")),
  used: sql<boolean>`EXISTS (SELECT 1 FROM discount_reservations r WHERE r.discount_code_id = discount_codes.id)`,
  createdAt: discountCodes.createdAt,
  updatedAt: discountCodes.updatedAt,
};

/**
 * The status filter as SQL, in the order of the derivation (Disabled, Used up, Scheduled, Ended,
 * Active) at the given instant, so a filter and the derived status of a row always agree.
 */
function statusCondition(status: DiscountStatus, now: Date): SQL {
  const at = sql`${now.toISOString()}::timestamptz`;
  const usedUp = sql`(${discountCodes.maxRedemptions} IS NOT NULL AND ${discountCodes.usedCount} >= ${discountCodes.maxRedemptions})`;
  switch (status) {
    case "disabled":
      return sql`NOT ${discountCodes.enabled}`;
    case "used_up":
      return sql`(${discountCodes.enabled} AND ${usedUp})`;
    case "scheduled":
      return sql`(${discountCodes.enabled} AND NOT ${usedUp} AND ${at} < ${discountCodes.startsAt})`;
    case "ended":
      return sql`(${discountCodes.enabled} AND NOT ${usedUp} AND ${at} >= ${discountCodes.startsAt} AND ${at} >= ${discountCodes.endsAt})`;
    default:
      return sql`(${discountCodes.enabled} AND NOT ${usedUp} AND ${at} >= ${discountCodes.startsAt} AND ${at} < ${discountCodes.endsAt})`;
  }
}

const where = (filters: DiscountListFilters, now: Date): SQL | undefined => {
  const conditions = [filters.pattern ? ilike(discountCodes.code, filters.pattern) : undefined, filters.status ? statusCondition(filters.status, now) : undefined].filter((c): c is SQL => c !== undefined);
  return conditions.length ? and(...conditions) : undefined;
};

/** Newest first, then id (stable); `created_at` ties are common for codes made in one step. */
export async function listDiscounts(db: Executor, filters: DiscountListFilters, page: { offset: number; limit: number }, now: Date) {
  const condition = where(filters, now);
  const [rows, [counted]] = await Promise.all([
    db.select(columns).from(discountCodes).where(condition).orderBy(desc(discountCodes.createdAt), desc(discountCodes.id)).limit(page.limit).offset(page.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(discountCodes).where(condition),
  ]);
  return { rows: rows as DiscountRecord[], total: counted?.total ?? 0 };
}

export async function findDiscount(db: Executor, id: string): Promise<DiscountRecord | undefined> {
  const [row] = await db.select(columns).from(discountCodes).where(eq(discountCodes.id, id)).limit(1);
  return row as DiscountRecord | undefined;
}

/** Locks the code row until the transaction ends, so a limit change cannot race a reservation (which also updates this row). */
export async function lockDiscount(tx: Executor, id: string): Promise<DiscountRecord | undefined> {
  const [row] = await tx.select({ id: discountCodes.id }).from(discountCodes).where(eq(discountCodes.id, id)).for("update").limit(1);
  return row ? findDiscount(tx, id) : undefined;
}

export interface DiscountValues {
  code: string;
  percentage: number;
  startsAt: Date;
  endsAt: Date;
  minSubtotalToman: number | null;
  maxRedemptions: number | null;
  enabled: boolean;
}

export async function insertDiscount(tx: Executor, values: DiscountValues, createdBy: string): Promise<string> {
  const [row] = await tx.insert(discountCodes).values({ ...values, createdBy }).returning({ id: discountCodes.id });
  return row!.id;
}

export async function updateDiscount(tx: Executor, id: string, values: DiscountValues) {
  await tx.update(discountCodes).set(values).where(eq(discountCodes.id, id));
}

export async function setDiscountEnabled(tx: Executor, id: string, enabled: boolean) {
  await tx.update(discountCodes).set({ enabled }).where(eq(discountCodes.id, id));
}

export async function deleteDiscountRow(tx: Executor, id: string) {
  await tx.delete(discountCodes).where(eq(discountCodes.id, id));
}
