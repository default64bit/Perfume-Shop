import type { AdminOrderDetail } from "../schemas/admin-order-detail";

export type NextStepKey = "paid" | "processing" | "shipped" | "delivered" | "pendingPayment" | "pendingOverdue" | "refundPending" | "requestWaiting" | "done";

export type PrimaryAction = "startProcessing" | "markShipped" | "markDelivered";

export interface NextStep {
  key: NextStepKey;
  /** The primary transition for this state, even while it is disabled; null when the state has none. */
  primary: PrimaryAction | null;
}

const PRIMARY: Partial<Record<AdminOrderDetail["state"], PrimaryAction>> = { paid: "startProcessing", processing: "markShipped", shipped: "markDelivered" };

/**
 * What the Next step card says and which transition it offers (admin-orders spec "Order detail layout"). A pending
 * cancellation request on a paid or processing order replaces the line: it has to be decided first, and the
 * primary button stays visible but disabled.
 */
export function nextStep(order: Pick<AdminOrderDetail, "state" | "flags" | "cancellationRequest" | "payment">): NextStep {
  const primary = PRIMARY[order.state] ?? null;
  if (order.cancellationRequest && (order.state === "paid" || order.state === "processing")) return { key: "requestWaiting", primary };
  switch (order.state) {
    case "paid":
    case "processing":
    case "shipped":
    case "delivered":
      return { key: order.state, primary };
    case "pending_payment":
      return { key: order.payment.bank?.deadlinePassed ? "pendingOverdue" : "pendingPayment", primary: null };
    case "cancelled":
      return { key: order.flags.includes("refund-pending") ? "refundPending" : "done", primary: null };
    default:
      return { key: "done", primary: null };
  }
}
