import { z } from "zod";
import { ORDER_STATES, type OrderState } from "../constants/database-enums";

/** Orders per batch of the profile list (profile spec "Orders list"). */
export const ORDER_LIST_PAGE_SIZE = 10;
/** Line tiles on a list card; the rest read "+N more items". */
export const ORDER_CARD_TILES = 3;

/**
 * One payment label per order, shared by the list and the dialog (profile spec "Orders list"): what the
 * shopper's money is doing, derived on the server from the order, its payment and its refund.
 */
export const PAYMENT_LABELS = ["awaiting_payment", "under_review", "paid", "not_paid", "refund_pending", "refund_details_needed", "refunded"] as const;
export type PaymentLabel = (typeof PAYMENT_LABELS)[number];

/** `GET /api/v1/me/orders?state=&cursor=`: both optional; an unknown state is refused here and read as All by the page. */
export const profileOrdersQuerySchema = z.object({
  state: z.enum(ORDER_STATES).optional(),
  cursor: z
    .string()
    .max(1024)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
});

export interface OrderLine {
  perfumeNameFa: string;
  perfumeNameEn: string;
  sizeMl: number;
  quantity: number;
  /** What the shopper paid for the line (after a Promotion). */
  lineSubtotalToman: number;
  /** The line at list prices. Equal to `lineSubtotalToman` when no Promotion applied. */
  listSubtotalToman: number;
  /** The percentage of the Promotion that applied when the order was placed, else null. */
  promotionPercentage: number | null;
  /** The snapshot photo, or null (the dialog then shows its fixed "Image unavailable" placeholder). */
  imageUrl: string | null;
}

export interface OrderListItem {
  id: string;
  orderNumber: number;
  state: OrderState;
  createdAt: string;
  paymentLabel: PaymentLabel;
  payableTotalToman: number;
  /** The payment deadline of a pending order whose payment is still open. */
  payBy: string | null;
  /** The first three lines; no brand. */
  items: OrderLine[];
  moreItems: number;
}

/** `GET /api/v1/me/orders/counts`: all of the shopper's orders and how many are in each state (a state with none is 0). */
export interface OrderCountsResponse {
  total: number;
  byState: Record<OrderState, number>;
}

export interface OrderListResponse {
  items: OrderListItem[];
  nextCursor: string | null;
}

export type OrderTransaction =
  /** Wallet funds set aside for a pending order. */
  | { kind: "hold"; amountToman: number }
  /** The bank part of a pending order. */
  | { kind: "bank_pending"; amountToman: number; underReview: boolean }
  | { kind: "wallet_paid"; amountToman: number }
  | { kind: "bank_paid"; amountToman: number; reference: string | null }
  /** A full refund: `completedAt` null while it is still pending. */
  | { kind: "refund"; method: "wallet" | "bank_transfer" | null; amountToman: number; completedAt: string | null; reference: string | null }
  /** A manual return of money the bank took for an order that had ended. */
  | { kind: "return"; amountToman: number; at: string; reference: string | null };

export const STATUS_DATE_KEYS = ["placed", "paid", "shipped", "delivered", "cancelled", "refunded", "expired"] as const;
export type StatusDateKey = (typeof STATUS_DATE_KEYS)[number];

export interface OrderDetail {
  id: string;
  orderNumber: number;
  state: OrderState;
  createdAt: string;
  paymentLabel: PaymentLabel;
  payBy: string | null;
  items: OrderLine[];
  purchaser: { givenName: string; familyName: string; phone: string; telephone: string | null };
  delivery: {
    recipientGivenName: string | null;
    recipientFamilyName: string | null;
    recipientPhone: string;
    province: string;
    city: string;
    postalCode: string;
    addressText: string;
    /** When the shop corrected the destination before shipment, else null. */
    correctedAt: string | null;
  };
  giftWrap: boolean;
  tracking: { code: string; url: string | null } | null;
  summary: {
    /** Merchandise after Promotions: what the order's discount code and delivery were worked out from. */
    merchandiseToman: number;
    /** Merchandise at list prices, and what Promotions took off it (0 when none applied). */
    listToman: number;
    promotionsToman: number;
    discount: { code: string; toman: number } | null;
    giftWrapToman: number | null;
    deliveryToman: number;
    deliveryFree: boolean;
    totalToman: number;
  };
  transactions: OrderTransaction[];
  dates: { key: StatusDateKey; at: string }[];
  /** The open or latest cancellation request, with how many the order has had. */
  cancellationRequest: { status: "pending" | "approved" | "rejected"; requestedAt: string; rejectionReason: string | null; count: number } | null;
  /** The refund details the shopper supplied: the kind and when, never the value. */
  refundDetails: { kind: "card" | "iban"; addedAt: string } | null;
  /**
   * An ended order whose payment the bank kept and the shop confirmed (a reconciliation case that asked for return
   * details): the amount the shop will return and what the shopper supplied, never the value.
   */
  returnDetails: { amountToman: number; destination: { kind: "card" | "iban"; addedAt: string } | null } | null;
  flags: {
    canContinue: boolean;
    canCancel: boolean;
    canRequestCancellation: boolean;
    needsRefundDestination: boolean;
    canChangeRefundDestination: boolean;
    /** The shop asked for return details and none were added yet (Add return details). */
    needsReturnDestination: boolean;
    canChangeReturnDestination: boolean;
  };
}
