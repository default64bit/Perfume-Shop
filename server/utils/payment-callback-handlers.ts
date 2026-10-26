import { defineEventHandler, getQuery, getRouterParam, sendRedirect, setResponseHeader } from "h3";
import { handlePaymentCallback } from "../services/payment-callback.service";
import { requestLogger } from "./logger";
import { useDb } from "./db";
import { usePaymentProvider } from "./payments";

/**
 * `GET /api/v1/payments/callback/{provider}`: where the gateway returns the browser. Only the
 * configured provider's name is served (any other is a 404), the response is never cached, and the
 * shopper is always sent on to the wallet page: whatever the outcome, the page asks the server.
 */
export const paymentCallbackHandler = defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", "private, no-store");
  let provider;
  try {
    provider = usePaymentProvider();
  } catch {
    return sendRedirect(event, "/profile/wallet", 302);
  }
  if (getRouterParam(event, "provider") !== provider.name) return sendRedirect(event, "/profile/wallet", 302);
  const log = requestLogger(event);
  const { location } = await handlePaymentCallback(getQuery(event), {
    db: useDb(),
    provider,
    now: () => new Date(),
    onSettlementError: (error, context) => log.error("payment callback: recording the outcome failed", { ...context, error: error instanceof Error ? error.name : "unknown" }),
  });
  return sendRedirect(event, location, 302);
});
