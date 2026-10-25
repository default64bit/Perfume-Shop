import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "../database/types";
import { discountReservations, orders } from "../database/schema";
import type { OrderState } from "../../shared/constants/database-enums";

export interface SettlableOrder {
  id: string;
  state: OrderState;
  orderNumber: number;
  checkoutLocale: "fa" | "en";
  purchaserPhone: string;
  payableTotalToman: number;
}

/** The order a payment settles, locked for the rest of the transaction (the transition locks it again, harmlessly). */
export async function lockSettlableOrder(tx: Executor, orderId: string): Promise<SettlableOrder | undefined> {
  const [row] = await tx
    .select({ id: orders.id, state: orders.state, orderNumber: orders.orderNumber, checkoutLocale: orders.checkoutLocale, purchaserPhone: orders.purchaserPhoneSnapshot, payableTotalToman: orders.payableTotalToman })
    .from(orders)
    .where(eq(orders.id, orderId))
    .for("update")
    .limit(1);
  return row;
}

/** The order's reserved redemption becomes a consumed one, once; an order without a code has none. */
export async function consumeReservation(tx: Executor, orderId: string): Promise<boolean> {
  const rows = await tx
    .update(discountReservations)
    .set({ status: "consumed", resolvedAt: sql`now()` })
    .where(and(eq(discountReservations.orderId, orderId), eq(discountReservations.status, "reserved")))
    .returning({ id: discountReservations.id });
  return rows.length > 0;
}
