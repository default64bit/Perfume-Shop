import type { Db } from "../database/types";
import type { PaymentOutcome, PaymentOutcomeResponse } from "../../shared/schemas/payment-outcome";
import * as repository from "../repositories/order-outcome.repository";
import { DomainError } from "../utils/domain-errors";

const notFound = () => new DomainError(404, "Not Found", "order_not_found");

/**
 * The result page's reading of an order (owner only; anyone else's order, or one that does not exist,
 * is `404`). It reads the database and never calls the provider. An order that was paid reads `paid`;
 * one still waiting reads `pending`; one that ended unpaid reads `ended`. The bank-payment outcomes
 * (`not_completed`, `under_review`, `replaced`) and the action flags arrive with the gateway slices.
 */
export async function getPaymentOutcome({ db, userId, orderId }: { db: Db; userId: string; orderId: string }): Promise<PaymentOutcomeResponse> {
  const order = await repository.findOwnedOrder(db, userId, orderId);
  if (!order) throw notFound();
  const [items, walletToman] = await Promise.all([repository.listItems(db, order.id), repository.walletPaid(db, order.id)]);
  const outcome: PaymentOutcome = order.paidAt ? "paid" : order.state === "pending_payment" ? "pending" : "ended";
  return {
    outcome,
    orderNumber: order.orderNumber,
    deadlineAt: null,
    canContinue: false,
    canCancel: false,
    payableTotalToman: order.payableTotalToman,
    walletToman,
    items,
  };
}
