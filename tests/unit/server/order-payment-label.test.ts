// @vitest-environment node
import { describe, expect, it } from "vitest";
import { derivePaymentLabel, type LabelFacts } from "../../../server/services/profile-orders.service";

const NOW = new Date("2026-10-25T10:00:00Z");
const facts = (overrides: Partial<LabelFacts>): LabelFacts => ({ state: "pending_payment", paidAt: null, underReview: false, refund: null, ...overrides });

// One payment label per order, shared by the list and the dialog (profile spec "Orders list").
describe("the payment label", () => {
  it("a pending order is awaiting payment, or under review while an unknown case is open", () => {
    expect(derivePaymentLabel(facts({}))).toBe("awaiting_payment");
    expect(derivePaymentLabel(facts({ underReview: true }))).toBe("under_review");
  });

  it("an order that was paid reads Paid through processing, shipping and delivery", () => {
    for (const state of ["paid", "processing", "shipped", "delivered"] as const) expect(derivePaymentLabel(facts({ state, paidAt: NOW }))).toBe("paid");
  });

  it("an order that ended without payment reads Not paid, expired or cancelled", () => {
    expect(derivePaymentLabel(facts({ state: "expired" }))).toBe("not_paid");
    expect(derivePaymentLabel(facts({ state: "cancelled" }))).toBe("not_paid");
  });

  it("a cancelled order that was paid is Refund pending, and Refund details needed for a bank refund with no destination", () => {
    expect(derivePaymentLabel(facts({ state: "cancelled", paidAt: NOW }))).toBe("refund_pending");
    expect(derivePaymentLabel(facts({ state: "cancelled", paidAt: NOW, refund: { method: "wallet", completed: false, hasDestination: false } }))).toBe("refund_pending");
    expect(derivePaymentLabel(facts({ state: "cancelled", paidAt: NOW, refund: { method: "bank_transfer", completed: false, hasDestination: true } }))).toBe("refund_pending");
    expect(derivePaymentLabel(facts({ state: "cancelled", paidAt: NOW, refund: { method: "bank_transfer", completed: false, hasDestination: false } }))).toBe("refund_details_needed");
  });

  it("a refunded order reads Refunded", () => {
    expect(derivePaymentLabel(facts({ state: "refunded", paidAt: NOW }))).toBe("refunded");
  });
});
