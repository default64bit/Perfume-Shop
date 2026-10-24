import { REVIEW_STATUSES } from "../constants/database-enums";

/** The Reviews page's URL state: the tab, the search, the Ranking filter, the page and the open review (admin-reviews spec). */
export interface ReviewListState {
  status: (typeof REVIEW_STATUSES)[number];
  q?: string;
  ranking?: number;
  page: number;
  /** The id of the review open in the Sheet. */
  review?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped (the client never sends it to the API). */
export function parseReviewListUrl(query: Record<string, unknown>): ReviewListState {
  const status = REVIEW_STATUSES.find((candidate) => candidate === first(query.status)) ?? "pending";
  const page = Number(first(query.page));
  const ranking = Number(first(query.ranking));
  const q = first(query.q)?.trim();
  const review = first(query.review);
  const state: ReviewListState = { status, page: Number.isInteger(page) && page >= 1 ? page : 1 };
  if (q) state.q = q.slice(0, 200);
  if (Number.isInteger(ranking) && ranking >= 1 && ranking <= 5) state.ranking = ranking;
  if (review && UUID.test(review)) state.review = review.toLowerCase();
  return state;
}

/** The URL query for a state: only what differs from the defaults (Pending, no search or filter, page 1, nothing open). */
export function buildReviewListUrlQuery(state: ReviewListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.status !== "pending") query.status = state.status;
  if (state.q) query.q = state.q;
  if (state.ranking) query.ranking = String(state.ranking);
  if (state.page > 1) query.page = String(state.page);
  if (state.review) query.review = state.review;
  return query;
}

/** The query the list API takes: the open review is page state, not a list filter. */
export function reviewListApiQuery(state: ReviewListState): Record<string, string> {
  const { review: _review, ...rest } = state;
  return { ...buildReviewListUrlQuery(rest), status: state.status };
}
