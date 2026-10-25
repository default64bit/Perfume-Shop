import type { InboxTab } from "../schemas/admin-notifications";
import { ATTENTION_TYPES, type AttentionType } from "../constants/notification-catalog";

/** The Notifications page's URL state (admin-notifications spec "Notifications page"); only Unread and All are tabs. */
export interface InboxUrlState {
  tab: Exclude<InboxTab, "open">;
  type?: AttentionType;
  page: number;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped. */
export function parseInboxUrl(query: Record<string, unknown>): InboxUrlState {
  const tab = first(query.tab) === "all" ? "all" : "unread";
  const type = (Object.keys(ATTENTION_TYPES) as AttentionType[]).find((candidate) => candidate === first(query.type));
  const page = Number(first(query.page));
  return { tab, page: Number.isInteger(page) && page >= 1 ? page : 1, ...(type ? { type } : {}) };
}

/** Only what differs from the defaults (Unread, every type, page 1). */
export function buildInboxUrlQuery(state: InboxUrlState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.tab !== "unread") query.tab = state.tab;
  if (state.type) query.type = state.type;
  if (state.page > 1) query.page = String(state.page);
  return query;
}

/** The API query always names the tab. */
export const inboxApiQuery = (state: InboxUrlState): Record<string, string> => ({ ...buildInboxUrlQuery(state), tab: state.tab });
