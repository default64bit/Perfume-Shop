import { createTopupHandlers } from "../services/topups.handlers";
import { continueTopup, createTopup, getTopupResult, type TopupDeps } from "../services/topups.service";
import { DomainError } from "./domain-errors";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";
import { usePaymentProvider } from "./payments";

/** The deps of one request: the configured provider (503 when none can be built), the callback URL from the site URL, the clock. */
function deps(): TopupDeps {
  let provider: TopupDeps["provider"];
  try {
    provider = usePaymentProvider();
  } catch {
    // The provider is not configured or not available: the shopper cannot start a payment right now.
    throw new DomainError(503, "Service Unavailable", "payment_unavailable");
  }
  const siteUrl = useRuntimeConfig().public.siteUrl.replace(/\/+$/, "");
  return { db: useDb(), provider, callbackUrl: `${siteUrl}/api/v1/payments/callback/${provider.name}`, now: () => new Date() };
}

/** The production wiring of the top-up handlers: real session, database, payment provider and clock. */
export const topupHandlers = createTopupHandlers({
  resolveSession: resolveAuthSession,
  topups: {
    create: (userId, input) => createTopup({ userId, amountToman: input.amountToman, locale: input.locale }, deps()),
    continuePayment: (userId, intentId) => continueTopup({ userId, intentId }, deps()),
    result: (userId, intentId) => getTopupResult({ userId, intentId }, { db: useDb(), now: () => new Date() }),
  },
});
