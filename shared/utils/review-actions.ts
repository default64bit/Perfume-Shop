import type { AdminReviewItem } from "../schemas/admin-reviews";

export type ReviewAction = "verify" | "reject" | "hide";

/** The moderation actions that apply to a review: none for an own review, and none once it is rejected or hidden. */
export function reviewActionsFor(review: Pick<AdminReviewItem, "status" | "ownReview">): ReviewAction[] {
  if (review.ownReview) return [];
  if (review.status === "pending") return ["verify", "reject"];
  if (review.status === "verified") return ["hide"];
  return [];
}
