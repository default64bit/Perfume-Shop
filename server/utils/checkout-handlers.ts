import { createCheckoutHandlers } from "../services/checkout.handlers";
import { placeOrder } from "../services/checkout-order.service";
import { quoteCheckout } from "../services/checkout-quote.service";
import { getPaymentOutcome } from "../services/order-outcome.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";

/** The production wiring of the checkout handlers: real session resolution and database. */
export const checkoutHandlers = createCheckoutHandlers({
  resolveSession: resolveAuthSession,
  checkout: {
    quote: (userId, input) => quoteCheckout({ db: useDb(), userId }, input),
    placeOrder: (userId, input, correlationId) => placeOrder({ db: useDb(), userId, ...(correlationId ? { correlationId } : {}) }, input),
    paymentOutcome: (userId, orderId) => getPaymentOutcome({ db: useDb(), userId, orderId }),
  },
});
