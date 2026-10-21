import type { Db } from "../database/types";
import { REVIEW_SUBMISSIONS_PER_HOUR, type MyReviewState, type SubmitReviewInput } from "../../shared/schemas/review-write";
import * as favoritesRepository from "../repositories/favorites.repository";
import * as repository from "../repositories/reviews-write.repository";
import { DomainError } from "../utils/domain-errors";

interface Base {
  db: Db;
  userId: string;
  perfumeId: string;
}

const HOUR_MS = 3_600_000;
const activeReview = () => new DomainError(409, "Conflict", "review_exists");

/** The viewer's own review state for the card: `none` when there is no pending or verified review. */
export async function myReviewState({ db, userId, perfumeId }: Base): Promise<MyReviewState> {
  return { status: (await repository.activeStatus(db, userId, perfumeId)) ?? "none" };
}

/**
 * Stores a pending review (reviews spec). The perfume must be published (404 `perfume_not_found`,
 * the same answer for a draft, archived or unknown id); a user with a pending or verified review gets
 * 409 `review_exists`; more than five submissions in a rolling hour get 429 `rate_limited` with the
 * seconds until the oldest ages out. A rejected or hidden earlier review never blocks a new one.
 */
export async function submitReview({ db, userId, perfumeId, input, now = new Date() }: Base & { input: SubmitReviewInput; now?: Date }): Promise<MyReviewState> {
  if (!(await favoritesRepository.isPublishedPerfume(db, perfumeId))) throw new DomainError(404, "Not Found", "perfume_not_found");
  if (await repository.activeStatus(db, userId, perfumeId)) throw activeReview();

  const recent = await repository.submissionTimesSince(db, userId, new Date(now.getTime() - HOUR_MS));
  if (recent.length >= REVIEW_SUBMISSIONS_PER_HOUR) {
    const oldestCounted = recent[recent.length - REVIEW_SUBMISSIONS_PER_HOUR]!;
    const retryAfter = Math.max(1, Math.ceil((oldestCounted.getTime() + HOUR_MS - now.getTime()) / 1000));
    throw new DomainError(429, "Too Many Requests", "rate_limited", { retryAfter });
  }

  if (!(await repository.insertPending(db, { userId, perfumeId, ranking: input.ranking, body: input.body }))) throw activeReview();
  return { status: "pending" };
}
