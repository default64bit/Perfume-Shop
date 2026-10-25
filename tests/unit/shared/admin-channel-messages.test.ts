import { describe, expect, it } from "vitest";
import { classifyTelegramResponse, createTelegramChannel } from "../../../server/notifications/admin-channels";
import type { BotApiResult } from "../../../server/notifications/telegram/client";
import { resolveTelegramConfig } from "../../../server/notifications/telegram/config";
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
  const config = resolveTelegramConfig({ NUXT_TELEGRAM_BOT_TOKEN: "123:secret", NUXT_TELEGRAM_BOT_USERNAME: "shop_bot" });
  const channel = (result: BotApiResult, calls: { method: string; payload: unknown }[] = []) =>
    createTelegramChannel(config, {
      client: { call: async (method, payload) => (calls.push({ method, payload }), result), close: () => undefined },
      pacer: { acquire: async () => undefined },
    });
  const ok: BotApiResult = { kind: "answer", answer: { status: 200, body: { ok: true } } };

  it("posts an HTML sendMessage with previews off, and never puts the token in a result", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payloads are free-form JSON the tests read deeply
    const calls: { method: string; payload: any }[] = [];
    const result = await channel(ok, calls).send({ address: "42", text: "<b>x</b>", eventKey: "review.awaiting_moderation", locale: "en", link: null });
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([{ method: "sendMessage", payload: { chat_id: "42", text: "<b>x</b>", parse_mode: "HTML", link_preview_options: { is_disabled: true } } }]);
  });

  it("adds an Open in admin button for a public link, in the message language, and omits it for localhost or no link", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payloads are free-form JSON the tests read deeply
    const calls: { method: string; payload: any }[] = [];
    const telegram = channel(ok, calls);
    await telegram.send({ address: "42", text: "t", eventKey: "e", locale: "en", link: "https://shop.example.ir/en/admin/reviews?review=1" });
    await telegram.send({ address: "42", text: "t", eventKey: "e", locale: "fa", link: "https://shop.example.ir/admin/reviews?review=1" });
    await telegram.send({ address: "42", text: "t", eventKey: "e", locale: "en", link: "http://localhost:3000/en/admin" });
    await telegram.send({ address: "42", text: "t", eventKey: "e", locale: "en", link: "http://127.0.0.1:3000/en/admin" });
    expect(calls[0]!.payload.reply_markup).toEqual({ inline_keyboard: [[{ text: "Open in admin", url: "https://shop.example.ir/en/admin/reviews?review=1" }]] });
    expect(calls[1]!.payload.reply_markup.inline_keyboard[0][0].text).toBe("باز کردن در پنل");
    expect(calls[2]!.payload).not.toHaveProperty("reply_markup");
    expect(calls[3]!.payload).not.toHaveProperty("reply_markup");
  });

  it("reports a network error as transient without its text", async () => {
    const result = await channel({ kind: "network_error" }).probe();
    expect(result).toEqual({ ok: false, permanent: false, category: "network_error" });
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("renders a bold title line and one detail line, escaped, with the link left to the button", () => {
    const telegram = channel(ok);
    expect(telegram.render("review.awaiting_moderation", ["عطر", "Oud & <b>"], "en", "https://shop.test/en/admin/reviews?review=1")).toBe(
      "<b>Review waiting for moderation</b>\nA review of Oud &amp; &lt;b&gt; is waiting for moderation.",
    );
    expect(telegram.render("review.awaiting_moderation", ["عطر", "Oud"], "fa", null)).toBe("<b>نظر در انتظار بررسی</b>\nنظر جدیدی دربارهٔ عطر در انتظار بررسی است.");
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
