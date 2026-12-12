import { resolvePaymentProvider } from "../payments";
import type { PaymentProvider } from "../payments/types";

/** With no name, select the active gateway. With a name, resolve that gateway's own configuration. */
export function usePaymentProvider(name?: string): PaymentProvider {
  const config = useRuntimeConfig();
  return resolvePaymentProvider(name ?? config.payment.provider, config.appEnv, config);
}
