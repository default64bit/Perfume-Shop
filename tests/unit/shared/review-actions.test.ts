// @vitest-environment node
import { describe, expect, it } from "vitest";
import { reviewActionsFor } from "~~/shared/utils/review-actions";

describe("review actions per status", () => {
  it("offers Verify and Reject on pending, Hide on verified, nothing on rejected and hidden", () => {
    expect(reviewActionsFor({ status: "pending", ownReview: false })).toEqual(["verify", "reject"]);
    expect(reviewActionsFor({ status: "verified", ownReview: false })).toEqual(["hide"]);
    expect(reviewActionsFor({ status: "rejected", ownReview: false })).toEqual([]);
    expect(reviewActionsFor({ status: "hidden", ownReview: false })).toEqual([]);
  });

  it("offers nothing on the actor's own review, whatever its status", () => {
    for (const status of ["pending", "verified", "rejected", "hidden"] as const) expect(reviewActionsFor({ status, ownReview: true })).toEqual([]);
  });
});
