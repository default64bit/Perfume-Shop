import { paymentDeadline } from "../../shared/utils/payment-deadline";
import type { Executor } from "../database/types";
import type { PaymentDiagnostic, PaymentProvider } from "../payments/types";
import * as repository from "../repositories/topups.repository";

// One shopper-initiated redirect of a payment intent, for a wallet top-up or an order (payments spec
// "Zarinpal uses hosted redirect, callback, then server verification"). The caller holds the intent's row
// lock; this creates (or reopens) the attempt for the next redirect number, asks the provider to start the
// payment, and only on success supersedes the previous attempt, makes the new one current and moves the
// redirect count and the deadline (created + 15 + 10 x redirects). A provider that cannot start the payment
// consumes nothing: the attempt is `failed` and the previous one stays current.

export interface RedirectDeps {
  provider: PaymentProvider;
  /** The server-owned callback URL the gateway returns the browser to (built from the site URL, never a request Host). */
  callbackUrl: string;
  now: () => Date;
}

export interface RedirectIntent {
  id: string;
  amountToman: number;
  redirectCount: number;
  createdAt: Date;
}

export interface RedirectOptions {
  /** Prefix of the attempt's idempotency key (`<prefix>:<intentId>:<sequence>`). */
  keyPrefix: "topup" | "order";
  /** A short, non-sensitive description the hosted page may show. */
  description: string;
  /** A top-up whose very first start fails is cancelled; an order stays pending and is tried again. */
  cancelIntentOnFirstFailure: boolean;
}

export type Started = { ok: true; redirectUrl: string } | { ok: false };

export async function startRedirect(tx: Executor, deps: RedirectDeps, intent: RedirectIntent, options: RedirectOptions): Promise<Started> {
  const sequence = intent.redirectCount + 1;
  const existing = await repository.findAttemptBySequence(tx, intent.id, sequence);
  let attemptId: string;
  if (existing) {
    // Only a failed try can sit at the next number (a redirected one would have counted).
    await repository.reopenFailedAttempt(tx, existing.id);
    attemptId = existing.id;
  } else {
    attemptId = (await repository.insertAttempt(tx, { intentId: intent.id, provider: deps.provider.name, sequence, idempotencyKey: `${options.keyPrefix}:${intent.id}:${sequence}`, amountToman: intent.amountToman })).id;
  }

  let result: Awaited<ReturnType<PaymentProvider["initiate"]>>;
  try {
    result = await deps.provider.initiate({ intentId: intent.id, attemptId, amountToman: intent.amountToman, callbackUrl: deps.callbackUrl, description: options.description });
  } catch {
    // An adapter never throws; if one does, the payment simply did not start.
    result = { ok: false, provider: deps.provider.name, diagnostic: "provider_error" satisfies PaymentDiagnostic };
  }

  if (!result.ok) {
    await repository.markFailed(tx, attemptId, result.diagnostic);
    if (sequence === 1 && options.cancelIntentOnFirstFailure) await repository.cancelIntent(tx, intent.id);
    return { ok: false };
  }
  await repository.supersedeCurrent(tx, intent.id);
  await repository.markRedirected(tx, attemptId, { authority: result.authority, at: deps.now() });
  await repository.setRedirects(tx, intent.id, { redirectCount: sequence, deadlineAt: paymentDeadline(intent.createdAt, sequence) });
  return { ok: true, redirectUrl: result.redirectUrl };
}
