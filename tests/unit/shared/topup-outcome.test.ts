// @vitest-environment node
import { describe, expect, it } from "vitest";
import { topupOutcome } from "../../../server/services/topups.service";
import type { TopupState } from "../../../server/repositories/topups.repository";

const now = new Date("2026-10-23T12:10:00.000Z");
const state = (change: Partial<TopupState> = {}): TopupState => ({
  id: "x",
  amountToman: 1000,
  status: "open",
  deadlineAt: new Date("2026-10-23T12:25:00.000Z"),
  currentAttemptStatus: "redirected",
  currentAttemptClaimed: false,
  underReview: false,
  late: false,
  replaced: false,
  ...change,
});

describe("topupOutcome", () => {
  it.each<[string, Partial<TopupState>, string]>([
    ["waiting for the gateway", {}, "pending"],
    ["verification taken, no outcome yet", { currentAttemptClaimed: true }, "pending"],
    ["verification taken and the deadline passed (the expiry service has not run yet)", { currentAttemptClaimed: true, deadlineAt: new Date(now.getTime() - 1) }, "pending"],
    ["settled", { status: "settled", currentAttemptStatus: "succeeded", currentAttemptClaimed: true }, "succeeded"],
    ["settled beats everything else", { status: "settled", underReview: true, replaced: true }, "succeeded"],
    ["an open case that leaves it unknown", { underReview: true, currentAttemptStatus: "unknown", currentAttemptClaimed: true }, "under_review"],
    ["a payment verified after the time limit", { late: true, currentAttemptStatus: "succeeded", currentAttemptClaimed: true }, "late"],
    ["late beats review and a replaced link", { late: true, underReview: true, replaced: true }, "late"],
    ["review beats a replaced link", { underReview: true, replaced: true }, "under_review"],
    ["paid on a replaced link", { replaced: true }, "replaced"],
    ["cancelled", { status: "cancelled", currentAttemptStatus: "failed" }, "not_completed"],
    ["expired", { status: "expired" }, "not_completed"],
    ["the current attempt failed", { currentAttemptStatus: "failed" }, "not_completed"],
    ["the current attempt was cancelled", { currentAttemptStatus: "cancelled" }, "not_completed"],
    ["no callback and the deadline passed", { deadlineAt: new Date(now.getTime() - 1) }, "not_completed"],
    ["no callback and the deadline is exactly now", { deadlineAt: now }, "not_completed"],
  ])("%s", (_name, change, expected) => {
    expect(topupOutcome(state(change), now)).toBe(expected);
  });
});
