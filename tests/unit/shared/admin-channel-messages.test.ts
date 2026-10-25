import { describe, expect, it } from "vitest";
import { classifyTelegramResponse, createTelegramChannel } from "../../../server/notifications/admin-channels";
import { attentionLinkFromSource, renderAttentionText } from "../../../shared/utils/attention-message";

describe("Telegram answers become delivery results", () => {
  it("treats 2xx as delivered", () => expect(classifyTelegramResponse(200, { ok: true })).toEqual({ ok: true }));
  it("treats 401 as a permanent credential failure (it trips the breaker at once)", () =>
    expect(classifyTelegramResponse(401, {})).toEqual({ ok: false, permanent: true, category: "credential_failure" }));
  it("keeps Telegram's retry_after from a 429 as retryAfterSeconds", () =>
    expect(classifyTelegramResponse(429, { parameters: { retry_after: 17 } })).toEqual({ ok: false, permanent: false, category: "rate_limited", retryAfterSeconds: 17 }));
  it("treats a 429 without a hint as plain rate limiting", () => expect(classifyTelegramResponse(429, {})).toEqual({ ok: false, permanent: false, category: "rate_limited" }));
  it("treats a blocked bot or a missing chat as a permanent, recipient-level refusal", () => {
    expect(classifyTelegramResponse(403, {})).toMatchObject({ permanent: true, category: "recipient_rejected" });
    expect(classifyTelegramResponse(400, {})).toMatchObject({ permanent: true, category: "recipient_rejected" });
  });
  it("treats 5xx as transient", () => expect(classifyTelegramResponse(502, {})).toEqual({ ok: false, permanent: false, category: "provider_unavailable" }));
});

describe("the Telegram adapter", () => {
  const channel = (fetchImpl: typeof fetch) => createTelegramChannel({ token: "123:secret", username: "shop_bot", fetch: fetchImpl, apiBaseUrl: "https://bot.test/" });

  it("posts sendMessage with the chat id and text, and never puts the token in a result", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const result = await channel((async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as never).send({ address: "42", text: "hello", eventKey: "review.awaiting_moderation" });
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([{ url: "https://bot.test/bot123:secret/sendMessage", body: { chat_id: "42", text: "hello", disable_web_page_preview: true } }]);
  });

  it("reports a network error as transient without its text", async () => {
    const result = await channel((async () => {
      throw new Error("connect ECONNREFUSED https://bot.test/bot123:secret/getMe");
    }) as never).probe();
    expect(result).toEqual({ ok: false, permanent: false, category: "network_error" });
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("renders the text with the link on its own line, or without a link", () => {
    const telegram = channel(fetch);
    expect(telegram.render("review.awaiting_moderation", ["عطر", "Oud"], "en", "https://shop.test/en/admin/reviews?review=1")).toBe("A review of Oud is waiting for moderation.\nhttps://shop.test/en/admin/reviews?review=1");
    expect(telegram.render("review.awaiting_moderation", ["عطر", "Oud"], "en", null)).toBe("A review of Oud is waiting for moderation.");
  });
});

describe("attention messages for external channels", () => {
  it("formats amounts and order numbers for the reader's locale", () => {
    expect(renderAttentionText("order.awaiting_processing", ["100012", "1250000"], "en")).toBe("Order 100012 is paid and waiting to be processed (1,250,000 Toman).");
    expect(renderAttentionText("order.awaiting_processing", ["100012", "1250000"], "fa")).toBe("سفارش ۱۰۰۰۱۲ پرداخت شده و منتظر پردازش است (۱٬۲۵۰٬۰۰۰ تومان).");
  });
  it("words a reconciliation case type in the reader's language", () => {
    expect(renderAttentionText("reconciliation.needs_review", ["late_success", "5000"], "en")).toBe("A payment needs review (late payment): 5,000 Toman.");
  });
  it("links to the page the source belongs to, or the inbox when the source id is not the page's", () => {
    expect(attentionLinkFromSource("order.awaiting_processing", "order", "o1")).toBe("/admin/orders/o1");
    expect(attentionLinkFromSource("reconciliation.needs_review", "payment_reconciliation_case", "c1")).toBe("/admin/payment-reconciliation?case=c1");
    expect(attentionLinkFromSource("cancellation.requested", "cancellation_request", "r1")).toBe("/admin/notifications");
  });
});
