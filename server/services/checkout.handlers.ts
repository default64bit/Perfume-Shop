import { defineEventHandler, setResponseHeader, type H3Event } from "h3";
import { checkoutQuoteRequestSchema, type CheckoutQuote, type CheckoutQuoteRequest } from "../../shared/schemas/checkout-quote";
import { parseBody } from "../utils/parse-body";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface CheckoutHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  checkout: {
    quote: (userId: string, input: CheckoutQuoteRequest) => Promise<CheckoutQuote>;
  };
}

/**
 * The shopper's checkout endpoints (checkout spec "API contract"). A caller without a valid session
 * gets 401 before anything is read; the owner is always the session's user; the body is validated
 * strictly (a client-sent price or total is an unknown key); every answer is `private, no-store`.
 * Origin CSRF for the writes is applied by the `/api/v1` middleware.
 */
export function createCheckoutHandlers({ resolveSession, checkout }: CheckoutHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };
  return {
    quote: defineEventHandler(async (event): Promise<CheckoutQuote> => {
      const { userId } = await user(event);
      return checkout.quote(userId, await parseBody(event, checkoutQuoteRequestSchema));
    }),
  };
}
