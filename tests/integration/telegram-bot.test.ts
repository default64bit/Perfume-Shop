// @vitest-environment node
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTelegramChannel, setAdminChannels } from "../../server/notifications/admin-channels";
import { processDue } from "../../server/notifications/outbox";
import { createBot, type Bot } from "../../server/notifications/telegram/bot";
import { createBotApiClient, type BotApiClient } from "../../server/notifications/telegram/client";
import { resolveTelegramConfig } from "../../server/notifications/telegram/config";
import { runTelegramBot } from "../../server/notifications/telegram/poller";
import { invalidateActiveForAdmin } from "../../server/repositories/admin-telegram-bindings.repository";
import { recordNotificationEvent } from "../../server/services/notification-events.service";
import { BOT_COPY } from "../../shared/constants/telegram-copy";
import { createAccessFactory } from "../fixtures/access-factory";
import { contactMessage, privateMessage, startFakeTelegram, type FakeTelegram } from "../fixtures/fake-telegram";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The admin Telegram bot (matrix T1 to T11) on real PostgreSQL, driven by an in-process fake Bot API server reached
// through the same client the worker uses. No live bot, no network beyond 127.0.0.1.
dbSuite("telegram bot", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  let fake: FakeTelegram;
  let client: BotApiClient;
  const logs: Record<string, unknown>[] = [];
  const log = (line: Record<string, unknown>) => void logs.push(line);
  let phones = 0;
  const phone = () => `+98912${String(++phones).padStart(7, "0")}`;

  const config = () => resolveTelegramConfig({ NUXT_TELEGRAM_BOT_TOKEN: fake.token, NUXT_TELEGRAM_BOT_USERNAME: "shop_bot", NUXT_TELEGRAM_API_BASE_URL: fake.url, NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS: "1" });
  const bot = (now: () => number = Date.now): Bot => createBot({ db: fx.db, client, siteUrl: "https://shop.example.ir", username: "shop_bot", log, now, hashSecret: "s" });
  const adminWith = (options: { phone?: string; status?: "active" | "disabled" } = {}) => access.admin({ phone: options.phone ?? phone(), status: options.status, permissions: ["moderate-reviews"] });
  const bindings = (adminId?: string) => fx.q(`SELECT * FROM admin_telegram_bindings ${adminId ? "WHERE admin_user_id = $1" : ""} ORDER BY created_at`, adminId ? [adminId] : []);
  const audit = (action: string) => fx.q("SELECT * FROM admin_audit_events WHERE action = $1 ORDER BY created_at", [action]);
  const lastText = () => String(fake.sent().at(-1)?.payload.text ?? "");
  const until = async (check: () => boolean | Promise<boolean>, ms = 5_000) => {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`condition not reached in time; logs: ${JSON.stringify(logs.slice(-5))}`);
  };

  beforeAll(async () => {
    fake = await startFakeTelegram();
    client = createBotApiClient({ token: fake.token, apiBaseUrl: fake.url, proxyUrl: null, timeoutMs: 3_000 });
  });
  afterAll(async () => {
    client.close();
    await fake.close();
  });
  beforeEach(() => {
    fake.clear();
    logs.length = 0;
  });
  afterEach(async () => {
    setAdminChannels(null);
    for (const table of ["notification_outbox", "admin_notification_reads", "notifications", "notification_channel_health", "admin_telegram_bindings", "admin_notification_channel_preferences", "admin_notification_settings", "user_roles", "role_permissions", "roles"]) {
      await fx.q(`DELETE FROM ${table}`);
    }
  });

  describe("T1: the own contact of an active admin", () => {
    it("creates the binding, removes the keyboard, links the settings page and audits subscribe with safe references only", async () => {
      const admin = await adminWith({ phone: "+989121110001" });
      await bot().handleUpdate(contactMessage(5001, "+989121110001"));
      expect(await bindings(admin.id)).toMatchObject([{ telegram_user_id: "5001", chat_id: "5001", phone_e164: "+989121110001", status: "active" }]);
      const [reply] = fake.sent();
      expect(reply!.payload).toMatchObject({ chat_id: 5001, reply_markup: { remove_keyboard: true } });
      expect(reply!.payload.text).toBe(`${BOT_COPY.en.subscribed}\nhttps://shop.example.ir/en/admin/account/notifications`);
      const [event] = await audit("telegram-binding.subscribe");
      expect(event).toMatchObject({ actor_user_id: admin.id, entity_type: "admin_telegram_binding", outcome: "success" });
      expect(event!.change_summary).toEqual({ adminId: admin.id, bindingId: (await bindings(admin.id))[0]!.id });
      expect(JSON.stringify(event)).not.toContain("+98912");
    });

    it("answers in Persian for a Persian Telegram client, with the unprefixed Persian link", async () => {
      await adminWith({ phone: "+989121110002" });
      await bot().handleUpdate(contactMessage(5002, "+989121110002", 5002, "fa-IR"));
      expect(lastText()).toBe(`${BOT_COPY.fa.subscribed}\nhttps://shop.example.ir/admin/account/notifications`);
    });

    it("sends the greeting and the share-contact keyboard on /start, in the user's Telegram language", async () => {
      await bot().handleUpdate(privateMessage(5003, { text: "/start connect" }, "fa"));
      expect(fake.sent()[0]!.payload).toMatchObject({ text: BOT_COPY.fa.greeting, reply_markup: { keyboard: [[{ text: BOT_COPY.fa.sharePhone, request_contact: true }]], one_time_keyboard: true } });
      await bot().handleUpdate(privateMessage(5003, { text: "/start@shop_bot" }, "de"));
      expect(fake.sent()[1]!.payload.text).toBe(BOT_COPY.en.greeting);
    });

    it("is idempotent: a repeated contact from the same account changes and audits nothing more", async () => {
      const admin = await adminWith({ phone: "+989121110003" });
      const b = bot();
      await b.handleUpdate(contactMessage(5004, "+989121110003"));
      await b.handleUpdate(contactMessage(5004, "+989121110003"));
      expect(await bindings(admin.id)).toHaveLength(1);
      expect(await audit("telegram-binding.subscribe")).toHaveLength(1);
      expect(fake.sent()).toHaveLength(2);
    });
  });

  describe("T2: contacts that are not the sender's own, and chats that are not private", () => {
    it("refuses a foreign contact and one with no user_id, with the own-contact reply and no binding", async () => {
      await adminWith({ phone: "+989121110004" });
      await bot().handleUpdate(contactMessage(5005, "+989121110004", 9999));
      await bot().handleUpdate(contactMessage(5005, "+989121110004", null));
      expect(await bindings()).toHaveLength(0);
      expect(fake.sent().map((call) => call.payload.text)).toEqual([BOT_COPY.en.notOwnContact, BOT_COPY.en.notOwnContact]);
    });

    it("ignores a contact in a group chat, and other update types", async () => {
      await adminWith({ phone: "+989121110005" });
      const group = contactMessage(5006, "+989121110005");
      group.message.chat = { id: -100, type: "group" } as never;
      await bot().handleUpdate(group);
      await bot().handleUpdate({ update_id: 1, edited_message: { text: "x" } } as never);
      expect(await bindings()).toHaveLength(0);
      expect(fake.sent()).toHaveLength(0);
    });

    it("answers other private messages with a help hint", async () => {
      await bot().handleUpdate(privateMessage(5007, { text: "hello" }));
      expect(lastText()).toBe(BOT_COPY.en.hint);
    });
  });

  describe("T3: non-admin, unknown and disabled numbers get the same neutral reply", () => {
    it("never reveals which case it was, writes one log line with a hashed id and no phone, and no audit row", async () => {
      const shopper = await access.user({ phone: "+989121110006" });
      const disabled = await adminWith({ phone: "+989121110007", status: "disabled" });
      expect(shopper.id).not.toBe(disabled.id);
      const b = bot();
      await b.handleUpdate(contactMessage(5008, "+989121110006"));
      await b.handleUpdate(contactMessage(5009, "+989121110007"));
      await b.handleUpdate(contactMessage(5010, "+989129999999"));
      expect(fake.sent().map((call) => call.payload.text)).toEqual(Array(3).fill(BOT_COPY.en.neutralRefusal));
      expect(await bindings()).toHaveLength(0);
      expect(await audit("telegram-binding.subscribe")).toHaveLength(0);
      const refusals = logs.filter((line) => line.event === "telegram_subscribe_refused");
      expect(refusals).toHaveLength(3);
      expect(JSON.stringify(refusals)).not.toMatch(/98912|5008|5009|5010/);
      expect(new Set(refusals.map((line) => line.telegramUser)).size).toBe(3);
    });
  });

  describe("T4: phone formats", () => {
    it.each([
      ["+989121110008", "+989121110021"],
      ["989121110008", "989121110022"],
      ["09121110008", "09121110023"],
      ["9121110008", "9121110024"],
      ["00989121110008", "00989121110025"],
    ])("binds with the shared number written as %s", async (_label, format) => {
      const e164 = `+98${format.slice(-10)}`;
      const admin = await adminWith({ phone: e164 });
      await bot().handleUpdate(contactMessage(5011, format));
      expect(await bindings(admin.id)).toMatchObject([{ phone_e164: e164, status: "active" }]);
    });

    it("refuses something that is not an Iranian mobile", async () => {
      await bot().handleUpdate(contactMessage(5012, "+14155550100"));
      expect(lastText()).toBe(BOT_COPY.en.neutralRefusal);
    });
  });

  describe("T5: rebind", () => {
    it("ends the admin's old binding as rebound, tells the old chat through a system row, and audits rebind", async () => {
      const admin = await adminWith({ phone: "+989121110009" });
      const b = bot();
      await b.handleUpdate(contactMessage(5101, "+989121110009"));
      await b.handleUpdate(contactMessage(5102, "+989121110009"));
      const rows = await bindings(admin.id);
      expect(rows).toMatchObject([{ telegram_user_id: "5101", status: "invalidated", ended_reason: "rebound" }, { telegram_user_id: "5102", status: "active" }]);
      const [system] = await fx.q("SELECT * FROM notification_outbox WHERE event_key = 'telegram.rebound'");
      expect(system).toMatchObject({ channel: "telegram", recipient: "5101", recipient_user_id: null, locale: "fa", status: "queued" });
      expect(await audit("telegram-binding.rebind")).toHaveLength(1);
    });

    it("invalidates a binding the Telegram account held for another admin, first", async () => {
      const first = await adminWith({ phone: "+989121110010" });
      const second = await adminWith({ phone: "+989121110011" });
      const b = bot();
      await b.handleUpdate(contactMessage(5103, "+989121110010"));
      await b.handleUpdate(contactMessage(5103, "+989121110011"));
      expect(await bindings(first.id)).toMatchObject([{ status: "invalidated", ended_reason: "rebound" }]);
      expect(await bindings(second.id)).toMatchObject([{ telegram_user_id: "5103", status: "active" }]);
      expect(await audit("telegram-binding.invalidate")).toHaveLength(1);
    });
  });

  describe("T6: the existing hooks keep invalidating, and the chat is told best effort", () => {
    it("queues the invalidated message and delivers it through the worker", async () => {
      const admin = await adminWith({ phone: "+989121110012" });
      await bot().handleUpdate(contactMessage(5201, "+989121110012"));
      fake.clear();
      await fx.db.transaction((tx) => invalidateActiveForAdmin(tx, admin.id, "disabled", new Date()));
      expect(await bindings(admin.id)).toMatchObject([{ status: "invalidated", ended_reason: "disabled" }]);
      const channel = createTelegramChannel(config(), { client, pacer: { acquire: async () => undefined } });
      expect(await processDue({ db: fx.db, sms: { send: async () => ({ ok: true }) }, channels: [channel], workerId: "w1", log })).toMatchObject({ delivered: 1 });
      expect(fake.sent()).toMatchObject([{ payload: { chat_id: "5201", text: BOT_COPY.fa.invalidated } }]);
    });

    it("skips the message when the channel is switched off", async () => {
      const admin = await adminWith({ phone: "+989121110013" });
      await bot().handleUpdate(contactMessage(5202, "+989121110013"));
      await fx.db.transaction((tx) => invalidateActiveForAdmin(tx, admin.id, "demoted", new Date()));
      const off = createTelegramChannel(resolveTelegramConfig({ NUXT_TELEGRAM_BOT_TOKEN: fake.token, NUXT_TELEGRAM_BOT_USERNAME: "shop_bot", NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED: "false", NUXT_TELEGRAM_API_BASE_URL: fake.url }), { client });
      fake.clear();
      expect(await processDue({ db: fx.db, sms: { send: async () => ({ ok: true }) }, channels: [off], workerId: "w1", log })).toMatchObject({ skipped: 1 });
      expect(fake.sent()).toHaveLength(0);
    });
  });

  describe("T7: /stop, /status, /help", () => {
    it("reports Connected or Not connected without a name or phone, stops with an audit event, and lists the commands", async () => {
      const admin = await access.admin({ phone: "+989121110014", givenName: "Sara", familyName: "Karimi", permissions: ["moderate-reviews"] });
      const b = bot();
      await b.handleUpdate(privateMessage(5301, { text: "/status" }));
      expect(lastText()).toBe(BOT_COPY.en.notConnected);
      await b.handleUpdate(contactMessage(5301, "+989121110014"));
      await b.handleUpdate(privateMessage(5301, { text: "/status" }));
      expect(lastText()).toBe(BOT_COPY.en.connected);
      expect(JSON.stringify(fake.sent())).not.toMatch(/Sara|Karimi|9121110014/);
      await b.handleUpdate(privateMessage(5301, { text: "/stop" }));
      expect(fake.sent().at(-1)!.payload).toMatchObject({ text: BOT_COPY.en.stopped, reply_markup: { remove_keyboard: true } });
      expect(await bindings(admin.id)).toMatchObject([{ status: "stopped", ended_reason: "user_stop" }]);
      expect(await audit("telegram-binding.stop")).toMatchObject([{ actor_user_id: admin.id }]);
      await b.handleUpdate(privateMessage(5301, { text: "/help" }));
      expect(lastText()).toBe(BOT_COPY.en.help);
    });
  });

  describe("T8: rate limits", () => {
    it("refuses the sixth contact in an hour with a reply, and frees the user after it", async () => {
      let now = 1_000_000;
      const b = bot(() => now);
      for (let n = 0; n < 5; n += 1) await b.handleUpdate(contactMessage(5401, "+989129990000", 9));
      expect(fake.sent().map((call) => call.payload.text)).toEqual(Array(5).fill(BOT_COPY.en.notOwnContact));
      await b.handleUpdate(contactMessage(5401, "+989129990000", 9));
      expect(lastText()).toBe(BOT_COPY.en.tooMany);
      now += 3_600_001;
      await b.handleUpdate(contactMessage(5401, "+989129990000", 9));
      expect(lastText()).toBe(BOT_COPY.en.notOwnContact);
    });

    it("refuses the twenty-first update in a minute, replying only once", async () => {
      let now = 2_000_000;
      const b = bot(() => now);
      for (let n = 0; n < 20; n += 1) await b.handleUpdate(privateMessage(5402, { text: "/status" }));
      expect(fake.sent()).toHaveLength(20);
      await b.handleUpdate(privateMessage(5402, { text: "/status" }));
      await b.handleUpdate(privateMessage(5402, { text: "/status" }));
      expect(fake.sent()).toHaveLength(21);
      expect(lastText()).toBe(BOT_COPY.en.tooMany);
      now += 60_001;
      await b.handleUpdate(privateMessage(5402, { text: "/status" }));
      expect(lastText()).toBe(BOT_COPY.en.notConnected);
    });
  });

  describe("delivery errors (T9, T10)", () => {
    const review = () => crypto.randomUUID();
    const emit = (reviewId = review()) =>
      fx.db.transaction((tx) => recordNotificationEvent(tx, { kind: "attention", type: "review.awaiting_moderation", ids: { reviewId }, tokens: { perfumeNameFa: "عطر", perfumeNameEn: "Oud" } }));
    const work = (channel = createTelegramChannel(config(), { client, pacer: { acquire: async () => undefined } })) =>
      processDue({ db: fx.db, sms: { send: async () => ({ ok: true }) }, channels: [channel], workerId: "w1", siteUrl: "https://shop.example.ir", log });
    async function connected(phoneNumber: string, telegramId: number) {
      const admin = await adminWith({ phone: phoneNumber });
      await bot().handleUpdate(contactMessage(telegramId, phoneNumber));
      setAdminChannels([createTelegramChannel(config(), { client, pacer: { acquire: async () => undefined } })]);
      fake.clear();
      return admin;
    }

    it("delivers an HTML message with the Open in admin button to the bound chat", async () => {
      await connected("+989121110015", 5501);
      await emit();
      expect(await work()).toMatchObject({ delivered: 1 });
      const [message] = fake.sent();
      expect(message!.payload).toMatchObject({ chat_id: "5501", parse_mode: "HTML", link_preview_options: { is_disabled: true } });
      expect(message!.payload.text).toBe("<b>نظر در انتظار بررسی</b>\nنظر جدیدی دربارهٔ عطر در انتظار بررسی است.");
      expect(message!.payload.reply_markup.inline_keyboard[0][0]).toMatchObject({ text: BOT_COPY.fa.openInAdmin, url: expect.stringMatching(/^https:\/\/shop\.example\.ir\/admin\/reviews\?review=/) });
    });

    it.each([403, 400])("a %i ends the subscription as blocked_by_user, audited by the system actor, and fails the row for good", async (status) => {
      const admin = await connected(`+98912111${status}0`.slice(0, 13), 5502);
      await emit();
      fake.script("sendMessage", { status, body: { ok: false, error_code: status, description: "Forbidden: bot was blocked by the user" } });
      expect(await work()).toMatchObject({ failed: 1 });
      expect(await bindings(admin.id)).toMatchObject([{ status: "stopped", ended_reason: "blocked_by_user" }]);
      const [event] = await audit("telegram-binding.stop");
      expect(event).toMatchObject({ actor_user_id: null, outcome: "success" });
      expect(JSON.stringify(event)).not.toContain("blocked by the user");
      // The admin is unreachable now: the next event queues nothing for them.
      await emit();
      expect(await fx.q("SELECT 1 FROM notification_outbox WHERE recipient_user_id = $1", [admin.id])).toHaveLength(1);
    });

    it("a 429 waits at least retry_after, longer than the backoff, and does not end the subscription", async () => {
      const admin = await connected("+989121110016", 5503);
      await emit();
      fake.script("sendMessage", { status: 429, body: { ok: false, error_code: 429, parameters: { retry_after: 600 } } });
      expect(await work()).toMatchObject({ retry: 1 });
      const [row] = await fx.q("SELECT * FROM notification_outbox WHERE recipient_user_id = $1", [admin.id]);
      expect(row).toMatchObject({ status: "queued", attempt_count: 1, last_failure_category: "rate_limited" });
      expect(new Date(row!.next_attempt_at as string).getTime()).toBeGreaterThan(Date.now() + 590_000);
      expect(await bindings(admin.id)).toMatchObject([{ status: "active" }]);
    });

    it("a 401 trips the breaker at once, and the queued rows are closed as skipped", async () => {
      await connected("+989121110017", 5504);
      await emit();
      await emit();
      fake.script("sendMessage", { status: 401, body: { ok: false, error_code: 401 } });
      await work();
      expect((await fx.q("SELECT * FROM notification_channel_health WHERE channel = 'telegram'"))[0]).toMatchObject({ status: "degraded", last_failure_category: "credential_failure" });
      expect((await fx.q("SELECT status FROM notification_outbox ORDER BY created_at")).map((row) => row.status).sort()).toEqual(["failed", "skipped"]);
    });
  });

  describe("T11: one consumer per token", () => {
    const pools: Pool[] = [];
    afterEach(async () => {
      for (const pool of pools.splice(0)) await pool.end();
    });
    const url = () => (fx.db.$client as unknown as Pool & { options: { connectionString: string } }).options.connectionString;
    const poller = (stop: AbortController, retryLockMs = 50) => {
      const pool = new Pool({ connectionString: url(), max: 3 });
      pools.push(pool);
      return runTelegramBot({ pool, db: fx.db, config: config(), client, bot: bot(), log, signal: stop.signal, retryLockMs });
    };

    it("lets only the advisory-lock holder poll, handles an update once, and hands over when the holder stops", async () => {
      await adminWith({ phone: "+989121110018" });
      await adminWith({ phone: "+989121110019" });
      const stopA = new AbortController();
      const stopB = new AbortController();
      const a = poller(stopA);
      await until(() => fake.callsOf("getUpdates").length > 0);
      const b = poller(stopB);
      fake.push(contactMessage(5601, "+989121110018"));
      await until(() => fake.sent().length === 1);
      // The second worker never polled: one reply, one setup, and one active binding after it had every chance to double up.
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(fake.sent()).toHaveLength(1);
      expect(fake.callsOf("deleteWebhook")).toHaveLength(1);
      expect(fake.callsOf("setMyCommands")).toHaveLength(3);
      expect(fake.callsOf("getUpdates")[0]!.payload).toEqual({ offset: 0, timeout: 1, allowed_updates: ["message"] });
      expect(await bindings()).toHaveLength(1);

      stopA.abort();
      await a;
      fake.push(contactMessage(5602, "+989121110019"));
      await until(async () => (await bindings()).length === 2);
      stopB.abort();
      await b;
      expect(fake.callsOf("deleteWebhook")).toHaveLength(2);
    });
  });
});
