import { z } from "zod";
import type { OrderState } from "../constants/database-enums";
import type { AdminOrderRefund } from "./admin-refunds";
import { parseTrackingCode } from "../utils/tracking-code";
import { personNameSchema } from "./account";
import { addressFieldSchemas } from "./address";
import type { OrderRowFlag } from "./admin-orders";

// The admin order detail (admin-orders spec "Order detail layout", "Fulfillment actions", "Pre-shipment
// delivery correction"): the read model the page renders and the bodies of its three mutations.

/** The states an admin moves an order into from the detail page; cancelling is not one of them (no admin cancel). */
export const FULFILLMENT_TARGETS = ["processing", "shipped", "delivered"] as const;
export type FulfillmentTarget = (typeof FULFILLMENT_TARGETS)[number];

/** A tracking code as the API takes it: trimmed text, blank meaning none; a malformed one is `invalid_tracking_code`. */
const trackingCodeField = z
  .string({ invalid_type_error: "invalid" })
  .transform((value, ctx) => {
    const parsed = parseTrackingCode(value);
    if (!parsed.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.error });
      return z.NEVER;
    }
    return parsed.code;
  });

/** `POST .../transitions`: the target state, the state the admin saw (a mismatch is `409 invalid_transition`), and an optional code for `shipped`. */
export const orderTransitionBodySchema = z
  .object({
    to: z.enum(FULFILLMENT_TARGETS),
    expectedState: z.enum(["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "expired", "refunded"]),
    trackingCode: trackingCodeField.nullish().transform((value) => value ?? null),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.to !== "shipped" && body.trackingCode) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["trackingCode"], message: "only_when_shipping" });
  });
export type OrderTransitionBody = z.output<typeof orderTransitionBodySchema>;

/** `PUT .../tracking`: the new code, or null (or blank) to remove it. */
export const orderTrackingBodySchema = z.object({ trackingCode: trackingCodeField.nullable() }).strict();
export type OrderTrackingBody = z.output<typeof orderTrackingBodySchema>;

export const CORRECTION_REASON_MIN = 3;
export const CORRECTION_REASON_MAX = 500;

/** `POST .../delivery-corrections`: the full corrected destination and the internal reason (never shown to the shopper). */
export const deliveryCorrectionBodySchema = z
  .object({
    recipientGivenName: personNameSchema,
    recipientFamilyName: personNameSchema,
    ...addressFieldSchemas,
    reason: z
      .string({ required_error: "required", invalid_type_error: "invalid" })
      .trim()
      .min(CORRECTION_REASON_MIN, "too_short")
      .max(CORRECTION_REASON_MAX, "too_long"),
  })
  .strict();
export type DeliveryCorrectionBody = z.output<typeof deliveryCorrectionBodySchema>;

export interface AdminOrderLine {
  perfumeNameFa: string;
  perfumeNameEn: string;
  sizeMl: number;
  quantity: number;
  unitPriceToman: number;
  lineSubtotalToman: number;
  /** Null when the snapshotted image cannot be shown; the page draws the fixed placeholder. */
  imageUrl: string | null;
}

export interface AdminOrderDestination {
  recipientGivenName: string | null;
  recipientFamilyName: string | null;
  recipientPhone: string;
  province: string;
  city: string;
  postalCode: string;
  addressText: string;
}

export interface AdminOrderCorrection {
  id: string;
  at: string;
  byName: string | null;
  reason: string;
  destination: AdminOrderDestination;
}

export interface AdminOrderAttempt {
  id: string;
  sequence: number;
  status: string;
  at: string;
  providerReference: string | null;
}

export type TimelineKind =
  | "state_changed"
  | "payment_redirected"
  | "payment_failed"
  | "payment_succeeded"
  | "payment_superseded"
  | "cancellation_requested"
  | "cancellation_approved"
  | "cancellation_rejected"
  | "delivery_corrected"
  | "tracking_updated"
  | "refund_details_added"
  | "refund_recorded"
  | "reconciliation_opened"
  | "reconciliation_resolved";

export interface TimelineEntry {
  id: string;
  at: string;
  kind: TimelineKind;
  /** Who did it: the shopper, an admin (named when the account has a name) or the system. */
  actor: { kind: "shopper" | "admin" | "system"; name: string | null };
  /** `state_changed`: the state moved to. */
  state?: OrderState;
  /** The free-text reason or code that came with the event (state change reason, rejection reason, correction reason, case reason). */
  reason?: string | null;
  /** `tracking_updated`: the code after the edit (null when removed). */
  trackingCode?: string | null;
  amountToman?: number;
  reference?: string | null;
}

export interface AdminOrderAllowedActions {
  startProcessing: boolean;
  markShipped: boolean;
  markDelivered: boolean;
  editTracking: boolean;
  correctDelivery: boolean;
}

/** One cancellation request of the order, as the request panel lists it. */
export interface AdminOrderRequest {
  id: string;
  status: "pending" | "approved" | "rejected";
  reason: string;
  note: string | null;
  requestedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  rejectionReason: string | null;
}

/** One payment reconciliation case on the order's payment. */
export interface AdminOrderCase {
  id: string;
  reason: string;
  status: "open" | "resolved";
  expectedAmountToman: number;
  openedAt: string;
  resolution: string | null;
}

export interface AdminOrderDetail {
  id: string;
  orderNumber: number;
  state: OrderState;
  createdAt: string;
  paidAt: string | null;
  flags: OrderRowFlag[];
  giftWrap: { selected: boolean; feeToman: number };
  customer: { userId: string; givenName: string; familyName: string; phone: string; telephone: string | null; disabled: boolean };
  items: AdminOrderLine[];
  delivery: { original: AdminOrderDestination; active: AdminOrderDestination; corrections: AdminOrderCorrection[] };
  summary: {
    merchandiseToman: number;
    discount: { code: string; percentage: number; toman: number } | null;
    giftWrapToman: number | null;
    delivery: { chargeToman: number; free: boolean; thresholdToman: number };
    totalToman: number;
  };
  payment: {
    wallet: { status: "held" | "debited" | "released"; amountToman: number } | null;
    bank: { amountToman: number; deadlineAt: string; deadlinePassed: boolean; redirectsUsed: number; redirectLimit: number; attempts: AdminOrderAttempt[] } | null;
    discountReservation: "reserved" | "consumed" | "released" | null;
  };
  tracking: { code: string; url: string | null } | null;
  /** The open cancellation request, which blocks Start processing and Mark shipped. */
  cancellationRequest: { id: string; reason: string; note: string | null; requestedAt: string } | null;
  /** The Refund panel; null unless the order is refund-pending or has a refund. */
  refund: AdminOrderRefund | null;
  /** The payment's reconciliation cases (the Reconciliation panel); empty when the payment never needed one. */
  reconciliation: AdminOrderCase[];
  /** The viewer holds `view-payment-reconciliation`, so each case links to its Sheet. */
  canOpenReconciliation: boolean;
  /** Every request of the order, newest first. */
  cancellationRequests: AdminOrderRequest[];
  /** Whether this admin may approve or reject the pending request; `ownOrder` when only because they bought the order. */
  review: { canDecide: boolean; ownOrder: boolean };
  timeline: TimelineEntry[];
  /** True when the viewer holds `manage-order-fulfillment`; without it the page shows only Print and a note. */
  canFulfill: boolean;
  allowedActions: AdminOrderAllowedActions;
}
