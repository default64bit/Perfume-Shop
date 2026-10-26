import { and, eq, inArray } from "drizzle-orm";
import type { Executor } from "../database/types";
import { orderCancellationRequests, orderStateHistory, orders } from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";

export interface LockedOrder {
  id: string;
  userId: string;
  state: OrderState;
}

/** Locks the order row for the rest of the transaction, so two transitions of one order are serialised. */
export async function lockOrder(tx: Executor, orderId: string): Promise<LockedOrder | undefined> {
  const [row] = await tx.select({ id: orders.id, userId: orders.userId, state: orders.state }).from(orders).where(eq(orders.id, orderId)).for("update").limit(1);
  return row;
}

export async function hasPendingCancellationRequest(tx: Executor, orderId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: orderCancellationRequests.id })
    .from(orderCancellationRequests)
    .where(and(eq(orderCancellationRequests.orderId, orderId), eq(orderCancellationRequests.status, "pending")))
    .limit(1);
  return rows.length > 0;
}

/** Whether the request belongs to the order and is one an admin can act on (pending, or approved in this transaction). */
export async function isActionableCancellationRequest(tx: Executor, orderId: string, requestId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: orderCancellationRequests.id })
    .from(orderCancellationRequests)
    .where(and(eq(orderCancellationRequests.id, requestId), eq(orderCancellationRequests.orderId, orderId), inArray(orderCancellationRequests.status, ["pending", "approved"])))
    .limit(1);
  return rows.length > 0;
}

/** The only statement that writes `orders.state`; `paidAt` is set by the transition into `paid` only. */
export async function writeOrderState(tx: Executor, orderId: string, state: OrderState, paidAt?: Date): Promise<void> {
  await tx
    .update(orders)
    .set({ state, ...(paidAt ? { paidAt } : {}) })
    .where(eq(orders.id, orderId));
}

export interface NewStateHistory {
  orderId: string;
  /** Null for the first row of an order (creation). */
  fromState: OrderState | null;
  toState: OrderState;
  actorType: "user" | "admin" | "system";
  actorUserId: string | null;
  reason: string | null;
  correlationId: string | null;
}

export async function insertStateHistory(tx: Executor, row: NewStateHistory): Promise<void> {
  await tx.insert(orderStateHistory).values(row);
}
