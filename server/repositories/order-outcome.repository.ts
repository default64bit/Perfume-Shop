import { and, eq } from "drizzle-orm";
import type { Executor } from "../database/types";
import { orderItems, orders, paymentAttempts, paymentIntents, paymentReconciliationCases, walletAccounts, walletLedgerEntries } from "../database/schema";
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

export interface PaymentState {
  intentId: string;
  intentStatus: "open" | "settled" | "expired" | "cancelled";
  deadlineAt: Date;
  redirectCount: number;
  /** The gateway fixed by the first recorded attempt, or null before any attempt exists. */
  provider: string | null;
  /** The current attempt's status, or null when it has none (the provider could not start the first one). */
  currentAttemptStatus: string | null;
  /** The current attempt's single verification was taken. */
  currentAttemptClaimed: boolean;
  /** An open case leaves the payment unknown: unknown, amount mismatch, or a success after the time limit. */
  underReview: boolean;
  /** An open case records a success on a link a newer redirect replaced. */
  replaced: boolean;
}

/** The order's bank payment as it stands now, or undefined for an order that has no intent (the wallet paid it all). */
export async function readPaymentState(db: Executor, orderId: string): Promise<PaymentState | undefined> {
  const [intent] = await db
    .select({ id: paymentIntents.id, status: paymentIntents.status, deadlineAt: paymentIntents.deadlineAt, redirectCount: paymentIntents.redirectCount })
    .from(paymentIntents)
    .where(and(eq(paymentIntents.orderId, orderId), eq(paymentIntents.kind, "order")))
    .limit(1);
  if (!intent) return undefined;
  const [[attempt], [firstAttempt], cases] = await Promise.all([
    db
      .select({ provider: paymentAttempts.provider, status: paymentAttempts.status, verificationStartedAt: paymentAttempts.verificationStartedAt })
      .from(paymentAttempts)
      .where(and(eq(paymentAttempts.intentId, intent.id), eq(paymentAttempts.isCurrent, true)))
      .limit(1),
    db
      .select({ provider: paymentAttempts.provider })
      .from(paymentAttempts)
      .where(and(eq(paymentAttempts.intentId, intent.id), eq(paymentAttempts.sequence, 1)))
      .limit(1),
    db
      .select({ reason: paymentReconciliationCases.reason })
      .from(paymentReconciliationCases)
      .where(and(eq(paymentReconciliationCases.paymentIntentId, intent.id), eq(paymentReconciliationCases.status, "open"))),
  ]);
  const reasons = new Set(cases.map((row) => row.reason));
  return {
    intentId: intent.id,
    intentStatus: intent.status,
    deadlineAt: intent.deadlineAt,
    redirectCount: intent.redirectCount,
    provider: firstAttempt?.provider ?? attempt?.provider ?? null,
    currentAttemptStatus: attempt?.status ?? null,
    currentAttemptClaimed: Boolean(attempt?.verificationStartedAt),
    underReview: reasons.has("unknown") || reasons.has("amount_mismatch") || reasons.has("late_success"),
    replaced: reasons.has("superseded_success"),
  };
}
