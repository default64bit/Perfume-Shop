import { and, eq } from "drizzle-orm";
import type { Executor } from "../database/types";
import { orderItems, orders, walletAccounts, walletLedgerEntries } from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";

export interface OutcomeOrder {
  id: string;
  orderNumber: number;
  state: OrderState;
  paidAt: Date | null;
  payableTotalToman: number;
}

/** The order, only when it belongs to the user: another user's id reads as absent. */
export async function findOwnedOrder(db: Executor, userId: string, orderId: string): Promise<OutcomeOrder | undefined> {
  const [row] = await db
    .select({ id: orders.id, orderNumber: orders.orderNumber, state: orders.state, paidAt: orders.paidAt, payableTotalToman: orders.payableTotalToman })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);
  return row;
}

export async function listItems(db: Executor, orderId: string) {
  return db
    .select({ perfumeNameFa: orderItems.perfumeNameFa, perfumeNameEn: orderItems.perfumeNameEn, sizeMl: orderItems.sizeMl, quantity: orderItems.quantity, lineSubtotalToman: orderItems.lineSubtotalToman })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(orderItems.perfumeNameEn, orderItems.sizeMl);
}

/** What the wallet paid for the order (the order debit, as a positive amount), or 0. */
export async function walletPaid(db: Executor, orderId: string): Promise<number> {
  const [row] = await db
    .select({ amountToman: walletLedgerEntries.amountToman })
    .from(walletLedgerEntries)
    .innerJoin(walletAccounts, eq(walletAccounts.id, walletLedgerEntries.walletAccountId))
    .where(and(eq(walletLedgerEntries.orderId, orderId), eq(walletLedgerEntries.type, "order_debit")))
    .limit(1);
  return row ? -row.amountToman : 0;
}
