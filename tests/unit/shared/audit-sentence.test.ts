// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SENTENCE_ACTIONS, SENTENCE_VARIANTS, auditFactsOf, auditSentenceOf, auditTargetOf, hasSentence } from "~~/shared/utils/audit-sentence";

const root = join(__dirname, "../../..");
const load = (name: string) => JSON.parse(readFileSync(join(root, "i18n/locales", `${name}.json`), "utf8")) as Record<string, unknown>;
const lookup = (tree: Record<string, unknown>, path: string) => path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], tree);
const camel = (action: string) => action.replace(/[._-]+(\w)/g, (_, letter: string) => letter.toUpperCase());
const tokens = (message: string) => [...new Set([...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!))];
const UUID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

// One event per variant of every sentence, as the facts function reads it.
const CASES: [string, string, Record<string, unknown>][] = [
  ["wallet.adjust", "credit", { amountToman: 5000, userId: UUID }],
  ["wallet.adjust", "debit", { amountToman: -150000 }],
  ["refund_destination.reveal", "default", { orderId: UUID }],
  ["refund.wallet", "default", { amountToman: 9000 }],
  ["refund.record_transfer", "default", { amountToman: 9000, reference: "SECRET-REF" }],
  ["reconciliation.resolve", "walletCredit", { resolution: "wallet_credit", confirmedAmountToman: 1000, evidenceReference: "EVIDENCE" }],
  ["reconciliation.resolve", "manualReturn", { resolution: "manual_return", confirmedAmountToman: 1000, amountMismatchReason: "REASON" }],
  ["reconciliation.resolve", "noFundsReceived", { resolution: "no_funds_received", confirmedAmountToman: null }],
  ["order.ship", "withCode", { from: "processing", to: "shipped", trackingCode: "RX123" }],
  ["order.ship", "withoutCode", { from: "processing", to: "shipped" }],
  ["order.update_tracking", "set", { old: null, new: "RX1" }],
  ["order.update_tracking", "changed", { old: "RX1", new: "RX2" }],
  ["order.update_tracking", "cleared", { old: "RX1", new: null }],
  ["shop_settings.update_delivery", "fee", { old: { deliveryFeeToman: 50000 }, new: { deliveryFeeToman: 60000 }, revision: 3 }],
  ["shop_settings.update_delivery", "threshold", { old: { freeDeliveryThresholdToman: null }, new: { freeDeliveryThresholdToman: 100 } }],
  ["shop_settings.update_delivery", "both", { old: { deliveryFeeToman: 1, freeDeliveryThresholdToman: 2 }, new: { deliveryFeeToman: 3, freeDeliveryThresholdToman: 4 } }],
  ["shop_settings.update_gift_wrap", "changed", { old: { giftWrapFeeToman: 10 }, new: { giftWrapFeeToman: 20 } }],
  ["shop_settings.update_gift_wrap", "on", { old: { giftWrapFeeToman: null }, new: { giftWrapFeeToman: 20 } }],
  ["shop_settings.update_gift_wrap", "off", { old: { giftWrapFeeToman: 20 }, new: { giftWrapFeeToman: null } }],
  ["shop_settings.update_tracking", "set", { old: { trackingUrlPrefix: null }, new: { trackingUrlPrefix: "https://secret.example/q=" } }],
  ["shop_settings.update_tracking", "changed", { old: { trackingUrlPrefix: "https://a/" }, new: { trackingUrlPrefix: "https://b/" } }],
  ["shop_settings.update_tracking", "cleared", { old: { trackingUrlPrefix: "https://a/" }, new: { trackingUrlPrefix: null } }],
  ["user.disable", "default", { userId: UUID }],
  ["user.enable", "default", {}],
  ["user.promote", "default", { roles: ["x"] }],
  ["user.demote", "default", {}],
  ["role.update", "default", { added: ["a", "b"], removed: ["c"] }],
];

describe("event sentences", () => {
  const en = load("en");
  const fa = load("fa");

  it("covers exactly the fifteen chosen actions and leaves any other on the fallback", () => {
    expect(SENTENCE_ACTIONS).toHaveLength(15);
    expect(hasSentence("brand.create")).toBe(false);
    expect(auditFactsOf("brand.create", { name: "x" })).toBeNull();
    expect(auditSentenceOf("brand.create", {})).toBeNull();
    expect(auditTargetOf("brand.create", UUID, {})).toBeNull();
  });

  it("has an en and an fa message for every variant of every sentence", () => {
    for (const action of SENTENCE_ACTIONS) {
      for (const variant of Object.keys(SENTENCE_VARIANTS[action])) {
        for (const [name, tree] of [["en", en], ["fa", fa]] as const) {
          const message = lookup(tree, `admin.auditLog.sentences.${camel(action)}.${variant}`);
          expect(typeof message === "string" && message.trim() !== "", `${name} ${action}.${variant}`).toBe(true);
        }
      }
    }
  });

  it("uses in every message only parameters the function supplies for that variant, in both languages", () => {
    for (const action of SENTENCE_ACTIONS) {
      for (const [variant, extra] of Object.entries(SENTENCE_VARIANTS[action])) {
        const allowed = new Set(["actor", ...extra]);
        for (const [name, tree] of [["en", en], ["fa", fa]] as const) {
          const message = lookup(tree, `admin.auditLog.sentences.${camel(action)}.${variant}`) as string;
          expect(tokens(message).filter((token) => !allowed.has(token)), `${name} ${action}.${variant}`).toEqual([]);
        }
      }
    }
  });

  it("builds each variant, supplying exactly the parameters it declares", () => {
    const seen = new Set<string>();
    for (const [action, variant, summary] of CASES) {
      const sentence = auditSentenceOf(action, auditFactsOf(action, summary));
      expect(sentence?.variant, `${action} ${JSON.stringify(summary)}`).toBe(variant);
      const declared = SENTENCE_VARIANTS[action as keyof typeof SENTENCE_VARIANTS][variant]!;
      expect(Object.keys(sentence!.params).filter((key) => !declared.includes(key)), `${action}.${variant}`).toEqual([]);
      seen.add(`${action}.${variant}`);
    }
    const all = SENTENCE_ACTIONS.flatMap((action) => Object.keys(SENTENCE_VARIANTS[action]).map((variant) => `${action}.${variant}`));
    expect([...seen].sort()).toEqual(all.sort());
  });

  it("reads amounts by absolute value and the not-set side as null", () => {
    expect(auditSentenceOf("wallet.adjust", auditFactsOf("wallet.adjust", { amountToman: -150000 }))?.params).toEqual({ amount: 150000 });
    expect(auditSentenceOf("shop_settings.update_delivery", auditFactsOf("shop_settings.update_delivery", { old: { deliveryFeeToman: null }, new: { deliveryFeeToman: 60000 } }))?.params).toEqual({ from: null, to: 60000 });
  });

  it("falls back when the facts cannot make a sentence", () => {
    expect(auditSentenceOf("wallet.adjust", auditFactsOf("wallet.adjust", {}))).toBeNull();
    expect(auditSentenceOf("shop_settings.update_delivery", auditFactsOf("shop_settings.update_delivery", { old: {}, new: {} }))).toBeNull();
    expect(auditSentenceOf("reconciliation.resolve", auditFactsOf("reconciliation.resolve", { resolution: "weird" }))).toBeNull();
  });

  it("names the target from the entity id or an allow-listed field, and only a well-formed uuid", () => {
    expect(auditTargetOf("wallet.adjust", "wallet-account", { userId: UUID })).toEqual({ type: "user", id: UUID });
    expect(auditTargetOf("refund_destination.reveal", "dest", { orderId: UUID })).toEqual({ type: "order", id: UUID });
    expect(auditTargetOf("refund_destination.reveal", "dest", {})).toBeNull();
    expect(auditTargetOf("order.ship", UUID, {})).toEqual({ type: "order", id: UUID });
    expect(auditTargetOf("user.demote", UUID, {})).toEqual({ type: "user", id: UUID });
    expect(auditTargetOf("role.update", UUID, {})).toEqual({ type: "role", id: UUID });
    expect(auditTargetOf("role.update", "not-a-uuid", {})).toBeNull();
    expect(auditTargetOf("shop_settings.update_delivery", "1", {})).toBeNull();
  });

  it("lets no summary field outside the allow-list reach the facts", () => {
    const secrets = { evidenceReference: "EVIDENCE-TEXT", amountMismatchReason: "MISMATCH-TEXT", externalReference: "BANK-REF", reason: "WALLET-REASON", balanceAfterToman: 777, balanceBeforeToman: 888, ledgerEntryId: "LEDGER", phoneE164: "+989120000000", refundId: "RID", reference: "REF" };
    for (const [action, , summary] of CASES) {
      const json = JSON.stringify(auditFactsOf(action, { ...summary, ...secrets }));
      for (const secret of ["EVIDENCE-TEXT", "MISMATCH-TEXT", "BANK-REF", "WALLET-REASON", "777", "888", "LEDGER", "+989120000000", "RID", "SECRET-REF", "secret.example"]) expect(json, `${action} leaked ${secret}`).not.toContain(secret);
    }
  });
});
