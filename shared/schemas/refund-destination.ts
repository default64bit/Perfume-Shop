import { z } from "zod";
import { parseRefundDestination, type DestinationKind } from "../utils/refund-destination";

/**
 * `PUT /api/v1/me/orders/{id}/refund-destination`: a card or IBAN and the holder's name, checked and cleaned
 * with the shared rules (`value` comes out as plain digits, or `IR` + 24 digits). Failure messages are the
 * check's stable codes under the field that failed; a stray key (a CVV, a PIN, an expiry) is refused.
 */
export const refundDestinationBodySchema = z
  .object({ kind: z.unknown(), value: z.unknown(), holderName: z.unknown() })
  .strict()
  .transform((body, ctx): { kind: DestinationKind; value: string; holderName: string } => {
    const parsed = parseRefundDestination(body);
    if (parsed.ok) return { kind: parsed.kind, value: parsed.value, holderName: parsed.holderName };
    for (const [field, message] of Object.entries(parsed.errors)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
    return z.NEVER;
  });
export type RefundDestinationBody = z.output<typeof refundDestinationBodySchema>;

/** What the shopper gets back: that details exist and when, never the value. */
export interface RefundDestinationAck {
  kind: DestinationKind;
  addedAt: string;
}
