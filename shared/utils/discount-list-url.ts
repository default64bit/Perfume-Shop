import { DISCOUNT_STATUSES, type DiscountStatus } from "./discount-status";

/** The Discounts list's URL state (`q`, `status`, `page`): what the page reads and writes in the query string. */
export interface DiscountListState {
  q?: string;
  status?: DiscountStatus;
  page: number;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped (the client never sends it to the API). */
export function parseDiscountListUrl(query: Record<string, unknown>): DiscountListState {
  const page = Number(first(query.page));
  const q = first(query.q)?.trim();
  const state: DiscountListState = { page: Number.isInteger(page) && page >= 1 ? page : 1 };
  if (q) state.q = q.slice(0, 200);
  const status = DISCOUNT_STATUSES.find((candidate) => candidate === first(query.status));
  if (status) state.status = status;
  return state;
}

/** The URL query for a state: only what differs from the defaults (no search, no filter, page 1). */
export function buildDiscountListUrlQuery(state: DiscountListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.q) query.q = state.q;
  if (state.status) query.status = state.status;
  if (state.page > 1) query.page = String(state.page);
  return query;
}
