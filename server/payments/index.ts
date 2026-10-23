import { effectivePaymentProvider, PAYMENT_PROVIDER_NAMES } from "./config";
import { createMockPaymentProvider } from "./mock-provider";
import type { PaymentProvider } from "./types";

export { effectivePaymentProvider, PAYMENT_PROVIDER_NAMES } from "./config";
export type * from "./types";

/**
 * The payment adapter named by `NUXT_PAYMENT_PROVIDER` (the one place a provider is chosen). The dev
 * adapter (`mock`) is the local and test default and is refused in production. The Zarinpal adapter
 * is built in its own slice; until it exists, selecting it fails with a clear message when a payment
 * is first started, never at startup or readiness (those must not depend on a gateway).
 */
export function resolvePaymentProvider(name: string | undefined | null, appEnv: string | undefined): PaymentProvider {
  const selected = effectivePaymentProvider(name, appEnv);
  if (selected === "mock") {
    if (appEnv === "production") throw new Error("The mock payment adapter is not allowed in production; set NUXT_PAYMENT_PROVIDER=zarinpal.");
    return createMockPaymentProvider();
  }
  if ((PAYMENT_PROVIDER_NAMES as readonly string[]).includes(selected)) {
    throw new Error(`The ${selected[0]!.toUpperCase()}${selected.slice(1)} adapter is not available in this build yet.`);
  }
  throw new Error(`Unknown NUXT_PAYMENT_PROVIDER "${selected}". Supported: ${PAYMENT_PROVIDER_NAMES.join(", ")}.`);
}
