import { describe, expect, it } from "vitest";
import type { AdminOrderBoardCard } from "../../../shared/schemas/admin-orders-board";
import { BOARD_STATES, canDropOn, edgeSlide, isMovable, isShortCard, isWaitingLong, moveCard } from "../../../shared/utils/order-board";

// The Orders Board rules (admin-orders spec "Board view"; matrix A17 to A20).
describe("order board rules", () => {
  const HOUR = 3_600_000;
  const now = Date.parse("2026-11-08T12:00:00Z");
  const ago = (hours: number) => new Date(now - hours * HOUR).toISOString();

  it("has the 8 states in lifecycle order", () => {
    expect(BOARD_STATES).toEqual(["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "expired", "refunded"]);
  });

  it("allows only the one step forward", () => {
    expect(canDropOn("paid", "processing")).toBe(true);
    expect(canDropOn("processing", "shipped")).toBe(true);
    expect(canDropOn("shipped", "delivered")).toBe(true);
    expect(canDropOn("paid", "shipped")).toBe(false);
    expect(canDropOn("processing", "paid")).toBe(false);
    expect(canDropOn("delivered", "refunded")).toBe(false);
    expect(canDropOn("pending_payment", "paid")).toBe(false);
    expect(canDropOn("cancelled", "refunded")).toBe(false);
  });

  it("marks a paid order waiting after 24 hours and a processing one after 48, nothing else", () => {
    expect(isWaitingLong("paid", ago(24.1), now)).toBe(true);
    expect(isWaitingLong("paid", ago(23.9), now)).toBe(false);
    expect(isWaitingLong("processing", ago(47.9), now)).toBe(false);
    expect(isWaitingLong("processing", ago(48.1), now)).toBe(true);
    expect(isWaitingLong("shipped", ago(500), now)).toBe(false);
  });

  it("lets a fulfiller move Paid, Processing and Shipped cards unless a cancellation request blocks them", () => {
    expect(isMovable({ state: "paid", flags: [] }, true)).toBe(true);
    expect(isMovable({ state: "shipped", flags: [] }, true)).toBe(true);
    expect(isMovable({ state: "paid", flags: [] }, false)).toBe(false);
    expect(isMovable({ state: "processing", flags: ["cancellation-requested"] }, true)).toBe(false);
    expect(isMovable({ state: "delivered", flags: [] }, true)).toBe(false);
    expect(isMovable({ state: "pending_payment", flags: [] }, true)).toBe(false);
  });

  it("uses the two-line card for finished orders and for a cancellation with no refund", () => {
    expect(isShortCard({ state: "delivered", flags: [] })).toBe(true);
    expect(isShortCard({ state: "expired", flags: [] })).toBe(true);
    expect(isShortCard({ state: "refunded", flags: [] })).toBe(true);
    expect(isShortCard({ state: "cancelled", flags: [] })).toBe(true);
    expect(isShortCard({ state: "cancelled", flags: ["refund-pending"] })).toBe(false);
    expect(isShortCard({ state: "paid", flags: [] })).toBe(false);
  });

  it("slides forward at the end edge and back at the start edge, mirrored in RTL", () => {
    const rect = { left: 100, right: 900 };
    expect(edgeSlide(880, rect, "ltr", 60)).toBe("next");
    expect(edgeSlide(120, rect, "ltr", 60)).toBe("prev");
    expect(edgeSlide(880, rect, "rtl", 60)).toBe("prev");
    expect(edgeSlide(120, rect, "rtl", 60)).toBe("next");
    expect(edgeSlide(500, rect, "ltr", 60)).toBeNull();
    expect(edgeSlide(40, rect, "ltr", 60)).toBeNull();
  });

  it("moves a card between cached pages in the target column's order", () => {
    const card = (id: string, createdAt: string, state: AdminOrderBoardCard["state"]) => ({ id, createdAt, state, flags: [], stateSince: createdAt }) as unknown as AdminOrderBoardCard;
    const paid = [card("a", "2026-11-01T00:00:00Z", "paid"), card("b", "2026-11-03T00:00:00Z", "paid")];
    const processing = [card("c", "2026-11-02T00:00:00Z", "processing")];
    const result = moveCard(paid, processing, "b", "processing", "2026-11-08T12:00:00Z");
    expect(result.source.map((item) => item.id)).toEqual(["a"]);
    expect(result.target.map((item) => item.id)).toEqual(["c", "b"]);
    expect(result.target[1]).toMatchObject({ state: "processing", stateSince: "2026-11-08T12:00:00Z" });
    expect(moveCard(paid, processing, "zzz", "processing", "x")).toEqual({ source: paid, target: processing });
  });
});
