import { z } from "zod";
import { checkoutQuoteRequestSchema } from "./checkout-quote";

/**
 * `POST /api/v1/me/orders`: the quote's inputs again (the server recomputes everything from them) plus
 * the quote's token. The token only proves the shopper saw and confirmed exactly this total; it never
 * carries a price or a total.
 */
export const checkoutOrderRequestSchema = checkoutQuoteRequestSchema.extend({ token: z.string().min(1).max(200) });
export type CheckoutOrderRequest = z.infer<typeof checkoutOrderRequestSchema>;

/**
 * `201` for a new order, `200` for the replay of a used token. An order the bank must be paid for is
 * `pending_payment` and carries the gateway's `redirectUrl`, or `paymentStartFailed` when the provider
 * could not start the payment (the order stays pending and the shopper can try again from the result page).
 */
export interface OrderCreatedResponse {
  orderId: string;
  orderNumber: number;
  status: "pending_payment" | "paid";
  redirectUrl?: string;
  paymentStartFailed?: boolean;
}
