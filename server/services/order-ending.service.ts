import type { Tx } from "../database/types";
import * as settlement from "../repositories/order-settlement.repository";
import * as transitions from "../repositories/order-transitions.repository";
import * as expiry from "../repositories/payment-expiry.repository";
import * as intents from "../repositories/topups.repository";
import * as ledger from "../repositories/wallet-ledger.repository";
import { transitionOrder } from "./order-transitions.service";
import { raiseCaseAttention } from "./reconciliation-attention.service";

// How a pending order ends (order-payment state machines, "Allowed order transitions" and "Payment attempt
// lifecycle" 7 and 8; checkout spec "Continue payment and cancel"). Expiry and the shopper's cancel are the
// same ending with a different actor: in the caller's transaction, under the payment intent's row lock, the
// order becomes terminal, the intent closes, the current attempt is superseded (a later callback is
// recorded and never verified), the redirected attempt that never reached an outcome gets its reconciliation
// case, and the wallet hold and the discount reservation are released, whatever the bank may still report.

export interface EndingIntent {
  id: string;
  orderId: string;
  userId: string;
}

export interface EndPendingOrderInput {
  intent: EndingIntent;
  to: "expired" | "cancelled";
  actor: { type: "system" } | { type: "user"; userId: string };
  reason: string;
  correlationId?: string;
}

/**
 * Ends the pending order the caller holds the intent lock of. The intent's own status is the caller's
 * (expiry uses a conditional update, a cancel a plain one). An order that is no longer `pending_payment`
 * (an open intent that outlived its order) only has its payment closed: no transition is attempted.
 */
export async function endPendingOrder(tx: Tx, input: EndPendingOrderInput): Promise<{ noCallbackCases: number; unknownCases: number }> {
  const { intent } = input;
  const order = await transitions.lockOrder(tx, intent.orderId);
  if (order?.state === "pending_payment") {
    await transitionOrder(tx, { orderId: intent.orderId, to: input.to, actor: input.actor, reason: input.reason, ...(input.correlationId ? { correlationId: input.correlationId } : {}) });
  }

  // The attempt that never reached an outcome is read before it is superseded, and keeps its case.
  const summary = { noCallbackCases: 0, unknownCases: 0 };
  const candidates = await expiry.unresolvedCurrentAttempts(tx, [intent.id]);
  await intents.supersedeCurrent(tx, intent.id);
  for (const candidate of candidates) {
    const reason = candidate.verificationStarted ? "unknown" : "no_callback";
    await raiseCaseAttention(tx, await expiry.openExpiryCase(tx, { intentId: intent.id, intentKind: "order", attemptId: candidate.attemptId, amountToman: candidate.amountToman, reason }), candidate.provider);
    if (reason === "unknown") summary.unknownCases += 1;
    else summary.noCallbackCases += 1;
  }

  // Funds and code are free the moment the order ends; the case above holds neither.
  const hold = await ledger.lockActiveHold(tx, intent.orderId);
  if (hold) {
    const wallet = (await ledger.lockWallet(tx, intent.userId))!;
    await ledger.setHeldTotal(tx, wallet.id, wallet.heldTotalToman - hold.amountToman);
    await ledger.releaseHold(tx, hold.id);
  }
  await settlement.releaseReservation(tx, intent.orderId);
  return summary;
}
