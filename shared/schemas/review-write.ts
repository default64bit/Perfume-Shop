import { z } from "zod";

export const REVIEW_MAX_LENGTH = 1000;
/** Review submissions one user may make per rolling hour (shop-page spec "Review form and submission"). */
export const REVIEW_SUBMISSIONS_PER_HOUR = 5;

/** A whole-number ranking from 1 to 5 and a non-empty text of at most 1,000 characters (reviews spec). */
export const submitReviewSchema = z.object({
  ranking: z.number().int().min(1).max(5),
  body: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(REVIEW_MAX_LENGTH)),
});
export type SubmitReviewInput = z.infer<typeof submitReviewSchema>;

/** The viewer's own review of a perfume as the card needs it; rejected and hidden count as `none`. */
export const myReviewStateSchema = z.object({ status: z.enum(["none", "pending", "verified"]) });
export type MyReviewState = z.infer<typeof myReviewStateSchema>;
