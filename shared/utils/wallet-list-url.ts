import { WALLET_LIST_FILTERS, type WalletListFilter } from "../schemas/admin-wallets";

/** The Wallets list's URL state (`q`, `filter`, `page`): what the page reads and writes in the query string. */
export interface WalletListState {
  q?: string;
  filter?: WalletListFilter;
  page: number;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped (the client never sends it to the API). */
export function parseWalletListUrl(query: Record<string, unknown>): WalletListState {
  const page = Number(first(query.page));
  const q = first(query.q)?.trim();
  const state: WalletListState = { page: Number.isInteger(page) && page >= 1 ? page : 1 };
  if (q) state.q = q.slice(0, 200);
  const filter = WALLET_LIST_FILTERS.find((candidate) => candidate === first(query.filter));
  if (filter) state.filter = filter;
  return state;
}

/** The URL query for a state: only what differs from the defaults (no search, no filter, page 1). */
export function buildWalletListUrlQuery(state: WalletListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.q) query.q = state.q;
  if (state.filter) query.filter = state.filter;
  if (state.page > 1) query.page = String(state.page);
  return query;
}
