import { z } from "zod";
import { ORDER_STATES, type OrderState } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";
import { adminOrderListQuerySchema, type AdminOrderListItem } from "./admin-orders";

// The Orders Board (admin-orders spec "Board view"): one column per request, shared by the API (Zod at the
// boundary) and the Board components.

/** Cards per column page; Show more asks for the next one. */
export const BOARD_PAGE_SIZE = 20;

/**
 * `GET /api/v1/admin/orders/board`: the column's `state`, the list's search and filters (`q`, `from`, `to`,
 * `flag`) and the `offset` of the first card (0, 20, …).
 */
export const adminOrderBoardQuerySchema = adminListQuerySchema.omit({ page: true }).extend({
  state: z.enum(ORDER_STATES),
  from: adminOrderListQuerySchema.shape.from,
  to: adminOrderListQuerySchema.shape.to,
  flag: adminOrderListQuerySchema.shape.flag,
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type AdminOrderBoardQuery = z.output<typeof adminOrderBoardQuerySchema>;

/** One line to pack (Paid and Processing cards). */
export interface BoardCardLine {
  nameFa: string;
  nameEn: string;
  sizeMl: number;
  quantity: number;
  imageUrl: string | null;
}

/** One Board card: the list row plus what its state shows. */
export interface AdminOrderBoardCard extends AdminOrderListItem {
  /** When the order entered its current state (the latest history row into it; placed time for Pending payment). */
  stateSince: string;
  /** Paid and Processing: up to 3 lines, in the order page's order, and how many lines there are. */
  lines?: BoardCardLine[];
  lineCount?: number;
  /** Processing and Shipped: the active destination (the latest correction, otherwise the checkout snapshot). */
  destination?: { recipientName: string; city: string; /** A province key (`shared/constants/provinces`). */ province: string };
  /** Pending payment: the bank payment deadline; absent for an order with no bank intent. */
  paymentDeadline?: string;
  /** Shipped: the current tracking code, or null without one. */
  trackingCode?: string | null;
  /** Cancelled with a refund to complete, and Refunded. */
  refund?: { method: "wallet" | "bank_transfer" | null; amountToman: number; detailsNeeded: boolean };
}

export interface AdminOrderBoardColumn {
  state: OrderState;
  items: AdminOrderBoardCard[];
  /** Orders in this column matching the search and filters. */
  total: number;
  /** The next page's offset, or null after the last card. */
  nextOffset: number | null;
}
