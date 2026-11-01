import { ORDER_FILTER_FLAGS, ORDER_LIST_SORTS, ORDER_LIST_TABS, type OrderFilterFlag, type OrderListSort, type OrderListTab } from "../schemas/admin-orders";
import { ORDER_STATES, type OrderState } from "../constants/database-enums";
import { normalizeDigits } from "./phone";

/** The Orders page's URL state (admin-orders spec "Orders list"). */
export interface OrderListState {
  tab: OrderListTab;
  /** The State select; only the All tab has it. */
  state?: OrderState;
  q?: string;
  /** Placed from and to, Gregorian `YYYY-MM-DD` days in Asia/Tehran. */
  from?: string;
  to?: string;
  flag?: OrderFilterFlag;
  /** `oldest` puts the All tab oldest first; only the All tab has it. */
  sort?: OrderListSort;
  page: number;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

const realDay = (value: string | undefined): string | undefined => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped (the client never sends it to the API). */
export function parseOrderListUrl(query: Record<string, unknown>): OrderListState {
  const tab = ORDER_LIST_TABS.find((candidate) => candidate === first(query.tab)) ?? "needs-action";
  const page = Number(first(query.page));
  const q = first(query.q)?.trim();
  const state: OrderListState = { tab, page: Number.isInteger(page) && page >= 1 ? page : 1 };
  const picked = ORDER_STATES.find((candidate) => candidate === first(query.state));
  if (tab === "all" && picked) state.state = picked;
  if (q) state.q = q.slice(0, 200);
  const from = realDay(first(query.from));
  const to = realDay(first(query.to));
  if (from) state.from = from;
  if (to) state.to = to;
  const flag = ORDER_FILTER_FLAGS.find((candidate) => candidate === first(query.flag));
  if (flag) state.flag = flag;
  const sort = ORDER_LIST_SORTS.find((candidate) => candidate === first(query.sort));
  if (tab === "all" && sort) state.sort = sort;
  return state;
}

/** The URL query for a state: only what differs from the defaults (Needs action, nothing filtered, page 1). */
export function buildOrderListUrlQuery(state: OrderListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.tab !== "needs-action") query.tab = state.tab;
  if (state.tab === "all" && state.state) query.state = state.state;
  if (state.q) query.q = state.q;
  if (state.from) query.from = state.from;
  if (state.to) query.to = state.to;
  if (state.flag) query.flag = state.flag;
  if (state.tab === "all" && state.sort) query.sort = state.sort;
  if (state.page > 1) query.page = String(state.page);
  return query;
}

/** The query the list API takes: always the tab, so the answer never depends on a default. */
export const orderListApiQuery = (state: OrderListState): Record<string, string> => ({ ...buildOrderListUrlQuery(state), tab: state.tab });

/** Whether any search or filter is active (the tab is not one). */
export const hasOrderFilters = (state: OrderListState): boolean => Boolean(state.q || state.state || state.from || state.to || state.flag);

/** Digits only, in any script: an order number is looked up exactly. */
export function parseOrderNumberQuery(text: string): number | null {
  const digits = normalizeDigits(text.trim());
  if (!/^\d{1,15}$/.test(digits)) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}
