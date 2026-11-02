// @vitest-environment node
import { describe, expect, it } from "vitest";
import { deriveOutcome, type OutcomeFacts } from "../../../server/services/order-outcome.service";

const NOW = new Date("2026-10-25T10:00:00Z");
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const payment = (overrides: Partial<NonNullable<OutcomeFacts["payment"]>> = {}): NonNullable<OutcomeFacts["payment"]> => ({
  intentId: "i",
  intentStatus: "open",
  deadlineAt: minutes(10),
  redirectCount: 1,
  currentAttemptStatus: "redirected",
  currentAttemptClaimed: false,
  underReview: false,
  replaced: false,
  ...overrides,
});
const pending = (p: OutcomeFacts["payment"]): OutcomeFacts => ({ state: "pending_payment", paidAt: null, payment: p });

describe("the outcome the result page shows", () => {
  it("reads any paid order as paid, whatever became of its fulfilment, and never offers to continue", () => {
    for (const state of ["paid", "processing", "shipped", "delivered", "cancelled", "refunded"] as const) {
      expect(deriveOutcome({ state, paidAt: NOW, payment: payment() }, NOW)).toEqual({ outcome: "paid", canContinue: false, canCancel: false, startFailed: false });
    }
  });
  it("reads an order that ended unpaid as ended", () => {
    expect(deriveOutcome({ state: "expired", paidAt: null, payment: payment() }, NOW).outcome).toBe("ended");
    expect(deriveOutcome({ state: "cancelled", paidAt: null, payment: payment() }, NOW).outcome).toBe("ended");
  });
  it("reads a waiting order after its redirect as pending, and one without an intent as pending too", () => {
    expect(deriveOutcome(pending(payment()), NOW)).toEqual({ outcome: "pending", canContinue: true, canCancel: true, startFailed: false });
    expect(deriveOutcome(pending(undefined), NOW)).toEqual({ outcome: "pending", canContinue: false, canCancel: false, startFailed: false });
  });
  it("reads a failed or cancelled current attempt as not completed, and can continue while time and redirects remain", () => {
    for (const status of ["failed", "cancelled"]) expect(deriveOutcome(pending(payment({ currentAttemptStatus: status })), NOW)).toEqual({ outcome: "not_completed", canContinue: true, canCancel: true, startFailed: false });
  });
  it("reads a payment that never started (no redirect used, no live attempt) as not completed with startFailed", () => {
    expect(deriveOutcome(pending(payment({ redirectCount: 0, currentAttemptStatus: null })), NOW)).toEqual({ outcome: "not_completed", canContinue: true, canCancel: true, startFailed: true });
    expect(deriveOutcome(pending(payment({ redirectCount: 0, currentAttemptStatus: "failed" })), NOW).startFailed).toBe(true);
    expect(deriveOutcome(pending(payment({ redirectCount: 1, currentAttemptStatus: "failed" })), NOW).startFailed).toBe(false);
  });
  it("reads a deadline gone by without a verification as not completed, and cannot continue", () => {
    expect(deriveOutcome(pending(payment({ deadlineAt: minutes(-1) })), NOW)).toEqual({ outcome: "not_completed", canContinue: false, canCancel: true, startFailed: false });
    expect(deriveOutcome(pending(payment({ deadlineAt: NOW })), NOW).canContinue).toBe(false);
  });
  it("keeps a verification that was taken but not recorded as pending past the deadline, and forbids a second redirect", () => {
    expect(deriveOutcome(pending(payment({ deadlineAt: minutes(-1), currentAttemptClaimed: true })), NOW)).toEqual({ outcome: "pending", canContinue: false, canCancel: false, startFailed: false });
    expect(deriveOutcome(pending(payment({ currentAttemptClaimed: true })), NOW).canContinue).toBe(false);
  });
  it("reads an open case that leaves the payment unknown as under review, and a success on a replaced link as replaced", () => {
    expect(deriveOutcome(pending(payment({ currentAttemptStatus: "unknown", currentAttemptClaimed: true, underReview: true })), NOW)).toEqual({ outcome: "under_review", canContinue: false, canCancel: true, startFailed: false });
    expect(deriveOutcome(pending(payment({ replaced: true })), NOW).outcome).toBe("replaced");
    expect(deriveOutcome(pending(payment({ replaced: true, underReview: true })), NOW).outcome).toBe("under_review");
  });
  it("offers the cancel to a waiting order whose payment is open and has no verification in flight, whatever the outcome so far", () => {
    expect(deriveOutcome(pending(payment({ currentAttemptStatus: "unknown", currentAttemptClaimed: true, underReview: true })), NOW).canCancel).toBe(true);
    expect(deriveOutcome(pending(payment({ currentAttemptStatus: "redirected", currentAttemptClaimed: true })), NOW).canCancel).toBe(false);
    expect(deriveOutcome(pending(payment({ redirectCount: 3, currentAttemptStatus: "failed" })), NOW)).toMatchObject({ canContinue: false, canCancel: true });
    expect(deriveOutcome(pending(payment({ intentStatus: "expired" })), NOW).canCancel).toBe(false);
    expect(deriveOutcome(pending(undefined), NOW).canCancel).toBe(false);
    expect(deriveOutcome({ state: "cancelled", paidAt: null, payment: payment() }, NOW).canCancel).toBe(false);
  });
  it("allows no redirect after the third, and none once the intent is no longer open", () => {
    expect(deriveOutcome(pending(payment({ redirectCount: 3, currentAttemptStatus: "failed" })), NOW).canContinue).toBe(false);
    expect(deriveOutcome(pending(payment({ intentStatus: "expired" })), NOW).canContinue).toBe(false);
  });
});
