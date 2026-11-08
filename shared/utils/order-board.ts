import type { OrderState } from "../constants/database-enums";
import type { AdminOrderBoardCard } from "../schemas/admin-orders-board";

// The Orders Board's rules (admin-orders spec "Board view"), pure so the API, the page and the tests share them.

/** The columns, in lifecycle order. */
export const BOARD_STATES = ["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "expired", "refunded"] as const satisfies readonly OrderState[];

/** The one admin move out of each state: strictly `paid → processing → shipped → delivered`. */
export const BOARD_NEXT_STATE: Partial<Record<OrderState, "processing" | "shipped" | "delivered">> = { paid: "processing", processing: "shipped", shipped: "delivered" };

/** The work-queue columns, oldest first; the others are newest first. */
export const boardOldestFirst = (state: OrderState) => state === "paid" || state === "processing";

/** Whether a card dragged from `from` may be dropped on the `to` column. */
export const canDropOn = (from: OrderState, to: OrderState) => BOARD_NEXT_STATE[from] === to;

/** "Waiting long" (owner-confirmed 2026-11-08): paid more than 24 hours ago, or processing for more than 48 hours. */
export const WAITING_LONG_HOURS: Partial<Record<OrderState, number>> = { paid: 24, processing: 48 };

export function isWaitingLong(state: OrderState, stateSince: string, now: number): boolean {
  const limit = WAITING_LONG_HOURS[state];
  return limit !== undefined && now - Date.parse(stateSince) > limit * 3_600_000;
}

/** A pending cancellation request blocks Start processing and Mark shipped. */
export const isBlockedByRequest = (card: Pick<AdminOrderBoardCard, "state" | "flags">) => (card.state === "paid" || card.state === "processing") && card.flags.includes("cancellation-requested");

/** Whether an admin who may fulfill orders can move this card (drag handle and action button). */
export const isMovable = (card: Pick<AdminOrderBoardCard, "state" | "flags">, canFulfill: boolean) => canFulfill && BOARD_NEXT_STATE[card.state] !== undefined && !isBlockedByRequest(card);

/** The two-line card: Delivered, Expired, Refunded, and a Cancelled order with no refund to complete. */
export const isShortCard = (card: Pick<AdminOrderBoardCard, "state" | "flags">) =>
  card.state === "delivered" || card.state === "expired" || card.state === "refunded" || (card.state === "cancelled" && !card.flags.includes("refund-pending"));

/**
 * Where a held, dragged card slides the carousel: near the start edge back, near the end edge forward
 * (`dir` decides which physical edge is the end), otherwise nowhere.
 */
export function edgeSlide(pointerX: number, rect: { left: number; right: number }, dir: "ltr" | "rtl", zone: number): "prev" | "next" | null {
  const nearLeft = pointerX >= rect.left - 8 && pointerX < rect.left + zone;
  const nearRight = pointerX <= rect.right + 8 && pointerX > rect.right - zone;
  if (!nearLeft && !nearRight) return null;
  const forward = dir === "rtl" ? nearLeft : nearRight;
  return forward ? "next" : "prev";
}

/** One page of a column in the cache moved from one column to another: remove from the source, add to the target in column order. */
export function moveCard(source: AdminOrderBoardCard[], target: AdminOrderBoardCard[], id: string, to: OrderState, now: string): { source: AdminOrderBoardCard[]; target: AdminOrderBoardCard[] } {
  const card = source.find((item) => item.id === id);
  if (!card) return { source, target };
  const moved: AdminOrderBoardCard = { ...card, state: to, stateSince: now };
  const sign = boardOldestFirst(to) ? 1 : -1;
  const next = [...target.filter((item) => item.id !== id), moved].sort((a, b) => sign * (a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)));
  return { source: source.filter((item) => item.id !== id), target: next };
}
