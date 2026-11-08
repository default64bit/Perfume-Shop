// PROTOTYPE (throwaway, branch prototype/admin-orders-board): in-memory orders for the Board view.
// Nothing here talks to the server; drops only mutate this list.
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderListItem, OrderRowFlag } from "~~/shared/schemas/admin-orders";

export const BOARD_STATES: OrderState[] = ["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "expired", "refunded"];

/** The one admin edge out of each state (admin-orders spec "Fulfillment actions"). */
export const NEXT_STATE: Partial<Record<OrderState, OrderState>> = { paid: "processing", processing: "shipped", shipped: "delivered" };

/** Work-queue columns read oldest first; the rest newest first. */
export const OLDEST_FIRST: OrderState[] = ["paid", "processing"];

const NAMES = ["سارا احمدی", "Reza Karimi", "مریم حسینی", "علی رضایی", "Neda Moradi", "حسین نوری", "زهرا کاظمی", "Amir Jafari", "فاطمه صادقی", "محمد کریمی", "Leila Ebrahimi", "پویا شریفی"];
const COUNTS: Record<OrderState, number> = { pending_payment: 6, paid: 9, processing: 5, shipped: 7, delivered: 46, cancelled: 4, expired: 8, refunded: 3 };

let seed = 7;
const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
const pick = <T,>(items: readonly T[]) => items[Math.floor(rand() * items.length)]!;

function flagsFor(state: OrderState): OrderRowFlag[] {
  const flags: OrderRowFlag[] = [];
  if ((state === "paid" || state === "processing") && rand() < 0.25) flags.push("cancellation-requested");
  if (state === "pending_payment" && rand() < 0.3) flags.push("payment-under-review");
  if (state === "cancelled" && rand() < 0.6) flags.push("refund-pending");
  if ((state === "paid" || state === "processing") && rand() < 0.2) flags.push("delivery-corrected");
  if (rand() < 0.3) flags.push("gift-wrap");
  return flags;
}

export function makeMockOrders(): AdminOrderListItem[] {
  seed = 7;
  const orders: AdminOrderListItem[] = [];
  let number = 100001;
  const now = Date.now();
  for (const state of BOARD_STATES) {
    for (let i = 0; i < COUNTS[state]; i++) {
      const sources = state === "pending_payment" || state === "expired" ? [] : pick([["wallet"], ["bank"], ["wallet", "bank"]] as const);
      orders.push({
        id: `proto-${number}`,
        orderNumber: number++,
        createdAt: new Date(now - Math.floor(rand() * 20 * 24 * 3600 * 1000)).toISOString(),
        purchaserName: pick(NAMES),
        purchaserPhone: `+98912${String(1000000 + Math.floor(rand() * 8999999))}`,
        purchaserDisabled: rand() < 0.05,
        itemCount: 1 + Math.floor(rand() * 5),
        payableTotalToman: (8 + Math.floor(rand() * 90)) * 100000,
        paymentSources: [...sources],
        state,
        flags: flagsFor(state),
      });
    }
  }
  return orders;
}
