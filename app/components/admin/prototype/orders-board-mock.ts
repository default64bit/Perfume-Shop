// PROTOTYPE (throwaway, branch prototype/admin-orders-board): in-memory orders for the Board view.
// Nothing here talks to the server; drops only mutate this list. Each card carries the extra facts a
// real Board endpoint would need per state (lines, destination city, deadline, tracking, refund).
import type { OrderState } from "~~/shared/constants/database-enums";
import type { AdminOrderListItem, OrderRowFlag } from "~~/shared/schemas/admin-orders";

export const BOARD_STATES: OrderState[] = ["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "expired", "refunded"];

/** The one admin edge out of each state (admin-orders spec "Fulfillment actions"). */
export const NEXT_STATE: Partial<Record<OrderState, OrderState>> = { paid: "processing", processing: "shipped", shipped: "delivered" };

/** Work-queue columns read oldest first; the rest newest first. */
export const OLDEST_FIRST: OrderState[] = ["paid", "processing"];

export interface BoardLine {
  name: string;
  sizeMl: number;
  quantity: number;
  image: string | null;
}

export interface BoardOrder extends AdminOrderListItem {
  lines: BoardLine[];
  recipientName: string;
  city: string;
  province: string;
  /** When the order entered its current state. */
  stateSince: string;
  paymentDeadline?: string;
  trackingCode?: string | null;
  refundMethod?: "wallet" | "bank";
}

const IMAGE = "http://127.0.0.1:19000/perfume-public/images/5ed319e3-c110-48d4-9585-d72f2b86e81a.webp";
const PERFUMES = [
  { name: "Bleu Nuit", image: IMAGE },
  { name: "Oud Royal", image: null },
  { name: "Rose Absolu", image: IMAGE },
  { name: "Santal Noir", image: null },
  { name: "Citrus Vetiver", image: IMAGE },
  { name: "Ambre Doré", image: null },
  { name: "Iris Poudré", image: IMAGE },
];
const NAMES = ["سارا احمدی", "Reza Karimi", "مریم حسینی", "علی رضایی", "Neda Moradi", "حسین نوری", "زهرا کاظمی", "Amir Jafari", "فاطمه صادقی", "محمد کریمی", "Leila Ebrahimi", "پویا شریفی"];
const PLACES = [
  ["تهران", "تهران"],
  ["شیراز", "فارس"],
  ["اصفهان", "اصفهان"],
  ["مشهد", "خراسان رضوی"],
  ["تبریز", "آذربایجان شرقی"],
  ["رشت", "گیلان"],
  ["کرج", "البرز"],
] as const;
const COUNTS: Record<OrderState, number> = { pending_payment: 6, paid: 9, processing: 5, shipped: 7, delivered: 46, cancelled: 4, expired: 8, refunded: 3 };

let seed = 7;
const rand = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
const pick = <T,>(items: readonly T[]) => items[Math.floor(rand() * items.length)]!;

function flagsFor(state: OrderState): OrderRowFlag[] {
  const flags: OrderRowFlag[] = [];
  if ((state === "paid" || state === "processing") && rand() < 0.25) flags.push("cancellation-requested");
  if (state === "pending_payment" && rand() < 0.3) flags.push("payment-under-review");
  if (state === "cancelled") {
    const r = rand();
    if (r < 0.45) flags.push("refund-pending");
    else if (r < 0.7) flags.push("refund-details-needed");
  }
  if ((state === "paid" || state === "processing") && rand() < 0.2) flags.push("delivery-corrected");
  if (state !== "expired" && state !== "pending_payment" && rand() < 0.3) flags.push("gift-wrap");
  return flags;
}

export function makeMockOrders(): BoardOrder[] {
  seed = 7;
  const orders: BoardOrder[] = [];
  let number = 100001;
  const now = Date.now();
  const H = 3600 * 1000;
  for (const state of BOARD_STATES) {
    for (let i = 0; i < COUNTS[state]; i++) {
      const sources = state === "pending_payment" || state === "expired" ? [] : pick([["wallet"], ["bank"], ["wallet", "bank"]] as const);
      const lineCount = 1 + Math.floor(rand() * 4);
      const lines: BoardLine[] = Array.from({ length: lineCount }, () => {
        const perfume = pick(PERFUMES);
        return { name: perfume.name, image: perfume.image, sizeMl: pick([30, 50, 100]), quantity: 1 + Math.floor(rand() * 2) };
      });
      const [city, province] = pick(PLACES);
      const sinceHours = state === "pending_payment" ? rand() * 0.4 : rand() * (state === "paid" ? 30 : state === "processing" ? 70 : 200);
      const createdAt = new Date(now - sinceHours * H - rand() * 2 * H).toISOString();
      const name = pick(NAMES);
      const order: BoardOrder = {
        id: `proto-${number}`,
        orderNumber: number++,
        createdAt,
        purchaserName: name,
        purchaserPhone: `+98912${String(1000000 + Math.floor(rand() * 8999999))}`,
        purchaserDisabled: rand() < 0.05,
        itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
        payableTotalToman: (8 + Math.floor(rand() * 90)) * 100000,
        paymentSources: [...sources],
        state,
        flags: flagsFor(state),
        lines,
        recipientName: rand() < 0.8 ? name : pick(NAMES),
        city,
        province,
        stateSince: new Date(now - sinceHours * H).toISOString(),
      };
      if (state === "pending_payment") order.paymentDeadline = new Date(now + (rand() < 0.2 ? -3 : 2 + rand() * 18) * 60 * 1000).toISOString();
      if (state === "shipped" || state === "delivered") order.trackingCode = rand() < 0.75 ? `IR${String(Math.floor(rand() * 1e9)).padStart(9, "0")}` : null;
      if (state === "refunded") order.refundMethod = rand() < 0.5 ? "wallet" : "bank";
      orders.push(order);
    }
  }
  return orders;
}
