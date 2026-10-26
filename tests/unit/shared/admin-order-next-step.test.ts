import { describe, expect, it } from "vitest";
import { nextStep } from "../../../shared/utils/admin-order-next-step";
import { parseTrackingCode } from "../../../shared/utils/tracking-code";

const base = { flags: [], cancellationRequest: null, payment: { wallet: null, bank: null, discountReservation: null } } as const;

describe("nextStep (A14)", () => {
  it("offers the one forward transition of each fulfilment state", () => {
    expect(nextStep({ ...base, state: "paid" })).toEqual({ key: "paid", primary: "startProcessing" });
    expect(nextStep({ ...base, state: "processing" })).toEqual({ key: "processing", primary: "markShipped" });
    expect(nextStep({ ...base, state: "shipped" })).toEqual({ key: "shipped", primary: "markDelivered" });
    expect(nextStep({ ...base, state: "delivered" })).toEqual({ key: "delivered", primary: null });
  });

  it("reads Waiting for the shopper to pay, or Deadline passed once overdue, for a pending order", () => {
    expect(nextStep({ ...base, state: "pending_payment" }).key).toBe("pendingPayment");
    const overdue = { ...base.payment, bank: { amountToman: 1, deadlineAt: "", deadlinePassed: true, redirectsUsed: 1, redirectLimit: 3, attempts: [] } };
    expect(nextStep({ ...base, state: "pending_payment", payment: overdue })).toEqual({ key: "pendingOverdue", primary: null });
  });

  it("asks to complete the refund for a paid, cancelled order and has nothing to do for the other ended orders", () => {
    expect(nextStep({ ...base, state: "cancelled", flags: ["refund-pending"] }).key).toBe("refundPending");
    expect(nextStep({ ...base, state: "cancelled" }).key).toBe("done");
    expect(nextStep({ ...base, state: "expired" }).key).toBe("done");
    expect(nextStep({ ...base, state: "refunded" }).key).toBe("done");
  });

  it("puts a pending cancellation request first and keeps the (disabled) primary action", () => {
    const request = { id: "r", reason: "changed_mind", note: null, requestedAt: "" };
    expect(nextStep({ ...base, state: "paid", cancellationRequest: request })).toEqual({ key: "requestWaiting", primary: "startProcessing" });
    expect(nextStep({ ...base, state: "processing", cancellationRequest: request })).toEqual({ key: "requestWaiting", primary: "markShipped" });
  });
});

describe("parseTrackingCode (A9)", () => {
  it("trims, normalizes Persian and Arabic digits, and accepts 1 to 50 letters, digits and hyphens", () => {
    expect(parseTrackingCode("  ۱۲۳٤-ab ")).toEqual({ ok: true, code: "1234-ab" });
    expect(parseTrackingCode("A".repeat(50))).toEqual({ ok: true, code: "A".repeat(50) });
  });
  it("treats blank as no code and refuses everything else", () => {
    expect(parseTrackingCode("   ")).toEqual({ ok: true, code: null });
    for (const bad of ["a b", "a_b", "a/b", "کد", "A".repeat(51)]) expect(parseTrackingCode(bad)).toEqual({ ok: false, error: "invalid_tracking_code" });
  });
});
