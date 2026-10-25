import { eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { orderRefunds, orders } from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";

// The ordinary full refund of a cancelled order (refunds spec): one `order_refunds` row per order.

export interface RefundOrder {
  id: string;
  userId: string;
  state: OrderState;
  paidAt: Date | null;
  orderNumber: number;
  locale: "fa" | "en";
  phone: string;
  payableTotalToman: number;
}

export async function refundOrderFacts(tx: Executor, orderId: string): Promise<RefundOrder | undefined> {
  const [row] = await tx
    .select({
      id: orders.id,
      userId: orders.userId,
      state: orders.state,
      paidAt: orders.paidAt,
      orderNumber: orders.orderNumber,
      locale: orders.checkoutLocale,
      phone: orders.purchaserPhoneSnapshot,
      payableTotalToman: orders.payableTotalToman,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  return row ? { ...row, orderNumber: Number(row.orderNumber) } : undefined;
}

export interface StoredRefund {
  id: string;
  method: "wallet" | "bank_transfer";
  amountToman: number;
  hasDestination: boolean;
  completedAt: Date | null;
}

export async function findRefund(tx: Executor, orderId: string): Promise<StoredRefund | undefined> {
  const [row] = await tx
    .select({ id: orderRefunds.id, method: orderRefunds.method, amountToman: orderRefunds.amountToman, destinationId: orderRefunds.refundDestinationId, completedAt: orderRefunds.completedAt })
    .from(orderRefunds)
    .where(eq(orderRefunds.orderId, orderId))
    .limit(1);
  return row ? { id: row.id, method: row.method, amountToman: row.amountToman, hasDestination: row.destinationId !== null, completedAt: row.completedAt } : undefined;
}

/** A wallet refund row: approved and completed by the admin in one write, pointing at the ledger credit. */
export async function insertWalletRefund(tx: Executor, row: { orderId: string; amountToman: number; adminId: string; ledgerEntryId: string }): Promise<string> {
  const [inserted] = await tx
    .insert(orderRefunds)
    .values({ orderId: row.orderId, amountToman: row.amountToman, method: "wallet", approvedBy: row.adminId, completedBy: row.adminId, completedAt: sql`now()`, walletLedgerEntryId: row.ledgerEntryId })
    .returning({ id: orderRefunds.id });
  return inserted!.id;
}

/** A bank-transfer refund row: approved, no destination yet, not completed. */
export async function insertBankRefund(tx: Executor, row: { orderId: string; amountToman: number; adminId: string }): Promise<string> {
  const [inserted] = await tx
    .insert(orderRefunds)
    .values({ orderId: row.orderId, amountToman: row.amountToman, method: "bank_transfer", approvedBy: row.adminId })
    .returning({ id: orderRefunds.id });
  return inserted!.id;
}
