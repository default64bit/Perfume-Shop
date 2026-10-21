import { createReviewWriteHandlers } from "../services/reviews-write.handlers";
import { myReviewState, submitReview } from "../services/reviews-write.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";

/** The production wiring of the review write handlers: real session resolution and database. */
export const reviewWriteHandlers = createReviewWriteHandlers({
  resolveSession: resolveAuthSession,
  reviews: {
    state: (userId, perfumeId) => myReviewState({ db: useDb(), userId, perfumeId }),
    submit: (userId, perfumeId, input) => submitReview({ db: useDb(), userId, perfumeId, input }),
  },
});
