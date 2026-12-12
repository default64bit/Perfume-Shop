import { PAYMENT_MAX_REDIRECTS } from "../../shared/constants/payments";
import { GATEWAY_LIMITS, type GatewayLimits } from "../../shared/utils/checkout-pricing";
import { resolvePaymentProvider } from "../payments";
import type { PaymentProvider } from "../payments/types";

/** With no name, select the active gateway. With a name, resolve that gateway's own configuration. */
export function usePaymentProvider(name?: string): PaymentProvider {
  const config = useRuntimeConfig();
  return resolvePaymentProvider(name ?? config.payment.provider, config.appEnv, config);
}

/**
 * The effective inclusive gateway limits for the currently active provider. Falls back to the
 * default shop limits (1,000–100,000,000 Toman) when the active provider cannot be instantiated.
 */
export function usePaymentLimits(): GatewayLimits {
  try {
    const { minAmountToman, maxAmountToman } = usePaymentProvider().capabilities;
    return { minToman: minAmountToman, maxToman: maxAmountToman };
  } catch {
    return { ...GATEWAY_LIMITS };
  }
}

/**
 * Maximum issued links for a payment's gateway: Zibal allows 1, Zarinpal allows 3, and any other
 * configured provider reads its declared `capabilities.maxRedirects`.
 */
export function maxRedirectsFor(providerName?: string | null): number {
  if (providerName === "zibal") return 1;
  if (providerName === "zarinpal") return PAYMENT_MAX_REDIRECTS;
  try {
    return usePaymentProvider(providerName ?? undefined).capabilities.maxRedirects;
  } catch {
    return PAYMENT_MAX_REDIRECTS;
  }
}
