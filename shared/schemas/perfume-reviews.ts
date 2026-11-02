import { z } from "zod";

/** Reviews load this many at a time (shop-page spec "Reading reviews"). */
export const REVIEWS_PAGE_SIZE = 10;

/**
 * One verified review as the public sees it: no name, date, phone or user id. `authorInitial` is the
 * first character of the author's profile name, or null (a neutral avatar).
 */
export const perfumeReviewSchema = z.object({
  id: z.string(),
  ranking: z.number().int().min(1).max(5),
  body: z.string(),
  buyer: z.boolean(),
  authorInitial: z.string().nullable(),
});
export type PerfumeReview = z.infer<typeof perfumeReviewSchema>;

export const perfumeReviewsPageSchema = z.object({
  items: z.array(perfumeReviewSchema).max(REVIEWS_PAGE_SIZE),
  nextCursor: z.string().nullable(),
});
export type PerfumeReviewsPage = z.infer<typeof perfumeReviewsPageSchema>;
