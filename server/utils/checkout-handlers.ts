import { createCheckoutHandlers } from "../services/checkout.handlers";
import { placeOrder } from "../services/checkout-order.service";
import { quoteCheckout } from "../services/checkout-quote.service";
import { getPaymentOutcome } from "../services/order-outcome.service";
import { cancelPendingOrder, continueOrderPayment } from "../services/order-payment.service";
import type { RedirectDeps } from "../services/payment-redirect.service";
import { maxRedirectsFor, usePaymentLimits, usePaymentProvider } from "./payments";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";

/** The provider and the server-owned callback URL (from the site URL, never a request Host); throws when no provider can be built. */
function payment(providerName?: string): RedirectDeps {
  const provider = usePaymentProvider(providerName);
  const siteUrl = useRuntimeConfig().public.siteUrl.replace(/\/+$/, "");
  return { provider, callbackUrl: `${siteUrl}/api/v1/payments/callback/${provider.name}`, now: () => new Date() };
}

/** The production wiring of the checkout handlers: real session resolution and database. */
export const checkoutHandlers = createCheckoutHandlers({
  resolveSession: resolveAuthSession,
  checkout: {
    quote: (userId, input) => quoteCheckout({ db: useDb(), userId, gatewayLimits: usePaymentLimits() }, input),
    placeOrder: (userId, input, correlationId) => placeOrder({ db: useDb(), userId, payment, gatewayLimits: usePaymentLimits(), ...(correlationId ? { correlationId } : {}) }, input),
    paymentOutcome: (userId, orderId) => getPaymentOutcome({ db: useDb(), userId, orderId, maxRedirects: maxRedirectsFor }),
    continuePayment: (userId, orderId) => continueOrderPayment({ db: useDb(), userId, orderId, payment }),
    cancelOrder: (userId, orderId, correlationId) => cancelPendingOrder({ db: useDb(), userId, orderId, ...(correlationId ? { correlationId } : {}) }),
  },
});
