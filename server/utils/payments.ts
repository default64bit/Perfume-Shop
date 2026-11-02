import { resolvePaymentProvider } from "../payments";
import type { PaymentProvider } from "../payments/types";

let provider: PaymentProvider | undefined;

/**
 * The configured payment adapter, resolved once on first use. Every payment call goes through it;
 * routes and services never call a gateway directly. Resolving never happens at startup or in the
 * readiness check, so a missing gateway or merchant id cannot stop the app outside production
 * (production configuration is validated at startup instead; see `validateRuntimeConfig`).
 */
export function usePaymentProvider(): PaymentProvider {
  const config = useRuntimeConfig();
  provider ??= resolvePaymentProvider(config.payment.provider, config.appEnv, config);
  return provider;
}
