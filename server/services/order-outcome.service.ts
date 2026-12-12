import type { Db } from "../database/types";
import type { PaymentOutcome, PaymentOutcomeResponse } from "../../shared/schemas/payment-outcome";
import { PAYMENT_MAX_REDIRECTS } from "../../shared/constants/payments";
import type { OrderState } from "../../shared/constants/database-enums";
import * as repository from "../repositories/order-outcome.repository";
import { DomainError } from "../utils/domain-errors";
import { expireDueIntents } from "./payment-expiry.service";

const notFound = () => new DomainError(404, "Not Found", "order_not_found");

export interface OutcomeFacts {
  state: OrderState;
  paidAt: Date | null;
  payment: repository.PaymentState | undefined;
}

export interface DerivedOutcome {
  outcome: PaymentOutcome;
  /** The shopper may start another redirect right now. */
  canContinue: boolean;
  /** The shopper may cancel the order right now (the cancel endpoint's rule). */
  canCancel: boolean;
  /** No redirect was ever used: the provider could not start the first payment. */
  startFailed: boolean;
}

/**
 * The result page's reading of an order from its own state alone (it never calls the provider). A paid
 * order is `paid` (and stays so as it is fulfilled); one that ended unpaid is `ended`. For a waiting order:
 * a case that leaves the payment unknown is `under_review`, a success on a replaced link is `replaced`, a
 * failed (or never started) attempt or a deadline gone by without a verification is `not_completed`, and
 * the rest is `pending`. `canContinue` is the rule of the continue endpoint: pending, deadline ahead, fewer
 * than three redirects, and no verification taken that could still turn out to be a payment. `canCancel` is the
 * rule of the cancel endpoint: a waiting order with its payment still open and no verification in flight
 * (a recorded outcome, an unknown one included, does not stop a cancel).
 */
export function deriveOutcome(
  facts: OutcomeFacts,
  now: Date,
  maxRedirects: number | ((provider: string | null) => number) = PAYMENT_MAX_REDIRECTS,
): DerivedOutcome {
  const { state, paidAt, payment } = facts;
  if (paidAt) return { outcome: "paid", canContinue: false, canCancel: false, startFailed: false };
  if (state !== "pending_payment") return { outcome: "ended", canContinue: false, canCancel: false, startFailed: false };
  if (!payment) return { outcome: "pending", canContinue: false, canCancel: false, startFailed: false };

  const failed = payment.currentAttemptStatus === null || payment.currentAttemptStatus === "failed" || payment.currentAttemptStatus === "cancelled";
  const inProgress = payment.currentAttemptClaimed && !failed;
  const live = payment.intentStatus === "open" && payment.deadlineAt > now;
  const limit = typeof maxRedirects === "function" ? maxRedirects(payment.provider ?? null) : maxRedirects;
  const canContinue = live && payment.redirectCount < limit && !inProgress;
  const startFailed = payment.redirectCount === 0 && failed;
  const canCancel = payment.intentStatus === "open" && !(payment.currentAttemptClaimed && payment.currentAttemptStatus === "redirected");

  let outcome: PaymentOutcome;
  if (payment.underReview) outcome = "under_review";
  else if (payment.replaced) outcome = "replaced";
  else if (failed || (payment.deadlineAt <= now && !payment.currentAttemptClaimed)) outcome = "not_completed";
  else outcome = "pending";
  return { outcome, canContinue, canCancel, startFailed };
}

/**
 * The result page's read of an order's payment (owner only; anyone else's order, or one that does not
 * exist, is `404`). The wallet-paid order has no intent. Lazy expiry runs first (checkout spec "Continue
 * payment and cancel"), so an order past its time reads as ended.
 */
export async function getPaymentOutcome({
  db,
  userId,
  orderId,
  now = () => new Date(),
  maxRedirects = PAYMENT_MAX_REDIRECTS,
}: {
  db: Db;
  userId: string;
  orderId: string;
  now?: () => Date;
  maxRedirects?: number | ((provider: string | null) => number);
}): Promise<PaymentOutcomeResponse> {
  // Scoped to the owner's order: a stranger's id expires nothing.
  await expireDueIntents({ db, now }, { userId, orderId });
  const order = await repository.findOwnedOrder(db, userId, orderId);
  if (!order) throw notFound();
  const [items, walletToman, payment] = await Promise.all([repository.listItems(db, order.id), repository.walletPaid(db, order.id), repository.readPaymentState(db, order.id)]);
  const derived = deriveOutcome({ state: order.state, paidAt: order.paidAt, payment }, now(), maxRedirects);
  return {
    outcome: derived.outcome,
    orderNumber: order.orderNumber,
    deadlineAt: payment && order.state === "pending_payment" ? payment.deadlineAt.toISOString() : null,
    canContinue: derived.canContinue,
    canCancel: derived.canCancel,
    startFailed: derived.startFailed,
    payableTotalToman: order.payableTotalToman,
    walletToman,
    items,
  };
}
