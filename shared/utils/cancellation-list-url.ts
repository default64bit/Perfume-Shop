import { CANCELLATION_QUEUE_TABS, type CancellationQueueTab } from "../schemas/cancellation-requests";

/** The Cancellation requests page's URL state (admin-cancellation-requests spec "Queue page"). */
export interface CancellationListState {
  tab: CancellationQueueTab;
  q?: string;
  page: number;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped. */
export function parseCancellationListUrl(query: Record<string, unknown>): CancellationListState {
  const tab = CANCELLATION_QUEUE_TABS.find((candidate) => candidate === first(query.tab)) ?? "pending";
  const page = Number(first(query.page));
  const q = first(query.q)?.trim();
  return { tab, page: Number.isInteger(page) && page >= 1 ? page : 1, ...(q ? { q: q.slice(0, 200) } : {}) };
}

/** Only what differs from the defaults (Pending, no search, page 1). */
export function buildCancellationListUrlQuery(state: CancellationListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.tab !== "pending") query.tab = state.tab;
  if (state.q) query.q = state.q;
  if (state.page > 1) query.page = String(state.page);
  return query;
}

/** The API query always names the tab, so the answer never depends on a default. */
export const cancellationListApiQuery = (state: CancellationListState): Record<string, string> => ({ ...buildCancellationListUrlQuery(state), tab: state.tab });
