import { PROMOTION_STATUSES, type PromotionStatus } from "./promotion-status";

/** The Promotions list's URL state. `tab` stays `promotions` so the Discounts page keeps this list open. */
export interface PromotionListState {
  q?: string;
  status?: PromotionStatus;
  page: number;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped (the client never sends it to the API). */
export function parsePromotionListUrl(query: Record<string, unknown>): PromotionListState {
  const page = Number(first(query.page));
  const q = first(query.q)?.trim();
  const state: PromotionListState = { page: Number.isInteger(page) && page >= 1 ? page : 1 };
  if (q) state.q = q.slice(0, 200);
  const status = PROMOTION_STATUSES.find((candidate) => candidate === first(query.status));
  if (status) state.status = status;
  return state;
}

/** The URL query for a state: the promotions tab, plus only what differs from the defaults. */
export function buildPromotionListUrlQuery(state: PromotionListState): Record<string, string> {
  const query: Record<string, string> = { tab: "promotions" };
  if (state.q) query.q = state.q;
  if (state.status) query.status = state.status;
  if (state.page > 1) query.page = String(state.page);
  return query;
}
