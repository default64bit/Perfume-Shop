// Event sentences (admin-audit-log spec "Event sentences"): fifteen actions read as one sentence instead of the
// fallback. Everything here works from an ALLOW-LIST: the server reads only these summary fields into an item's
// `facts`, so a sentence (and the list response) can never carry free text an admin typed, a phone number or a
// balance. The typed function returns the message variant and its parameter values; the client formats amounts and
// names and fills in `{actor}` and `{target}`.
export type AuditTargetType = "user" | "role" | "order";
export interface AuditTarget {
  type: AuditTargetType;
  id: string;
}

export type AuditFacts = Record<string, number | string | boolean | null | Record<string, number | null>>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRACKING_MAX = 100;
const amount = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, TRACKING_MAX) : null);
const pickAmounts = (value: unknown, keys: readonly string[]): Record<string, number | null> | null => {
  if (!isRecord(value)) return null;
  const picked: Record<string, number | null> = {};
  for (const key of keys) if (key in value) picked[key] = amount(value[key]);
  return picked;
};

const DELIVERY_KEYS = ["deliveryFeeToman", "freeDeliveryThresholdToman"] as const;
const GIFT_WRAP_KEYS = ["giftWrapFeeToman"] as const;

/** Which actions have a sentence at all: the fifteen. Any other action uses the fallback. */
export const SENTENCE_ACTIONS = [
  "wallet.adjust",
  "refund_destination.reveal",
  "refund.wallet",
  "refund.record_transfer",
  "reconciliation.resolve",
  "order.ship",
  "order.update_tracking",
  "shop_settings.update_delivery",
  "shop_settings.update_gift_wrap",
  "shop_settings.update_tracking",
  "user.disable",
  "user.enable",
  "user.promote",
  "user.demote",
  "role.update",
] as const;
export type SentenceAction = (typeof SENTENCE_ACTIONS)[number];
export const hasSentence = (action: string): action is SentenceAction => (SENTENCE_ACTIONS as readonly string[]).includes(action);

/** The allow-listed fields of a change summary for a sentence action; null for an action without a sentence. */
export function auditFactsOf(action: string, summary: unknown): AuditFacts | null {
  if (!hasSentence(action)) return null;
  const s = isRecord(summary) ? summary : {};
  switch (action) {
    case "wallet.adjust":
    case "refund.wallet":
    case "refund.record_transfer":
      return { amountToman: amount(s.amountToman) };
    case "reconciliation.resolve":
      return { resolution: text(s.resolution), confirmedAmountToman: amount(s.confirmedAmountToman) };
    case "order.ship":
      return { trackingCode: text(s.trackingCode) };
    case "order.update_tracking":
      return { old: text(s.old), new: text(s.new) };
    case "shop_settings.update_delivery":
      return { old: pickAmounts(s.old, DELIVERY_KEYS), new: pickAmounts(s.new, DELIVERY_KEYS) };
    case "shop_settings.update_gift_wrap":
      return { old: pickAmounts(s.old, GIFT_WRAP_KEYS), new: pickAmounts(s.new, GIFT_WRAP_KEYS) };
    case "shop_settings.update_tracking": {
      // Whether a prefix was set before and after; the URL itself is never read.
      const set = (side: unknown) => (isRecord(side) && "trackingUrlPrefix" in side ? side.trackingUrlPrefix !== null : null);
      return { oldSet: set(s.old), newSet: set(s.new) };
    }
    case "role.update":
      return { addedCount: Array.isArray(s.added) ? s.added.length : 0, removedCount: Array.isArray(s.removed) ? s.removed.length : 0 };
    default:
      return {};
  }
}

const uuid = (value: unknown): string | null => (typeof value === "string" && UUID.test(value) ? value : null);

/** The record a sentence names, from the entity id or an allow-listed summary field; null when the event has no reference. */
export function auditTargetOf(action: string, entityId: string | null, summary: unknown): AuditTarget | null {
  const s = isRecord(summary) ? summary : {};
  const make = (type: AuditTargetType, id: string | null): AuditTarget | null => (id ? { type, id } : null);
  switch (action) {
    case "wallet.adjust":
      return make("user", uuid(s.userId));
    case "refund_destination.reveal":
    case "reconciliation.resolve":
      return make("order", uuid(s.orderId));
    case "refund.wallet":
    case "refund.record_transfer":
    case "order.ship":
    case "order.update_tracking":
      return make("order", uuid(entityId));
    case "user.disable":
    case "user.enable":
    case "user.promote":
    case "user.demote":
      return make("user", uuid(entityId));
    case "role.update":
      return make("role", uuid(entityId));
    default:
      return null;
  }
}

/** The message variants of each sentence and the parameters each may use besides `actor` (always) and `target` (when listed). */
export const SENTENCE_VARIANTS: Record<SentenceAction, Record<string, readonly string[]>> = {
  "wallet.adjust": { credit: ["target", "amount"], debit: ["target", "amount"] },
  "refund_destination.reveal": { default: ["target"] },
  "refund.wallet": { default: ["target", "amount"] },
  "refund.record_transfer": { default: ["target", "amount"] },
  "reconciliation.resolve": { walletCredit: ["amount"], manualReturn: ["target", "amount"], noFundsReceived: ["target"] },
  "order.ship": { withCode: ["target", "tracking"], withoutCode: ["target"] },
  "order.update_tracking": { set: ["target", "tracking"], changed: ["target", "from", "tracking"], cleared: ["target"] },
  "shop_settings.update_delivery": { fee: ["from", "to"], threshold: ["from", "to"], both: ["from", "to", "thresholdFrom", "thresholdTo"] },
  "shop_settings.update_gift_wrap": { changed: ["from", "to"], on: ["to"], off: ["from"] },
  "shop_settings.update_tracking": { set: [], changed: [], cleared: [] },
  "user.disable": { default: ["target"] },
  "user.enable": { default: ["target"] },
  "user.promote": { default: ["target"] },
  "user.demote": { default: ["target"] },
  "role.update": { default: ["target", "added", "removed"] },
};

export type SentenceParams = Record<string, number | string | null>;
export interface Sentence {
  action: SentenceAction;
  variant: string;
  /** Raw values: Toman amounts as numbers (`null` = not set), counts, tracking codes. The client formats them. */
  params: SentenceParams;
}

/** The variant and parameter values of an event's sentence, or null when the action has none or its facts are unusable. */
export function auditSentenceOf(action: string, facts: AuditFacts | null): Sentence | null {
  if (!hasSentence(action) || !facts) return null;
  const make = (variant: string, params: SentenceParams = {}): Sentence => ({ action, variant, params });
  const side = (value: unknown, key: string): number | null => (isRecord(value) && typeof value[key] === "number" ? (value[key] as number) : null);
  switch (action) {
    case "wallet.adjust": {
      const value = facts.amountToman;
      return typeof value === "number" ? make(value < 0 ? "debit" : "credit", { amount: Math.abs(value) }) : null;
    }
    case "refund.wallet":
    case "refund.record_transfer":
      return typeof facts.amountToman === "number" ? make("default", { amount: facts.amountToman }) : null;
    case "reconciliation.resolve": {
      const amountToman = facts.confirmedAmountToman;
      if (facts.resolution === "wallet_credit" && typeof amountToman === "number") return make("walletCredit", { amount: amountToman });
      if (facts.resolution === "manual_return" && typeof amountToman === "number") return make("manualReturn", { amount: amountToman });
      return facts.resolution === "no_funds_received" ? make("noFundsReceived") : null;
    }
    case "order.ship":
      return typeof facts.trackingCode === "string" ? make("withCode", { tracking: facts.trackingCode }) : make("withoutCode");
    case "order.update_tracking": {
      const { old: previous, new: next } = facts;
      if (typeof next !== "string") return make("cleared");
      return typeof previous === "string" ? make("changed", { from: previous, tracking: next }) : make("set", { tracking: next });
    }
    case "shop_settings.update_delivery": {
      const feeChanged = isRecord(facts.new) && "deliveryFeeToman" in facts.new;
      const thresholdChanged = isRecord(facts.new) && "freeDeliveryThresholdToman" in facts.new;
      const fee = { from: side(facts.old, "deliveryFeeToman"), to: side(facts.new, "deliveryFeeToman") };
      const threshold = { from: side(facts.old, "freeDeliveryThresholdToman"), to: side(facts.new, "freeDeliveryThresholdToman") };
      if (feeChanged && thresholdChanged) return make("both", { ...fee, thresholdFrom: threshold.from, thresholdTo: threshold.to });
      if (feeChanged) return make("fee", fee);
      return thresholdChanged ? make("threshold", threshold) : null;
    }
    case "shop_settings.update_gift_wrap": {
      if (!isRecord(facts.new) || !("giftWrapFeeToman" in facts.new)) return null;
      const from = side(facts.old, "giftWrapFeeToman");
      const to = side(facts.new, "giftWrapFeeToman");
      if (to === null) return make("off", { from });
      return from === null ? make("on", { to }) : make("changed", { from, to });
    }
    case "shop_settings.update_tracking": {
      if (facts.newSet === false) return make("cleared");
      if (facts.newSet !== true) return null;
      return facts.oldSet === true ? make("changed") : make("set");
    }
    case "role.update":
      return make("default", { added: Number(facts.addedCount ?? 0), removed: Number(facts.removedCount ?? 0) });
    default:
      return make("default");
  }
}
