import type { Db } from "../database/types";
import { REVIEWS_PAGE_SIZE, type PerfumeReviewsPage } from "../../shared/schemas/perfume-reviews";
import { isValidSlug } from "../../shared/utils/slug";
import * as detailRepository from "../repositories/catalog-detail.repository";
import * as repository from "../repositories/catalog-reviews.repository";
import { DomainError } from "../utils/domain-errors";
import { decodeReviewCursor, encodeReviewCursor } from "../utils/review-cursor";
import { perfumeNotFound } from "./catalog-detail.service";

export interface GetPerfumeReviewsDeps {
  db: Db;
  slug: string;
  cursor?: string | null;
}

/** A malformed cursor: the client restarts from the first page. */
export const invalidReviewCursor = () => new DomainError(400, "Bad Request", "invalid_cursor");

/** The first character of the first non-blank profile name, or null: never a phone number. */
function initialOf(...names: (string | null)[]): string | null {
  for (const name of names) {
    const first = Array.from(name?.trim() ?? "")[0];
    if (first) return first;
  }
  return null;
}

/**
 * A page of one published perfume's verified reviews (shop-page spec "Reading reviews"), looked up
 * by its current or a historical slug like the detail. A draft, archived, unknown or malformed slug
 * is the same 404; reviews of an unavailable perfume stay visible.
 */
export async function getPerfumeReviews(deps: GetPerfumeReviewsDeps): Promise<PerfumeReviewsPage> {
  const { db } = deps;
  if (!isValidSlug(deps.slug)) throw perfumeNotFound();
  const perfume = await detailRepository.findPublishedBySlug(db, deps.slug);
  if (!perfume) throw perfumeNotFound();
  const cursor = deps.cursor ? decodeReviewCursor(deps.cursor) : null;
  if (deps.cursor && !cursor) throw invalidReviewCursor();

  const rows = await repository.listVerifiedReviews(db, perfume.id, cursor, REVIEWS_PAGE_SIZE + 1);
  const page = rows.slice(0, REVIEWS_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    items: page.map((row) => ({ id: row.id, ranking: row.ranking, body: row.body, buyer: row.buyer, authorInitial: initialOf(row.givenName, row.familyName) })),
    nextCursor: rows.length > REVIEWS_PAGE_SIZE && last ? encodeReviewCursor(last.position) : null,
  };
}
