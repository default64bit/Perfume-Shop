import { z } from "zod";
import { ORDER_STATES, type OrderState } from "../constants/database-enums";
import { adminListQuerySchema } from "./admin-list";

// Shared by the admin orders API (Zod at the boundary) and the Orders page (admin-orders spec).

export const ORDER_LIST_TABS = ["needs-action", "all"] as const;
export type OrderListTab = (typeof ORDER_LIST_TABS)[number];

export const ORDER_LIST_SORTS = ["oldest"] as const;
export type OrderListSort = (typeof ORDER_LIST_SORTS)[number];

/** The Flag filter's choices; "refund-pending" covers a row's `refund-pending` and `refund-details-needed`. */
export const ORDER_FILTER_FLAGS = ["cancellation-requested", "payment-under-review", "refund-pending", "delivery-corrected", "gift-wrap"] as const;
export type OrderFilterFlag = (typeof ORDER_FILTER_FLAGS)[number];

/** The flags a row can carry, in the order the column shows them. */
export const ORDER_ROW_FLAGS = ["cancellation-requested", "payment-under-review", "refund-pending", "refund-details-needed", "delivery-corrected", "gift-wrap"] as const;
export type OrderRowFlag = (typeof ORDER_ROW_FLAGS)[number];

const dayText = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "invalid")
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), "invalid");

/**
 * `GET /api/v1/admin/orders`: the tab (default `needs-action`), the `state` select (the All tab only),
 * the one search box `q`, `from` and `to` (Gregorian `YYYY-MM-DD` days in Asia/Tehran), the `flag` and the page.
 */
export const adminOrderListQuerySchema = adminListQuerySchema.extend({
  tab: z.enum(ORDER_LIST_TABS).default("needs-action"),
  state: z.enum(ORDER_STATES).optional(),
  from: dayText.optional(),
  to: dayText.optional(),
  flag: z.enum(ORDER_FILTER_FLAGS).optional(),
  /** `oldest` lists the All tab oldest first (the Dashboard links to it); omitted, All is newest first. */
  sort: z.enum(ORDER_LIST_SORTS).optional(),
});
export type AdminOrderListQuery = z.output<typeof adminOrderListQuerySchema>;

export type OrderPaymentSource = "wallet" | "bank";

/** One row of the Orders table. */
export interface AdminOrderListItem {
  id: string;
  orderNumber: number;
  createdAt: string;
  purchaserName: string;
  /** The purchaser's phone as snapshotted on the order (E.164). */
  purchaserPhone: string;
  purchaserDisabled: boolean;
  /** Total quantity over the lines. */
  itemCount: number;
  payableTotalToman: number;
  /** What paid the order: none while unpaid, one or both. */
  paymentSources: OrderPaymentSource[];
  state: OrderState;
  flags: OrderRowFlag[];
}

export interface AdminOrderList {
  items: AdminOrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** Every order that needs action, whatever the tab, search or filter: the tab and the nav badge show it. */
  needsActionCount: number;
}
