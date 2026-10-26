import { z } from "zod";
import { ORDER_STATES, type OrderState } from "../constants/database-enums";

// The admin Refund panel (refunds spec): the method an admin chooses on a refund-pending order and the
// panel's read model on the order detail.

export const REFUND_METHODS = ["wallet", "bank_transfer"] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

/** `POST /api/v1/admin/orders/{id}/refund`: the method and the state the admin saw; nothing else (the amount is the payable total, never a client value). */
export const refundBodySchema = z.object({ method: z.enum(REFUND_METHODS), expectedState: z.enum(ORDER_STATES) }).strict();
export type RefundBody = z.output<typeof refundBodySchema>;

export interface RefundResult {
  orderId: string;
  state: OrderState;
  refund: { id: string; method: RefundMethod; amountToman: number; completed: boolean };
}

/**
 * Where a refund stands: not chosen yet, a bank transfer waiting for the shopper's details, details added
 * (the admin can transfer), or done.
 */
export type RefundStatus = "choose" | "awaiting_details" | "details_added" | "completed";

/** The Refund panel's data; null on an order that is not (and never was) refund-pending. */
export interface AdminOrderRefund {
  status: RefundStatus;
  method: RefundMethod | null;
  /** The whole payable total: a refund is never split or partial. */
  amountToman: number;
  /** The viewer holds `issue-refunds`, did not buy the order and the refund is not complete. */
  canIssue: boolean;
  /** The viewer could issue refunds but bought the order, so another admin must. */
  ownOrder: boolean;
  /** The purchaser's account is disabled: the panel warns, a wallet refund stays allowed. */
  purchaserDisabled: boolean;
  completedAt: string | null;
  /** When the method was chosen (a transfer cannot be dated before it). */
  chosenAt: string | null;
  /** What the shopper supplied, never the value itself. */
  destination: { kind: "card" | "iban"; addedAt: string } | null;
  /** A recorded bank transfer. */
  reference: string | null;
  transferredOn: string | null;
  /** The viewer holds `view-refund-destinations` (the Reveal button). */
  canReveal: boolean;
  /** A bank refund with no destination yet can still go to the wallet. */
  canSwitchToWallet: boolean;
  /** Details exist, so the transfer can be recorded. */
  canRecordTransfer: boolean;
}

export const EXTERNAL_REFERENCE_MAX = 100;

/** `POST .../refund/complete`: the bank's reference (1 to 100 characters) and the day the transfer was made (a Gregorian `YYYY-MM-DD`, Tehran). The amount is the payable total and is not sent. */
export const recordTransferBodySchema = z
  .object({
    externalReference: z
      .string({ required_error: "required", invalid_type_error: "invalid" })
      .transform((value) => value.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(1, "required").max(EXTERNAL_REFERENCE_MAX, "too_long")),
    transferredOn: z
      .string({ required_error: "required", invalid_type_error: "invalid" })
      .regex(/^\d{4}-\d{2}-\d{2}$/, "invalid")
      .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), "invalid"),
  })
  .strict();
export type RecordTransferBody = z.output<typeof recordTransferBodySchema>;

/** The decrypted destination an admin reveals; never cached, never logged. */
export interface RevealedDestination {
  kind: "card" | "iban";
  value: string;
  holderName: string;
}
