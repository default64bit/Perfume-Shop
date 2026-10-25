import { z } from "zod";
import { checkoutQuoteRequestSchema } from "./checkout-quote";

/**
 * `POST /api/v1/me/orders`: the quote's inputs again (the server recomputes everything from them) plus
 * the quote's token. The token only proves the shopper saw and confirmed exactly this total; it never
 * carries a price or a total.
 */
export const checkoutOrderRequestSchema = checkoutQuoteRequestSchema.extend({ token: z.string().min(1).max(200) });
export type CheckoutOrderRequest = z.infer<typeof checkoutOrderRequestSchema>;

/** `201` for a new order, `200` for the replay of a used token. */
export interface OrderCreatedResponse {
  orderId: string;
  orderNumber: number;
  status: "pending_payment" | "paid";
}
