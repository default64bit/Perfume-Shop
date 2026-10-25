import { PAYMENT_MAX_REDIRECTS } from "../../shared/constants/payments";
import type { Db } from "../database/types";
import * as repository from "../repositories/checkout-order.repository";
import { findOwnedOrder } from "../repositories/order-outcome.repository";
import { lockOrder } from "../repositories/order-transitions.repository";
import { cancelIntent, hasVerificationAwaitingOutcome, hasVerificationInProgress } from "../repositories/topups.repository";
import { DomainError, orderNotCancellable, orderNotPayable, orderRedirectLimit, paymentInProgress } from "../utils/domain-errors";
import { endPendingOrder } from "./order-ending.service";
import { expireDueIntents } from "./payment-expiry.service";
import { startRedirect, type RedirectDeps } from "./payment-redirect.service";

const notFound = () => new DomainError(404, "Not Found", "order_not_found");
const startFailed = () => new DomainError(502, "Bad Gateway", "payment_start_failed");

export interface ContinueDeps {
  db: Db;
  userId: string;
  orderId: string;
  /** Built when a redirect has to start; a provider that cannot be built reads as a failed start. */
  payment: () => RedirectDeps;
  /** The clock for lazy expiry; the redirect's own clock comes from `payment`. */
  now?: () => Date;
}

/**
 * Continue payment (checkout spec "Continue payment and cancel"): another shopper-initiated redirect for the
 * owner's pending order. Under the intent's row lock it creates a new attempt, supersedes the previous one,
 * counts the redirect and extends the deadline to created + 15 + 10 x redirects, reusing the wallet hold and
 * the discount reservation. Refused while the order is not payable (not pending, no intent, past its deadline
 * or a verification is taken that could still be a payment) or when three redirects are used. If the provider
 * cannot start it nothing is consumed: the attempt is `failed` and the shopper keeps the remaining redirects.
 */
export async function continueOrderPayment({ db, userId, orderId, payment, now }: ContinueDeps): Promise<{ redirectUrl: string }> {
  const owned = await findOwnedOrder(db, userId, orderId);
  if (!owned) throw notFound();
  let redirectDeps: RedirectDeps | null;
  try {
    redirectDeps = payment();
  } catch {
    redirectDeps = null;
  }
  // Lazily: an order past its time is ended before anything else is asked of it.
  await expireDueIntents({ db, now: now ?? redirectDeps?.now ?? (() => new Date()) }, { userId, orderId });
  const outcome = await db.transaction(async (tx) => {
    const intent = await repository.lockOrderIntent(tx, orderId);
    // The state is read under the intent's lock: a settlement or cancellation that won the race is seen.
    const current = await findOwnedOrder(tx, userId, orderId);
    if (!intent || intent.userId !== userId || !current || current.state !== "pending_payment") throw orderNotPayable();
    if (intent.status !== "open" || intent.deadlineAt <= (redirectDeps?.now() ?? new Date())) throw orderNotPayable();
    if (intent.redirectCount >= PAYMENT_MAX_REDIRECTS) throw orderRedirectLimit();
    if (await hasVerificationInProgress(tx, intent.id)) throw orderNotPayable();
    if (!redirectDeps) return { ok: false as const };
    return startRedirect(tx, redirectDeps, intent, { keyPrefix: "order", description: intent.locale === "fa" ? "پرداخت سفارش" : "Order payment", cancelIntentOnFirstFailure: false });
  });
  if (!outcome.ok) throw startFailed();
  return { redirectUrl: outcome.redirectUrl };
}

export interface CancelDeps {
  db: Db;
  userId: string;
  orderId: string;
  now?: () => Date;
  correlationId?: string;
}

/**
 * The owner cancels a pending order (checkout spec "Continue payment and cancel"). Lazy expiry runs first, so
 * an order past its time reads as already ended. In one transaction under the intent's lock the order and the
 * intent are cancelled and the funds and the code are released. `409 payment_in_progress` while a verification
 * is claimed without an outcome (the payment may be settling: of a cancel and a callback exactly one wins);
 * `409 order_not_cancellable` for any order that is not `pending_payment`; another shopper's order is `404`.
 */
export async function cancelPendingOrder({ db, userId, orderId, now = () => new Date(), correlationId }: CancelDeps): Promise<void> {
  if (!(await findOwnedOrder(db, userId, orderId))) throw notFound();
  await expireDueIntents({ db, now }, { userId, orderId });
  await db.transaction(async (tx) => {
    const intent = await repository.lockOrderIntent(tx, orderId); // the intent first, as every payment path does
    const order = await lockOrder(tx, orderId);
    if (!order || order.userId !== userId) throw notFound();
    // A waiting order always has its intent; one without cannot be cancelled by a half-known path.
    if (order.state !== "pending_payment" || !intent) throw orderNotCancellable();
    if (await hasVerificationAwaitingOutcome(tx, intent.id)) throw paymentInProgress();
    await cancelIntent(tx, intent.id);
    await endPendingOrder(tx, {
      intent,
      to: "cancelled",
      actor: { type: "user", userId },
      reason: "shopper_cancelled",
      ...(correlationId ? { correlationId } : {}),
    });
  });
}
