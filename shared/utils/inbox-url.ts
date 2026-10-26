import type { InboxTab } from "../schemas/admin-notifications";
import { ATTENTION_TYPES, type AttentionType } from "../constants/notification-catalog";

/** The Notifications page's URL state (admin-notifications spec "Notifications page"); only Unread and All are tabs. The list scrolls, so there is no page. */
export interface InboxUrlState {
  tab: Extract<InboxTab, "unread" | "all">;
  type?: AttentionType;
}

const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped. */
export function parseInboxUrl(query: Record<string, unknown>): InboxUrlState {
  const tab = first(query.tab) === "all" ? "all" : "unread";
  const type = (Object.keys(ATTENTION_TYPES) as AttentionType[]).find((candidate) => candidate === first(query.type));
  return { tab, ...(type ? { type } : {}) };
}

/** Only what differs from the defaults (Unread, every type). */
export function buildInboxUrlQuery(state: InboxUrlState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.tab !== "unread") query.tab = state.tab;
  if (state.type) query.type = state.type;
  return query;
}

/** The API query always names the tab. */
export const inboxApiQuery = (state: InboxUrlState): Record<string, string> => ({ ...buildInboxUrlQuery(state), tab: state.tab });
