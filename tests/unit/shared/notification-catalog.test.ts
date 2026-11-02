// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ATTENTION_TYPES,
  SMS_TEMPLATE_CONFIG_KEYS,
  SMS_TEMPLATES,
  attentionDedupeKey,
  attentionLink,
  attentionPermission,
  attentionSource,
  renderCopy,
  smsDedupeKey,
  smsTemplateEnvName,
} from "../../../shared/constants/notification-catalog";
import { formatSmsTokens } from "../../../shared/utils/notification-tokens";
import { PERMISSION_KEYS } from "../../../shared/constants/permissions";

// Notifications spec, "Customer transactional SMS" and "Actionable admin queues": the two catalogs.
describe("customer SMS catalog", () => {
  it("has exactly the eight order templates with their tokens in order", () => {
    const tokens = Object.fromEntries(Object.entries(SMS_TEMPLATES).map(([key, template]) => [key, template.tokens]));
    expect(tokens).toEqual({
      "order.paid": ["number", "total"],
      "order.shipped": ["number", "trackingCode"],
      "order.shipped_untracked": ["number"],
      "order.delivered": ["number"],
      "order.cancellation_approved": ["number"],
      "order.cancellation_rejected": ["number"],
      "order.refund_details_needed": ["number"],
      "order.refund_completed": ["number", "amount"],
    });
  });

  it("never passes more than the three provider tokens", () => {
    for (const template of Object.values(SMS_TEMPLATES)) expect(template.tokens.length).toBeLessThanOrEqual(3);
  });

  it("gives every template fa and en copy that uses exactly its tokens", () => {
    for (const [key, template] of Object.entries(SMS_TEMPLATES)) {
      for (const locale of ["fa", "en"] as const) {
        const used = [...template.copy[locale].matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
        expect(used.sort(), `${key} ${locale}`).toEqual(template.tokens.map((_, index) => index + 1));
      }
    }
  });

  it("renders the draft English copy from the spec", () => {
    expect(renderCopy(SMS_TEMPLATES["order.paid"].copy.en, ["100001", "1,250,000"])).toBe("Order 100001 is confirmed. Paid: 1,250,000 Toman.");
    expect(renderCopy(SMS_TEMPLATES["order.shipped"].copy.en, ["100001", "RR123"])).toBe("Order 100001 has shipped. Tracking code: RR123.");
    expect(renderCopy(SMS_TEMPLATES["order.shipped_untracked"].copy.en, ["100001"])).toBe("Order 100001 has shipped.");
  });

  it("never carries the cancellation rejection reason in either locale", () => {
    const rejected = SMS_TEMPLATES["order.cancellation_rejected"];
    expect(rejected.tokens).toEqual(["number"]);
    for (const copy of Object.values(rejected.copy)) expect(copy).not.toMatch(/reason:|دلیل:/i);
  });

  it("shares one dedupe key between the two shipped variants so an order sends one shipped SMS", () => {
    expect(smsDedupeKey("order.shipped", { orderId: "o1" })).toBe("sms:order.shipped:o1");
    expect(smsDedupeKey("order.shipped_untracked", { orderId: "o1" })).toBe("sms:order.shipped:o1");
  });

  it("keys each event on its own source", () => {
    expect(smsDedupeKey("order.paid", { orderId: "o1" })).toBe("sms:order.paid:o1");
    expect(smsDedupeKey("order.delivered", { orderId: "o1" })).toBe("sms:order.delivered:o1");
    expect(smsDedupeKey("order.cancellation_approved", { requestId: "r1" })).toBe("sms:order.cancellation_approved:r1");
    expect(smsDedupeKey("order.cancellation_rejected", { requestId: "r1" })).toBe("sms:order.cancellation_rejected:r1");
    expect(smsDedupeKey("order.refund_details_needed", { refundId: "f1" })).toBe("sms:order.refund_details_needed:refund:f1");
    expect(smsDedupeKey("order.refund_details_needed", { caseId: "c1" })).toBe("sms:order.refund_details_needed:case:c1");
    expect(smsDedupeKey("order.refund_completed", { refundId: "f1" })).toBe("sms:order.refund_completed:refund:f1");
    expect(smsDedupeKey("order.refund_completed", { caseId: "c1" })).toBe("sms:order.refund_completed:case:c1");
  });

  it("maps every event to its deployment variable per locale, including the two new ones", () => {
    expect(smsTemplateEnvName("otp", "fa")).toBe("NUXT_SMS_TEMPLATE_OTP_FA");
    expect(smsTemplateEnvName("orderShippedUntracked", "en")).toBe("NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_EN");
    expect(smsTemplateEnvName("refundDetailsNeeded", "fa")).toBe("NUXT_SMS_TEMPLATE_REFUND_DETAILS_NEEDED_FA");
    expect(SMS_TEMPLATE_CONFIG_KEYS).toHaveLength(9);
    const example = readFileSync(".env.example", "utf8");
    for (const key of SMS_TEMPLATE_CONFIG_KEYS) {
      for (const locale of ["fa", "en"] as const) expect(example, smsTemplateEnvName(key, locale)).toContain(`${smsTemplateEnvName(key, locale)}=`);
    }
    for (const template of Object.values(SMS_TEMPLATES)) expect(SMS_TEMPLATE_CONFIG_KEYS).toContain(template.configKey);
  });
});

describe("SMS token formatting", () => {
  it("uses Persian digits and the Persian thousands separator for fa", () => {
    expect(formatSmsTokens("order.paid", { number: 100001, total: 1250000 }, "fa")).toEqual(["۱۰۰۰۰۱", "۱٬۲۵۰٬۰۰۰"]);
  });

  it("uses Western digits and commas for en", () => {
    expect(formatSmsTokens("order.paid", { number: 100001, total: 1250000 }, "en")).toEqual(["100001", "1,250,000"]);
    expect(formatSmsTokens("order.refund_completed", { number: 100002, amount: 980 }, "en")).toEqual(["100002", "980"]);
  });

  it("shows an order number as plain digits and a tracking code exactly as typed", () => {
    expect(formatSmsTokens("order.shipped", { number: 100001, trackingCode: "RR 123456789 IR" }, "fa")).toEqual(["۱۰۰۰۰۱", "RR 123456789 IR"]);
    expect(formatSmsTokens("order.shipped", { number: 100001, trackingCode: "۱۲۳abc" }, "en")).toEqual(["100001", "۱۲۳abc"]);
  });

  it("returns only the template's tokens, in order", () => {
    expect(formatSmsTokens("order.delivered", { number: 100003, total: 5, trackingCode: "x" }, "en")).toEqual(["100003"]);
  });

  it("fails loudly when a token value is missing, instead of queueing an empty token", () => {
    expect(() => formatSmsTokens("order.shipped", { number: 100001 }, "en")).toThrow(/trackingCode/);
  });
});

describe("admin attention catalog", () => {
  it("has the seven attention types", () => {
    expect(Object.keys(ATTENTION_TYPES).sort()).toEqual(
      ["cancellation.requested", "order.awaiting_processing", "reconciliation.needs_review", "refund.awaiting_completion", "refund.details_added", "review.awaiting_moderation", "contact.message_waiting"].sort(),
    );
  });

  it("resolves permission, link and dedupe key per type", () => {
    expect(attentionPermission("order.awaiting_processing", { orderId: "o1" })).toBe("manage-order-fulfillment");
    expect(attentionLink("order.awaiting_processing", { orderId: "o1" })).toBe("/admin/orders/o1");
    expect(attentionDedupeKey("order.awaiting_processing", { orderId: "o1" })).toBe("attention:order-paid:o1");

    expect(attentionPermission("cancellation.requested", { requestId: "r1", orderId: "o1" })).toBe("review-cancellation-requests");
    expect(attentionLink("cancellation.requested", { requestId: "r1", orderId: "o1" })).toBe("/admin/orders/o1");
    expect(attentionDedupeKey("cancellation.requested", { requestId: "r1", orderId: "o1" })).toBe("attention:cancellation:r1");

    expect(attentionPermission("refund.awaiting_completion", { orderId: "o1" })).toBe("issue-refunds");
    expect(attentionLink("refund.awaiting_completion", { orderId: "o1" })).toBe("/admin/orders/o1");
    expect(attentionDedupeKey("refund.awaiting_completion", { orderId: "o1" })).toBe("attention:refund:o1");

    expect(attentionPermission("reconciliation.needs_review", { caseId: "c1" })).toBe("resolve-payment-reconciliation");
    expect(attentionLink("reconciliation.needs_review", { caseId: "c1" })).toBe("/admin/payment-reconciliation?case=c1");
    expect(attentionDedupeKey("reconciliation.needs_review", { caseId: "c1" })).toBe("attention:case:c1");

    expect(attentionPermission("review.awaiting_moderation", { reviewId: "v1" })).toBe("moderate-reviews");
    expect(attentionLink("review.awaiting_moderation", { reviewId: "v1" })).toBe("/admin/reviews?review=v1");
    expect(attentionDedupeKey("review.awaiting_moderation", { reviewId: "v1" })).toBe("attention:review:v1");

    expect(attentionPermission("contact.message_waiting", { messageId: "m1" })).toBe("manage-shop-content");
    expect(attentionLink("contact.message_waiting", { messageId: "m1" })).toBe("/admin/shop-content?tab=messages&message=m1");
    expect(attentionDedupeKey("contact.message_waiting", { messageId: "m1" })).toBe("attention:contact-message:m1");
    expect(attentionSource("contact.message_waiting", { messageId: "m1" })).toEqual({ type: "contact_message", id: "m1" });
  });

  it("gives a contact message item no tokens and the generic copy, so no personal detail can reach a message", () => {
    const definition = ATTENTION_TYPES["contact.message_waiting"];
    expect(definition.tokens).toEqual([]);
    expect(definition.copy.en).toBe("A contact message is waiting for a reply.");
    expect(definition.title.en).toBe("Contact message waiting");
    expect(definition.copy.fa).not.toMatch(/\{\d\}/);
  });

  it("splits refund.details_added between a refund and a reconciliation return", () => {
    const refund = { orderId: "o1", refundId: "f1" };
    const returned = { caseId: "c1" };
    expect(attentionPermission("refund.details_added", refund)).toBe("issue-refunds");
    expect(attentionLink("refund.details_added", refund)).toBe("/admin/orders/o1");
    expect(attentionDedupeKey("refund.details_added", refund)).toBe("attention:details:refund:f1");
    expect(attentionPermission("refund.details_added", returned)).toBe("resolve-payment-reconciliation");
    expect(attentionLink("refund.details_added", returned)).toBe("/admin/payment-reconciliation?case=c1");
    expect(attentionDedupeKey("refund.details_added", returned)).toBe("attention:details:case:c1");
  });

  it("only names permissions that exist, and gives at most three non-personal tokens with fa and en copy", () => {
    const known = new Set<string>(PERMISSION_KEYS);
    for (const [type, definition] of Object.entries(ATTENTION_TYPES)) {
      expect(definition.tokens.length, type).toBeLessThanOrEqual(3);
      for (const name of definition.tokens) expect(["orderNumber", "amount", "caseType", "perfumeNameFa", "perfumeNameEn"], `${type}:${name}`).toContain(name);
      // A copy uses only tokens the type has; the review type stores both perfume names and each locale shows its own.
      for (const locale of ["fa", "en"] as const) {
        const used = [...definition.copy[locale].matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
        // A type without tokens has fixed copy; every other type shows at least one token.
        if (definition.tokens.length === 0) expect(used, `${type} ${locale}`).toEqual([]);
        else expect(used.length, `${type} ${locale}`).toBeGreaterThan(0);
        for (const index of used) expect(index, `${type} ${locale}`).toBeLessThanOrEqual(definition.tokens.length);
      }
    }
    for (const permission of ["manage-order-fulfillment", "review-cancellation-requests", "issue-refunds", "resolve-payment-reconciliation", "moderate-reviews", "manage-shop-content"]) {
      expect(known.has(permission)).toBe(true);
    }
  });
});
