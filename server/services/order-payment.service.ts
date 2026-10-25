import { PAYMENT_MAX_REDIRECTS } from "../../shared/constants/payments";
import type { Db } from "../database/types";
import * as repository from "../repositories/checkout-order.repository";
import { findOwnedOrder } from "../repositories/order-outcome.repository";
import { hasVerificationInProgress } from "../repositories/topups.repository";
import { DomainError, orderNotPayable, orderRedirectLimit } from "../utils/domain-errors";
import { startRedirect, type RedirectDeps } from "./payment-redirect.service";

const notFound = () => new DomainError(404, "Not Found", "order_not_found");
const startFailed = () => new DomainError(502, "Bad Gateway", "payment_start_failed");

export interface ContinueDeps {
  db: Db;
  userId: string;
  orderId: string;
  /** Built when a redirect has to start; a provider that cannot be built reads as a failed start. */
  payment: () => RedirectDeps;
}

/**
 * Continue payment (checkout spec "Continue payment and cancel"): another shopper-initiated redirect for the
 * owner's pending order. Under the intent's row lock it creates a new attempt, supersedes the previous one,
 * counts the redirect and extends the deadline to created + 15 + 10 x redirects, reusing the wallet hold and
 * the discount reservation. Refused while the order is not payable (not pending, no intent, past its deadline
 * or a verification is taken that could still be a payment) or when three redirects are used. If the provider
 * cannot start it nothing is consumed: the attempt is `failed` and the shopper keeps the remaining redirects.
 */
export async function continueOrderPayment({ db, userId, orderId, payment }: ContinueDeps): Promise<{ redirectUrl: string }> {
  const owned = await findOwnedOrder(db, userId, orderId);
  if (!owned) throw notFound();
  let redirectDeps: RedirectDeps | null;
  try {
    redirectDeps = payment();
  } catch {
    redirectDeps = null;
  }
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
