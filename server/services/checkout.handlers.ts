import { defineEventHandler, getRouterParams, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { z } from "zod";
import { checkoutOrderRequestSchema, type CheckoutOrderRequest, type OrderCreatedResponse } from "../../shared/schemas/checkout-order";
import type { PaymentOutcomeResponse } from "../../shared/schemas/payment-outcome";
import { checkoutQuoteRequestSchema, type CheckoutQuote, type CheckoutQuoteRequest } from "../../shared/schemas/checkout-quote";
import { DomainError } from "../utils/domain-errors";
import { parseBody } from "../utils/parse-body";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface CheckoutHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  checkout: {
    quote: (userId: string, input: CheckoutQuoteRequest) => Promise<CheckoutQuote>;
    placeOrder: (userId: string, input: CheckoutOrderRequest, correlationId?: string) => Promise<{ replay: boolean; order: OrderCreatedResponse }>;
    paymentOutcome: (userId: string, orderId: string) => Promise<PaymentOutcomeResponse>;
    continuePayment: (userId: string, orderId: string) => Promise<{ redirectUrl: string }>;
    cancelOrder: (userId: string, orderId: string, correlationId?: string) => Promise<void>;
  };
}

/**
 * The shopper's checkout endpoints (checkout spec "API contract"). A caller without a valid session
 * gets 401 before anything is read; the owner is always the session's user; the body is validated
 * strictly (a client-sent price or total is an unknown key); every answer is `private, no-store`.
 * Origin CSRF for the writes is applied by the `/api/v1` middleware.
 */
const idSchema = z.string().uuid();

export function createCheckoutHandlers({ resolveSession, checkout }: CheckoutHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };
  const orderId = (event: H3Event) => {
    const id = idSchema.safeParse(getRouterParams(event).id);
    if (!id.success) throw new DomainError(404, "Not Found", "order_not_found");
    return id.data;
  };
  return {
    quote: defineEventHandler(async (event): Promise<CheckoutQuote> => {
      const { userId } = await user(event);
      return checkout.quote(userId, await parseBody(event, checkoutQuoteRequestSchema));
    }),
    /** `201` for a new order, `200` for the replay of a used token. */
    placeOrder: defineEventHandler(async (event): Promise<OrderCreatedResponse> => {
      const { userId } = await user(event);
      const requestId = typeof event.context.requestId === "string" ? event.context.requestId : undefined;
      const { replay, order } = await checkout.placeOrder(userId, await parseBody(event, checkoutOrderRequestSchema), requestId);
      setResponseStatus(event, replay ? 200 : 201);
      return order;
    }),
    /** Another shopper's order, and anything that is not an order id, is `404`. */
    paymentOutcome: defineEventHandler(async (event): Promise<PaymentOutcomeResponse> => {
      const { userId } = await user(event);
      return checkout.paymentOutcome(userId, orderId(event));
    }),
    /** Another redirect for the owner's pending order; another shopper's order is `404`. */
    continuePayment: defineEventHandler(async (event): Promise<{ redirectUrl: string }> => {
      const { userId } = await user(event);
      return checkout.continuePayment(userId, orderId(event));
    }),
    /** The owner cancels a pending order; another shopper's order is `404`, one that cannot be cancelled `409`. */
    cancelOrder: defineEventHandler(async (event): Promise<{ status: "cancelled" }> => {
      const { userId } = await user(event);
      const requestId = typeof event.context.requestId === "string" ? event.context.requestId : undefined;
      await checkout.cancelOrder(userId, orderId(event), requestId);
      return { status: "cancelled" };
    }),
  };
}
