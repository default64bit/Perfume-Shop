import { allowMockPaymentInProduction, effectivePaymentProvider, isValidZibalMerchantId, isZibalTestMerchantId, parseZibalMaxAmountToman, PAYMENT_PROVIDER_NAMES, zarinpalSettings, zibalSettings } from "./config";
import { createInertMockPaymentProvider, createMockPaymentProvider } from "./mock-provider";
import { createZarinpalProvider } from "./zarinpal-provider";
import { createZibalProvider } from "./zibal-provider";
import type { PaymentProvider } from "./types";

export { effectivePaymentProvider, PAYMENT_PROVIDER_NAMES } from "./config";
export type * from "./types";

/**
 * The payment adapter named by `NUXT_PAYMENT_PROVIDER` (the one place a provider is chosen). The dev
 * adapter (`mock`) is the local and test default and is refused in production (except the owner's inert opt-in). Zarinpal needs its
 * merchant id (a server-only secret, never named in a message here) and is refused with the sandbox
 * flag in production. Zibal is selectable in non-production while production activation stays gated
 * until both flows are ready. This runs when a payment is first started, never at startup or readiness, so a
 * missing gateway or merchant id cannot stop the app outside production.
 */
export function resolvePaymentProvider(
  name: string | undefined | null,
  appEnv: string | undefined,
  config?: {
    zarinpal?: { merchantId?: unknown; sandbox?: unknown; timeoutMs?: unknown };
    zibal?: { merchantId?: unknown; maxAmountToman?: unknown; timeoutMs?: unknown };
    payment?: { allowMockInProduction?: unknown };
  },
  deps?: { fetch?: typeof fetch },
): PaymentProvider {
  const selected = effectivePaymentProvider(name, appEnv);
  if (selected === "mock") {
    if (appEnv === "production") {
      // The owner's opt-in gives production an inert stand-in; the scripted adapter is never used there.
      if (allowMockPaymentInProduction(config?.payment?.allowMockInProduction)) return createInertMockPaymentProvider();
      throw new Error("The mock payment adapter is not allowed in production; set NUXT_PAYMENT_PROVIDER=zarinpal.");
    }
    return createMockPaymentProvider();
  }
  if (selected === "zarinpal") {
    const settings = zarinpalSettings(config);
    if (!settings.merchantId) throw new Error("NUXT_ZARINPAL_MERCHANT_ID is not configured; the Zarinpal adapter cannot start a payment.");
    if (appEnv === "production" && settings.sandbox) throw new Error("The Zarinpal sandbox is not allowed in production.");
    return createZarinpalProvider(settings, deps);
  }
  if (selected === "zibal") {
    if (parseZibalMaxAmountToman(config?.zibal?.maxAmountToman) === null) {
      throw new Error("NUXT_ZIBAL_MAX_AMOUNT_TOMAN must be an integer between 1,000 and 100,000,000.");
    }
    const settings = zibalSettings(config);
    if (!settings.merchantId || !isValidZibalMerchantId(settings.merchantId)) {
      throw new Error("NUXT_ZIBAL_MERCHANT_ID is not configured; the Zibal adapter cannot start a payment.");
    }
    if (appEnv === "production" && isZibalTestMerchantId(settings.merchantId)) {
      throw new Error("The Zibal test merchant id is not allowed in production.");
    }
    return createZibalProvider(settings, deps);
  }
  throw new Error(`Unknown NUXT_PAYMENT_PROVIDER "${selected}". Supported: ${PAYMENT_PROVIDER_NAMES.join(", ")}.`);
}
