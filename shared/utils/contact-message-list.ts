import { CONTACT_MESSAGE_STATUSES, type ContactMessageStatus } from "../constants/database-enums";
import { formatPhoneForDisplay, toLocaleDigits, type DigitLocale } from "./locale-digits";

/** The Messages tab's URL state (admin-shop-content spec "Messages tab"): the inner tab, the search, the page and the open message. */
export interface MessageListState {
  status: ContactMessageStatus;
  q?: string;
  page: number;
  /** The id of the message the next slice opens in its Sheet; carried through the address untouched here. */
  message?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const first = (value: unknown): string | undefined => {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === "string" ? single : undefined;
};

/** Reads the URL query; an unknown or invalid value is dropped (the client never sends it to the API). */
export function parseMessageListUrl(query: Record<string, unknown>): MessageListState {
  const status = CONTACT_MESSAGE_STATUSES.find((candidate) => candidate === first(query.status)) ?? "new";
  const page = Number(first(query.page));
  const q = first(query.q)?.trim();
  const message = first(query.message);
  const state: MessageListState = { status, page: Number.isInteger(page) && page >= 1 ? page : 1 };
  if (q) state.q = q.slice(0, 200);
  if (message && UUID.test(message)) state.message = message.toLowerCase();
  return state;
}

/** The URL query for a state: only what differs from the defaults (New, no search, page 1, nothing open). */
export function buildMessageListUrlQuery(state: MessageListState): Record<string, string> {
  const query: Record<string, string> = {};
  if (state.status !== "new") query.status = state.status;
  if (state.q) query.q = state.q;
  if (state.page > 1) query.page = String(state.page);
  if (state.message) query.message = state.message;
  return query;
}

/** The query the list API takes: the open message is page state, not a list filter. */
export function messageListApiQuery(state: MessageListState): Record<string, string> {
  const { message: _message, ...rest } = state;
  return { ...buildMessageListUrlQuery(rest), status: state.status };
}

/**
 * A sender's phone in the local form, in the locale's digits: a mobile as `0912 000 0000`, a landline as
 * `021 12345678`. Anything else is shown as stored. The caller sets left-to-right direction.
 */
export function formatSenderPhone(phoneE164: string, locale: DigitLocale): string {
  const landline = /^\+98([1-8]\d)(\d{8})$/.exec(phoneE164);
  if (landline) return toLocaleDigits(`0${landline[1]} ${landline[2]}`, locale);
  return formatPhoneForDisplay(phoneE164, locale);
}
