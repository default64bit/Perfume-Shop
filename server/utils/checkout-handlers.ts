import { createCheckoutHandlers } from "../services/checkout.handlers";
import { quoteCheckout } from "../services/checkout-quote.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";

/** The production wiring of the checkout handlers: real session resolution and database. */
export const checkoutHandlers = createCheckoutHandlers({
  resolveSession: resolveAuthSession,
  checkout: {
    quote: (userId, input) => quoteCheckout({ db: useDb(), userId }, input),
  },
});
