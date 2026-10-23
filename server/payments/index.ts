import { effectivePaymentProvider, PAYMENT_PROVIDER_NAMES, zarinpalSettings } from "./config";
import { createMockPaymentProvider } from "./mock-provider";
import { createZarinpalProvider } from "./zarinpal-provider";
import type { PaymentProvider } from "./types";

export { effectivePaymentProvider, PAYMENT_PROVIDER_NAMES } from "./config";
export type * from "./types";

/**
 * The payment adapter named by `NUXT_PAYMENT_PROVIDER` (the one place a provider is chosen). The dev
 * adapter (`mock`) is the local and test default and is refused in production. Zarinpal needs its
 * merchant id (a server-only secret, never named in a message here) and is refused with the sandbox
 * flag in production. This runs when a payment is first started, never at startup or readiness, so a
 * missing gateway or merchant id cannot stop the app outside production.
 */
export function resolvePaymentProvider(
  name: string | undefined | null,
  appEnv: string | undefined,
  config?: { zarinpal?: { merchantId?: unknown; sandbox?: unknown; timeoutMs?: unknown } },
  deps?: { fetch?: typeof fetch },
): PaymentProvider {
  const selected = effectivePaymentProvider(name, appEnv);
  if (selected === "mock") {
    if (appEnv === "production") throw new Error("The mock payment adapter is not allowed in production; set NUXT_PAYMENT_PROVIDER=zarinpal.");
    return createMockPaymentProvider();
  }
  if (selected === "zarinpal") {
    const settings = zarinpalSettings(config);
    if (!settings.merchantId) throw new Error("NUXT_ZARINPAL_MERCHANT_ID is not configured; the Zarinpal adapter cannot start a payment.");
    if (appEnv === "production" && settings.sandbox) throw new Error("The Zarinpal sandbox is not allowed in production.");
    return createZarinpalProvider(settings, deps);
  }
  throw new Error(`Unknown NUXT_PAYMENT_PROVIDER "${selected}". Supported: ${PAYMENT_PROVIDER_NAMES.join(", ")}.`);
}
