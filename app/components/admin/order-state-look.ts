import { CircleCheck, CircleX, Clock, Hourglass, Package, PackageCheck, Truck, Undo2 } from "@lucide/vue";
import type { Component } from "vue";
import type { OrderState } from "~~/shared/constants/database-enums";

// Each order state's look (admin-orders spec "Status badges"): a lucide icon and the admin-scoped status colours.
// Shared by the state badge and the Board's column headers. Whole class names, so the Tailwind scanner sees each one.
export const ORDER_STATE_LOOK: Record<OrderState, { icon: Component; tone: string; text: string; key: string }> = {
  pending_payment: { icon: Clock, tone: "bg-status-pending text-status-pending-foreground", text: "text-status-pending-foreground", key: "pendingPayment" },
  paid: { icon: CircleCheck, tone: "bg-status-paid text-status-paid-foreground", text: "text-status-paid-foreground", key: "paid" },
  processing: { icon: Package, tone: "bg-status-processing text-status-processing-foreground", text: "text-status-processing-foreground", key: "processing" },
  shipped: { icon: Truck, tone: "bg-status-shipped text-status-shipped-foreground", text: "text-status-shipped-foreground", key: "shipped" },
  delivered: { icon: PackageCheck, tone: "bg-status-delivered text-status-delivered-foreground", text: "text-status-delivered-foreground", key: "delivered" },
  cancelled: { icon: CircleX, tone: "bg-status-cancelled text-status-cancelled-foreground", text: "text-status-cancelled-foreground", key: "cancelled" },
  expired: { icon: Hourglass, tone: "bg-status-expired text-status-expired-foreground", text: "text-status-expired-foreground", key: "expired" },
  refunded: { icon: Undo2, tone: "bg-status-refunded text-status-refunded-foreground", text: "text-status-refunded-foreground", key: "refunded" },
};
