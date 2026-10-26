import { RECONCILIATION_REASONS } from "../constants/database-enums";
import { RECONCILIATION_SUBJECTS, RECONCILIATION_TABS, type ReconciliationReason, type ReconciliationSubjectFilter, type ReconciliationTab } from "../schemas/admin-reconciliation";

/** The Payment reconciliation page's URL state (admin-payment-reconciliation spec "Queue page"): the list and the open case. */
export interface ReconciliationListState {
  tab: ReconciliationTab;
  type?: ReconciliationReason;
  subject: ReconciliationSubjectFilter;
  q?: string;
  page: number;
  /** The case whose Sheet is open. */
  case?: string;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the URL query; an unknown or invalid value is dropped. A `case` that is not an id still opens the Sheet (it reads "doesn't exist"). */
export function parseReconciliationListUrl(query: Record<string, unknown>): ReconciliationListState {
  const tab = RECONCILIATION_TABS.find((candidate) => candidate === first(query.tab)) ?? "open";
  const type = RECONCILIATION_REASONS.find((candidate) => candidate === first(query.type));
  const subject = RECONCILIATION_SUBJECTS.find((candidate) => candidate === first(query.subject)) ?? "all";
  const page = Number(first(query.page));
  const q = first(query.q)?.trim();
  const caseId = first(query.case)?.trim();
  return {
    tab,
    subject,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    ...(type ? { type } : {}),
    ...(q ? { q: q.slice(0, 200) } : {}),
    ...(caseId ? { case: caseId.slice(0, 64) } : {}),
  };
}

/** Only what differs from the defaults (Open, all subjects, no search, page 1). */
export function buildReconciliationListUrlQuery(state: ReconciliationListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.tab !== "open") query.tab = state.tab;
  if (state.type) query.type = state.type;
  if (state.subject !== "all") query.subject = state.subject;
  if (state.q) query.q = state.q;
  if (state.page > 1) query.page = String(state.page);
  if (state.case) query.case = state.case;
  return query;
}

/** The API query for the list: it always names the tab, and never carries the open case. */
export function reconciliationListApiQuery(state: ReconciliationListState): Record<string, string> {
  const query = buildReconciliationListUrlQuery(state);
  delete query.case;
  return { ...query, tab: state.tab };
}

export const isCaseId = (value: string): boolean => UUID.test(value);
