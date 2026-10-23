import { PAYMENT_MAX_REDIRECTS, TOPUP_CREATIONS_PER_HOUR, TOPUP_OPEN_LIMIT } from "../../shared/constants/payments";
import type { TopupCreatedResponse, TopupOutcome, TopupRedirectResponse, TopupResultResponse } from "../../shared/schemas/topup";
import { paymentDeadline } from "../../shared/utils/payment-deadline";
import type { Db, Executor } from "../database/types";
import type { PaymentDiagnostic, PaymentProvider } from "../payments/types";
import * as repository from "../repositories/topups.repository";
import { DomainError, tooManyRequests, validationFailed } from "../utils/domain-errors";
import { expireDueIntents } from "./payment-expiry.service";

// Starting and continuing a wallet top-up (wallet spec "The top-up lifecycle"; payments spec). The
// service owns the rules: the amount limits come from the provider's declared capabilities, the caps
// hold under concurrency (a per-user lock on creation, a row lock on continue), every redirect is
// counted and extends the deadline by the shared formula, a new attempt supersedes the previous one
// locally, and a provider that cannot start the payment consumes nothing. It never creates the
// wallet row and never touches money: a credit is only ever posted by a verified callback.

export interface TopupDeps {
  db: Db;
  provider: PaymentProvider;
  /** The server-owned callback URL the gateway returns the browser to (built from the site URL, never a request Host). */
  callbackUrl: string;
  now: () => Date;
}

const HOUR_MS = 3_600_000;
const startFailed = () => new DomainError(502, "Bad Gateway", "payment_start_failed");
const notFound = () => new DomainError(404, "Not Found", "topup_not_found");

const descriptionFor = (locale: "fa" | "en") => (locale === "fa" ? "شارژ کیف پول" : "Wallet top-up");

type Started = { ok: true; redirectUrl: string } | { ok: false };

/**
 * One redirect of an intent, inside the caller's transaction: the attempt for this redirect number
 * is created (or a failed try at the same number is reopened), the provider is asked to start the
 * payment, and only on success does the previous attempt become superseded, the new one current and
 * the intent's redirect count and deadline move. On failure nothing is consumed: the attempt is
 * `failed`, and a first attempt cancels the intent.
 */
async function redirect(tx: Executor, deps: TopupDeps, intent: repository.IntentRow): Promise<Started> {
  const sequence = intent.redirectCount + 1;
  const existing = await repository.findAttemptBySequence(tx, intent.id, sequence);
  let attemptId: string;
  if (existing) {
    // Only a failed try can sit at the next number (a redirected one would have counted).
    await repository.reopenFailedAttempt(tx, existing.id);
    attemptId = existing.id;
  } else {
    attemptId = (await repository.insertAttempt(tx, { intentId: intent.id, provider: deps.provider.name, sequence, idempotencyKey: `topup:${intent.id}:${sequence}`, amountToman: intent.amountToman })).id;
  }

  let result: Awaited<ReturnType<PaymentProvider["initiate"]>>;
  try {
    result = await deps.provider.initiate({
      intentId: intent.id,
      attemptId,
      amountToman: intent.amountToman,
      callbackUrl: deps.callbackUrl,
      description: descriptionFor(intent.locale),
    });
  } catch {
    // An adapter never throws; if one does, the payment simply did not start.
    result = { ok: false, provider: deps.provider.name, diagnostic: "provider_error" satisfies PaymentDiagnostic };
  }

  if (!result.ok) {
    await repository.markFailed(tx, attemptId, result.diagnostic);
    if (sequence === 1) await repository.cancelIntent(tx, intent.id);
    return { ok: false };
  }
  await repository.supersedeCurrent(tx, intent.id);
  await repository.markRedirected(tx, attemptId, { authority: result.authority, at: deps.now() });
  await repository.setRedirects(tx, intent.id, { redirectCount: sequence, deadlineAt: paymentDeadline(intent.createdAt, sequence) });
  return { ok: true, redirectUrl: result.redirectUrl };
}

/**
 * Starts a top-up: validates the amount against the adapter's limits, enforces at most 3 open
 * top-ups and 10 creations per rolling hour per user (under a per-user lock, so concurrent requests
 * cannot pass together), creates the intent (locale from the request, 15-minute deadline) and the
 * first attempt, starts the payment, and returns the gateway redirect. On success the redirect count
 * is 1 and the deadline is created + 25 minutes. If the provider cannot start the payment the intent
 * is `cancelled` and the shopper gets `payment_start_failed`; the failure stays on record and counts
 * toward the hourly limit.
 */
export async function createTopup(args: { userId: string; amountToman: number; locale: "fa" | "en" }, deps: TopupDeps): Promise<TopupCreatedResponse> {
  const limits = { min: deps.provider.capabilities.minAmountToman, max: deps.provider.capabilities.maxAmountToman };
  if (args.amountToman < limits.min) throw validationFailed({ amountToman: ["too_small"] });
  if (args.amountToman > limits.max) throw validationFailed({ amountToman: ["too_large"] });

  const outcome = await deps.db.transaction(async (tx): Promise<{ id: string; started: Started }> => {
    await repository.lockUserTopups(tx, args.userId);
    const at = deps.now();

    if ((await repository.countOpen(tx, args.userId, at)) >= TOPUP_OPEN_LIMIT) throw new DomainError(409, "Conflict", "topup_open_limit");
    const recent = await repository.creationTimesSince(tx, args.userId, new Date(at.getTime() - HOUR_MS));
    if (recent.length >= TOPUP_CREATIONS_PER_HOUR) {
      // Allowed again once the oldest creation counted leaves the window.
      const blocking = recent[recent.length - TOPUP_CREATIONS_PER_HOUR]!;
      throw tooManyRequests("topup_rate_limited", Math.max(1, Math.ceil((blocking.getTime() + HOUR_MS - at.getTime()) / 1000)));
    }

    const intent = await repository.insertIntent(tx, { userId: args.userId, amountToman: args.amountToman, locale: args.locale, createdAt: at, deadlineAt: paymentDeadline(at, 0) });
    return { id: intent.id, started: await redirect(tx, deps, intent) };
  });

  // The failure is committed (the attempt and the cancelled intent stay on record) before it is reported.
  if (!outcome.started.ok) throw startFailed();
  return { id: outcome.id, redirectUrl: outcome.started.redirectUrl };
}

/**
 * Continue payment: only for the owner's `open` top-up with fewer than 3 redirects and a future
 * deadline. Atomically (under the intent's row lock) it creates a new attempt, supersedes the
 * previous one, counts the redirect and extends the deadline to created + 15 + 10 x redirects. If
 * the provider cannot start it nothing is consumed: the attempt is `failed` and the previous one
 * stays current, so the shopper keeps the remaining redirects.
 */
export async function continueTopup(args: { userId: string; intentId: string }, deps: TopupDeps): Promise<TopupRedirectResponse> {
  await expireDueIntents(deps, { userId: args.userId, intentId: args.intentId }); // lazily: a due top-up is expired before it is touched
  const outcome = await deps.db.transaction(async (tx): Promise<Started> => {
    const intent = await repository.lockOwnedTopup(tx, args.userId, args.intentId);
    if (!intent) throw notFound();
    if (intent.status !== "open" || intent.deadlineAt <= deps.now()) throw new DomainError(409, "Conflict", "topup_not_open");
    if (intent.redirectCount >= PAYMENT_MAX_REDIRECTS) throw new DomainError(409, "Conflict", "topup_redirect_limit");
    // Once the current attempt's verification is taken and its payment has not definitively failed, a
    // new redirect could pay twice: the shopper waits for the outcome (or an admin resolves it).
    if (await repository.hasVerificationInProgress(tx, intent.id)) throw new DomainError(409, "Conflict", "topup_not_open");
    return redirect(tx, deps, intent);
  });
  if (!outcome.ok) throw startFailed();
  return { redirectUrl: outcome.redirectUrl };
}

/**
 * The outcome the wallet page shows, from the top-up's state alone (it never calls the provider).
 * A settled top-up succeeded; a payment verified after the time limit is late; an open case that leaves it unknown is under review; a success on a
 * replaced link says so; an ended or failed one did not complete; the rest is still waiting.
 */
export function topupOutcome(state: repository.TopupState, now: Date): TopupOutcome {
  if (state.status === "settled") return "succeeded";
  if (state.late) return "late";
  if (state.underReview) return "under_review";
  if (state.replaced) return "replaced";
  if (state.status === "cancelled" || state.status === "expired") return "not_completed";
  const failed = state.currentAttemptStatus === "failed" || state.currentAttemptStatus === "cancelled";
  // Past the deadline an open top-up that was never verified is over; one whose verification is taken but unrecorded waits for the expiry service to open its case.
  if (failed || (state.deadlineAt <= now && !state.currentAttemptClaimed)) return "not_completed";
  return "pending";
}

/** The owner's top-up outcome (`GET /api/v1/me/wallet/topups/{id}`); another user's id reads as 404. */
export async function getTopupResult(args: { userId: string; intentId: string }, deps: Pick<TopupDeps, "db" | "now">): Promise<TopupResultResponse> {
  await expireDueIntents(deps, { userId: args.userId, intentId: args.intentId }); // lazily: a due top-up is expired before it is read
  const state = await repository.readOwnedTopup(deps.db, args.userId, args.intentId);
  if (!state) throw notFound();
  return { id: state.id, amountToman: state.amountToman, outcome: topupOutcome(state, deps.now()) };
}
