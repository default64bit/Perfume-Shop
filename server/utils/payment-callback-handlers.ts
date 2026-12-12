import { defineEventHandler, getQuery, getRouterParam, sendRedirect, setResponseHeader } from "h3";
import { parseZarinpalCallback } from "../payments/zarinpal-provider";
import { parseZibalCallback } from "../payments/zibal-provider";
import { handleGatewayReturn, type CallbackProvider } from "../services/payment-callback.service";
import { useDb } from "./db";
import { requestLogger } from "./logger";
import { usePaymentProvider } from "./payments";

function callbackProvider(name: string): CallbackProvider | null {
  try {
    return usePaymentProvider(name);
  } catch {
    // A known gateway can still correlate a receipt even when it cannot verify it.
    if (name === "zarinpal") return { name, parseCallback: parseZarinpalCallback };
    if (name === "zibal") return { name, parseCallback: parseZibalCallback };
    return null;
  }
}

/** The public, non-cacheable return for a gateway, including when it is no longer active. */
export const paymentCallbackHandler = defineEventHandler(async (event) => {
  setResponseHeader(event, "cache-control", "private, no-store");
  const log = requestLogger(event);
  const { location } = await handleGatewayReturn(getRouterParam(event, "provider"), getQuery(event), {
    db: useDb(),
    resolveProvider: callbackProvider,
    now: () => new Date(),
    onSettlementError: (error, context) => log.error("payment callback: recording the outcome failed", { ...context, error: error instanceof Error ? error.name : "unknown" }),
  });
  return sendRedirect(event, location, 302);
});
