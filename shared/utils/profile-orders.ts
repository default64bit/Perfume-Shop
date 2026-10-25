import { ORDER_STATES, type OrderState } from "../constants/database-enums";

/** The `?state=` value as a filter: a known state, or null (All) for anything else (profile spec "Orders list"). */
export function parseStateFilter(value: unknown): OrderState | null {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" && (ORDER_STATES as readonly string[]).includes(first) ? (first as OrderState) : null;
}

/** The query of an orders URL: `?state=<state>` for a filter, nothing for All. */
export const stateQuery = (state: OrderState | null): Record<string, string> => (state ? { state } : {});

const camel = (value: string) => value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** The message key of a state (`pending_payment` is `pendingPayment`; `null` is All). */
export const orderStateKey = (state: OrderState | null): string => (state ? camel(state) : "all");

/** The message key of a payment label (`awaiting_payment` is `awaitingPayment`). */
export const paymentLabelKey = (label: string): string => camel(label);
