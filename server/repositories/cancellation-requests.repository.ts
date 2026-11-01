import { and, asc, count, desc, eq, or, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { orderCancellationRequests, orders, users } from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";
import type { CancellationQueueTab } from "../../shared/schemas/cancellation-requests";

// The cancellation requests of the shopper's form and the admin queue (admin-cancellation-requests spec).
// Locks are taken in one order everywhere: the order row first, then the request row.

export async function insertRequest(tx: Executor, row: { orderId: string; requestedBy: string; reason: string; note: string | null }): Promise<string> {
  const [inserted] = await tx.insert(orderCancellationRequests).values(row).returning({ id: orderCancellationRequests.id });
  return inserted!.id;
}

/** How many requests the order has had, whatever their status. */
export async function countRequests(tx: Executor, orderId: string): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(orderCancellationRequests).where(eq(orderCancellationRequests.orderId, orderId));
  return row?.n ?? 0;
}

export async function orderIdOfRequest(db: Executor, requestId: string): Promise<string | undefined> {
  const [row] = await db.select({ orderId: orderCancellationRequests.orderId }).from(orderCancellationRequests).where(eq(orderCancellationRequests.id, requestId)).limit(1);
  return row?.orderId;
}

export interface LockedRequest {
  id: string;
  orderId: string;
  status: "pending" | "approved" | "rejected";
  decidedBy: string | null;
}

export async function lockRequest(tx: Executor, requestId: string): Promise<LockedRequest | undefined> {
  const [row] = await tx
    .select({ id: orderCancellationRequests.id, orderId: orderCancellationRequests.orderId, status: orderCancellationRequests.status, decidedBy: orderCancellationRequests.decidedBy })
    .from(orderCancellationRequests)
    .where(eq(orderCancellationRequests.id, requestId))
    .for("update")
    .limit(1);
  return row;
}

export async function markDecided(tx: Executor, requestId: string, decision: { status: "approved" | "rejected"; decidedBy: string; rejectionReason?: string }): Promise<void> {
  await tx
    .update(orderCancellationRequests)
    .set({ status: decision.status, decidedBy: decision.decidedBy, decidedAt: sql`now()`, rejectionReason: decision.rejectionReason ?? null })
    .where(eq(orderCancellationRequests.id, requestId));
}

export interface DecisionOrder {
  orderNumber: number;
  locale: "fa" | "en";
  phone: string;
  payableTotalToman: number;
}

/** What the decision's SMS and refund item need from the order. */
export async function decisionOrder(tx: Executor, orderId: string): Promise<DecisionOrder | undefined> {
  const [row] = await tx
    .select({ orderNumber: orders.orderNumber, locale: orders.checkoutLocale, phone: orders.purchaserPhoneSnapshot, payableTotalToman: orders.payableTotalToman })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  return row ? { ...row, orderNumber: Number(row.orderNumber) } : undefined;
}

export interface QueueFilter {
  tab: CancellationQueueTab;
  /** An exact purchaser phone (E.164). */
  phoneE164?: string;
  /** An exact order number; -1 stands for digits that cannot be a number (nothing matches). */
  orderNumber?: number;
}

export interface QueueRow {
  id: string;
  requestedAt: Date;
  orderId: string;
  orderNumber: number;
  purchaserGivenName: string;
  purchaserFamilyName: string;
  purchaserPhone: string;
  orderState: OrderState;
  payableTotalToman: number;
  reason: string;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  decidedByName: string | null;
  decidedAt: Date | null;
  rejectionReason: string | null;
}

const searchCondition = (filter: QueueFilter) => {
  const parts = [];
  if (filter.phoneE164) parts.push(eq(orders.purchaserPhoneSnapshot, filter.phoneE164));
  if (filter.orderNumber !== undefined) parts.push(eq(orders.orderNumber, filter.orderNumber));
  return parts.length ? or(...parts) : undefined;
};

/** One page of a tab: Pending oldest first, Approved and Rejected by newest decision. */
export async function listQueue(db: Executor, filter: QueueFilter, page: { offset: number; limit: number }): Promise<{ rows: QueueRow[]; total: number }> {
  const where = and(eq(orderCancellationRequests.status, filter.tab), searchCondition(filter));
  const order = filter.tab === "pending" ? [asc(orderCancellationRequests.createdAt), asc(orderCancellationRequests.id)] : [desc(orderCancellationRequests.decidedAt), desc(orderCancellationRequests.id)];
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: orderCancellationRequests.id,
        requestedAt: orderCancellationRequests.createdAt,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        purchaserGivenName: orders.purchaserGivenName,
        purchaserFamilyName: orders.purchaserFamilyName,
        purchaserPhone: orders.purchaserPhoneSnapshot,
        orderState: orders.state,
        payableTotalToman: orders.payableTotalToman,
        reason: orderCancellationRequests.reason,
        note: orderCancellationRequests.note,
        status: orderCancellationRequests.status,
        decidedByName: sql<string | null>`nullif(btrim(coalesce(${users.givenName}, '') || ' ' || coalesce(${users.familyName}, '')), '')`,
        decidedAt: orderCancellationRequests.decidedAt,
        rejectionReason: orderCancellationRequests.rejectionReason,
      })
      .from(orderCancellationRequests)
      .innerJoin(orders, eq(orders.id, orderCancellationRequests.orderId))
      .leftJoin(users, eq(users.id, orderCancellationRequests.decidedBy))
      .where(where)
      .orderBy(...order)
      .limit(page.limit)
      .offset(page.offset),
    db.select({ n: count() }).from(orderCancellationRequests).innerJoin(orders, eq(orders.id, orderCancellationRequests.orderId)).where(where),
  ]);
  return { rows: rows.map((row) => ({ ...row, orderNumber: Number(row.orderNumber) })), total: totalRow?.n ?? 0 };
}

/** Every pending request, whatever the tab or search: the tab label and the nav badge. */
export async function countPending(db: Executor): Promise<number> {
  const [row] = await db.select({ n: count() }).from(orderCancellationRequests).where(eq(orderCancellationRequests.status, "pending"));
  return row?.n ?? 0;
}

/** When the longest-waiting pending request was filed. Null when none waits. */
export async function oldestPendingSince(db: Executor): Promise<Date | null> {
  const [row] = await db
    .select({ at: sql<Date | null>`min(${orderCancellationRequests.createdAt})`.mapWith((value) => (value === null ? null : new Date(value as string))) })
    .from(orderCancellationRequests)
    .where(eq(orderCancellationRequests.status, "pending"));
  return row?.at ?? null;
}
