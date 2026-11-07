// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contactMessageSubmitSchema, type ContactMessageSubmit } from "../../shared/schemas/contact-message";
import { createTelegramChannel, setAdminChannels, type AdminNotificationChannel } from "../../server/notifications/admin-channels";
import { resolveTelegramConfig } from "../../server/notifications/telegram/config";
import { processDue } from "../../server/notifications/outbox";
import type { DeliveryResult } from "../../server/notifications/providers";
import { listInbox } from "../../server/services/admin-inbox.service";
import { newContactFormToken, submitContactMessage, SUCCESS } from "../../server/services/contact-messages.service";
import { resolveAttention } from "../../server/services/notification-events.service";
import type { AdminActor } from "../../server/services/authorization";
import { issueContactToken } from "../../server/utils/contact-token";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for sending a Contact message (shop-content spec "Contact messages"): the token window, the
// idempotent submit, the honeypot, the three rate limits, and the inbox item and Telegram alert that carry no personal data.
dbSuite("contact messages", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);

  const SECRET = "s".repeat(40);
  const NOW = new Date("2026-10-26T12:00:00.000Z");
  const SECOND = 1000;
  const HOUR = 60 * 60 * SECOND;
  const deps = () => ({ db: fx.db, now: () => NOW, secret: SECRET });
  const caller = (overrides: { ipHash?: string; userId?: string | null } = {}) => ({ ipHash: "ip-a", userId: null as string | null, ...overrides });

  let counter = 0;
  /** A token issued `ageMs` before NOW. */
  const tokenAged = (ageMs: number, secret = SECRET) => issueContactToken(secret, new Date(NOW.getTime() - ageMs)).token;
  /** A parsed submit body (through the real schema); every call gets a fresh 10-second-old token and its own phone unless told otherwise. */
  const input = (overrides: Record<string, unknown> = {}): ContactMessageSubmit => {
    counter += 1;
    return contactMessageSubmitSchema.parse({
      givenName: "Mina",
      familyName: "Rad",
      phone: `0912${String(1000000 + counter)}`,
      message: "Hello, I have a question about my order.",
      locale: "en",
      token: tokenAged(10 * SECOND),
      ...overrides,
    });
  };
  const send = (body: ContactMessageSubmit = input(), who = caller()) => submitContactMessage(deps(), body, who);
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: Record<string, unknown> }) => error);
  const messages = () => fx.q("SELECT * FROM contact_messages ORDER BY created_at, id");
  const notifications = () => fx.q("SELECT * FROM notifications WHERE type = 'contact.message_waiting' ORDER BY created_at, id");

  // The fixture clears users before each test; a message that names one would restrict that.
  afterEach(async () => {
    setAdminChannels(null);
    for (const table of ["notification_outbox", "admin_notification_reads", "notifications", "contact_messages", "admin_notification_settings", "user_roles", "role_permissions", "roles"]) {
      await fx.q(`DELETE FROM ${table}`);
    }
  });

  describe("storing a message", () => {
    it("keeps a guest's message with its hashed address, canonical phone, language and token id, as new", async () => {
      const body = input({ givenName: "  Ali  Reza ", phone: "۰۹۱۲۳۴۵۶۷۸۹", locale: "fa" });
      expect(await send(body, caller({ ipHash: "hash-1" }))).toEqual(SUCCESS);
      const [row] = await messages();
      expect(row).toMatchObject({
        user_id: null,
        given_name: "Ali Reza",
        family_name: "Rad",
        phone_e164: "+989123456789",
        body: "Hello, I have a question about my order.",
        locale: "fa",
        ip_hash: "hash-1",
        status: "new",
        handled_at: null,
        handled_by: null,
        personal_purged_at: null,
      });
      expect(row!.token_id).toMatch(/^[A-Za-z0-9_-]{16,}$/);
      expect(row!.created_at.toISOString()).toBe(NOW.toISOString());
    });

    it("links a signed-in sender's account", async () => {
      const user = await access.user();
      await send(input(), caller({ userId: user.id }));
      expect((await messages())[0]!.user_id).toBe(user.id);
    });

    it("accepts the longest names and message and the shortest message", async () => {
      await send(input({ givenName: "a".repeat(50), familyName: "b".repeat(50), message: "m".repeat(1000) }));
      await send(input({ message: "m".repeat(10) }));
      expect(await messages()).toHaveLength(2);
    });

    it("issues a token the submit accepts after the minimum age", async () => {
      const issued = newContactFormToken({ now: () => new Date(NOW.getTime() - 5 * SECOND), secret: SECRET });
      expect(new Date(issued.issuedAt).getTime()).toBe(NOW.getTime() - 5 * SECOND);
      expect(await send(input({ token: issued.token }))).toEqual(SUCCESS);
    });
  });

  describe("the token window", () => {
    it("refuses a token younger than 3 seconds, neutrally, and stores nothing", async () => {
      expect(await failure(send(input({ token: tokenAged(3 * SECOND - 1) })))).toMatchObject({ statusCode: 422, data: { code: "contact_too_fast" } });
      expect(await messages()).toHaveLength(0);
      expect(await notifications()).toHaveLength(0);
    });

    it("accepts a token of exactly 3 seconds and one of exactly 2 hours", async () => {
      await send(input({ token: tokenAged(3 * SECOND) }));
      await send(input({ token: tokenAged(2 * HOUR) }));
      expect(await messages()).toHaveLength(2);
    });

    it("refuses a token older than 2 hours as expired", async () => {
      expect(await failure(send(input({ token: tokenAged(2 * HOUR + 1) })))).toMatchObject({ statusCode: 422, data: { code: "contact_token_expired" } });
      expect(await messages()).toHaveLength(0);
    });

    it("refuses a token signed with another secret, a made-up token and one with an edited time", async () => {
      expect(await failure(send(input({ token: tokenAged(10 * SECOND, "x".repeat(40)) })))).toMatchObject({ statusCode: 422, data: { code: "contact_token_invalid" } });
      expect(await failure(send(input({ token: "not-a-token" })))).toMatchObject({ data: { code: "contact_token_invalid" } });
      const [version, id, issued, signature] = tokenAged(10 * SECOND).split(".") as [string, string, string, string];
      expect(await failure(send(input({ token: [version, id, String(Number(issued) + 3 * HOUR), signature].join(".") })))).toMatchObject({ data: { code: "contact_token_invalid" } });
      expect(await messages()).toHaveLength(0);
    });
  });

  describe("idempotency", () => {
    it("answers a retry with the same success and keeps one row and one inbox item", async () => {
      const body = input();
      expect(await send(body)).toEqual(SUCCESS);
      expect(await send(body)).toEqual(SUCCESS);
      expect(await send(body)).toEqual(SUCCESS);
      expect(await messages()).toHaveLength(1);
      expect(await notifications()).toHaveLength(1);
    });

    it("answers a retry of an old token after it expired with the same success", async () => {
      const body = input({ token: tokenAged(2 * HOUR - SECOND) });
      await send(body);
      const later = { db: fx.db, now: () => new Date(NOW.getTime() + 5 * HOUR), secret: SECRET };
      expect(await submitContactMessage(later, body, caller())).toEqual(SUCCESS);
      expect(await messages()).toHaveLength(1);
    });

    it("answers a retry even when the sender is now over a limit", async () => {
      const first = input({ phone: "09121110000" });
      await send(first);
      await send(input({ phone: "09121110000" }));
      await send(input({ phone: "09121110000" }));
      expect(await failure(send(input({ phone: "09121110000" })))).toMatchObject({ statusCode: 429 });
      expect(await send(first)).toEqual(SUCCESS);
      expect(await messages()).toHaveLength(3);
    });

    it("stores one row and raises one inbox item for parallel duplicates of the same token", async () => {
      const body = input();
      const results = await Promise.all(Array.from({ length: 6 }, () => failure(send(body))));
      expect(results.every((result) => result === null)).toBe(true);
      expect(await messages()).toHaveLength(1);
      expect(await notifications()).toHaveLength(1);
    });
  });

  describe("the honeypot", () => {
    it("answers like a success, stores and raises nothing, and leaves the token unused", async () => {
      const body = input({ website: "http://spam.example" });
      expect(await send(body)).toEqual(SUCCESS);
      expect(await messages()).toHaveLength(0);
      expect(await notifications()).toHaveLength(0);
      expect(await send({ ...body, website: "" })).toEqual(SUCCESS);
      expect(await messages()).toHaveLength(1);
    });

    it("is answered before the token is even looked at", async () => {
      expect(await send(input({ website: "x", token: "garbage" }))).toEqual(SUCCESS);
      expect(await messages()).toHaveLength(0);
    });
  });

  describe("rate limits (3 per hour, 10 per day)", () => {
    /** A stored message from `ageMs` ago for the given keys, as if sent then. */
    const seed = async (count: number, ageMs: number, keys: { ipHash?: string; phone?: string; userId?: string }) => {
      for (let i = 0; i < count; i += 1) {
        counter += 1;
        await fx.q(
          "INSERT INTO contact_messages (user_id, given_name, family_name, phone_e164, body, locale, ip_hash, token_id, created_at) VALUES ($1, 'A', 'B', $2, 'seeded message', 'en', $3, $4, $5)",
          [keys.userId ?? null, keys.phone ?? `+98912${String(9000000 + counter)}`, keys.ipHash ?? `seed-${counter}`, `seed-token-${counter}-${Math.random()}`, new Date(NOW.getTime() - ageMs)],
        );
      }
    };
    const limited = (error: Awaited<ReturnType<typeof failure>>) => expect(error).toMatchObject({ statusCode: 429, data: { code: "contact_rate_limited" } });

    it("lets one address send 3 messages in an hour and refuses the fourth", async () => {
      for (let i = 0; i < 3; i += 1) await send(input(), caller({ ipHash: "ip-same" }));
      limited(await failure(send(input(), caller({ ipHash: "ip-same" }))));
      await send(input(), caller({ ipHash: "ip-other" }));
      expect(await messages()).toHaveLength(4);
    });

    it("lets one phone send 3 messages in an hour, from any address, and refuses the fourth", async () => {
      for (let i = 0; i < 3; i += 1) await send(input({ phone: "09125550001" }), caller({ ipHash: `ip-${i}` }));
      limited(await failure(send(input({ phone: "+98 912 555 0001" }), caller({ ipHash: "ip-new" }))));
      await send(input({ phone: "09125550002" }), caller({ ipHash: "ip-new" }));
    });

    it("lets one account send 3 messages in an hour, from any address and phone, and refuses the fourth", async () => {
      const user = await access.user();
      for (let i = 0; i < 3; i += 1) await send(input(), caller({ ipHash: `ip-${i}`, userId: user.id }));
      limited(await failure(send(input(), caller({ ipHash: "ip-fresh", userId: user.id }))));
      await send(input(), caller({ ipHash: "ip-fresh", userId: null }));
    });

    it("refuses the 11th message in a day for each key even when the hour is quiet", async () => {
      await seed(10, 2 * HOUR, { ipHash: "ip-day" });
      limited(await failure(send(input(), caller({ ipHash: "ip-day" }))));
      await seed(10, 2 * HOUR, { phone: "+989125550003" });
      limited(await failure(send(input({ phone: "09125550003" }))));
      const user = await access.user();
      await seed(10, 2 * HOUR, { userId: user.id });
      limited(await failure(send(input(), caller({ userId: user.id }))));
    });

    it("allows the 10th message of a day (9 stored) and counts only the last 24 hours", async () => {
      await seed(9, 2 * HOUR, { ipHash: "ip-nine" });
      await send(input(), caller({ ipHash: "ip-nine" }));
      await seed(10, 24 * HOUR + SECOND, { ipHash: "ip-old" });
      await send(input(), caller({ ipHash: "ip-old" }));
    });

    it("counts only the last hour for the hourly limit: a message exactly an hour old no longer counts", async () => {
      await seed(3, HOUR, { ipHash: "ip-edge" });
      await send(input(), caller({ ipHash: "ip-edge" }));
      await seed(3, HOUR - SECOND, { ipHash: "ip-recent" });
      limited(await failure(send(input(), caller({ ipHash: "ip-recent" }))));
    });

    it("never says how many: a refusal carries only a code and a fixed retry hint", async () => {
      await seed(10, 2 * HOUR, { ipHash: "ip-hint" });
      const error = await failure(send(input(), caller({ ipHash: "ip-hint" })));
      expect(Object.keys(error!.data).sort()).toEqual(["code", "retryAfter"]);
      expect(error!.data.retryAfter).toBe(3600);
      expect(JSON.stringify(error!.data)).not.toMatch(/\b(3|10)\b.*(message|hour|day)/i);
    });

    it("stores exactly 3 when six parallel messages share a phone", async () => {
      const results = await Promise.all(Array.from({ length: 6 }, (_, i) => failure(send(input({ phone: "09125550009" }), caller({ ipHash: `ip-par-${i}` })))));
      expect(results.filter((result) => result === null)).toHaveLength(3);
      expect(results.filter((result) => result?.statusCode === 429)).toHaveLength(3);
      expect(await messages()).toHaveLength(3);
      expect(await notifications()).toHaveLength(3);
    });

    it("does not count a refused attempt or a honeypot submit", async () => {
      for (let i = 0; i < 3; i += 1) await send(input({ website: "bot" }), caller({ ipHash: "ip-bot" }));
      for (let i = 0; i < 3; i += 1) await failure(send(input({ token: tokenAged(SECOND) }), caller({ ipHash: "ip-bot" })));
      await send(input(), caller({ ipHash: "ip-bot" }));
      expect(await messages()).toHaveLength(1);
    });
  });

  describe("the admin inbox item", () => {
    it("is written with the message: content permission, no tokens, the message as its source, one per message", async () => {
      await send();
      const [message] = await messages();
      const [item] = await notifications();
      expect(item).toMatchObject({
        type: "contact.message_waiting",
        required_permission: "manage-shop-content",
        source_entity_type: "contact_message",
        source_entity_id: message!.id,
        dedupe_key: attentionDedupeKey("contact.message_waiting", { messageId: message!.id as string }),
        resolved_at: null,
      });
      expect(item!.dedupe_key).toBe(`attention:contact-message:${message!.id}`);
      expect(item!.tokens ?? []).toEqual([]);
    });

    it("rolls the message back when the item cannot be written, so there is never one without the other", async () => {
      await fx.q("DELETE FROM permissions WHERE key = 'manage-shop-content'");
      try {
        expect(await failure(send())).not.toBeNull();
        expect(await messages()).toHaveLength(0);
      } finally {
        await fx.q("INSERT INTO permissions (key) VALUES ('manage-shop-content') ON CONFLICT DO NOTHING");
      }
    });

    it("is resolved by the dedupe key once the message is handled, for every admin", async () => {
      await send();
      const [message] = await messages();
      await fx.db.transaction(async (tx) => {
        expect(await resolveAttention(tx, `attention:contact-message:${message!.id}`)).toBe(true);
      });
      expect((await notifications())[0]!.resolved_at).not.toBeNull();
    });

    it("shows in the inbox of an admin holding the permission, with the Messages link and no tokens, and not in anyone else's", async () => {
      await send();
      const [message] = await messages();
      const holder = await access.admin({ permissions: ["manage-shop-content"] });
      const other = await access.admin({ permissions: ["view-orders"] });
      const actor = (id: string, permissions: string[]): AdminActor => ({ userId: id, isSuper: false, permissions, has: (key) => permissions.includes(key) });
      const seen = await listInbox({ db: fx.db }, actor(holder.id, ["manage-shop-content"]), { tab: "unread", page: 1 });
      expect(seen.items).toHaveLength(1);
      expect(seen.items[0]).toMatchObject({ type: "contact.message_waiting", tokens: [], link: `/admin/shop-content?tab=messages&message=${message!.id}`, resolvedAt: null, read: false });
      expect((await listInbox({ db: fx.db }, actor(other.id, ["view-orders"]), { tab: "unread", page: 1 })).items).toHaveLength(0);
    });
  });

  describe("the Telegram alert", () => {
    // The real Telegram rendering and deep link, with a fake transport: what would be sent is captured, nothing goes out.
    const real = createTelegramChannel(resolveTelegramConfig({ NUXT_TELEGRAM_BOT_TOKEN: "123456:test-token", NUXT_TELEGRAM_BOT_USERNAME: "shop_bot" }));
    const sent: { address: string; text: string; link: string | null }[] = [];
    let outcome: () => DeliveryResult = () => ({ ok: true });
    const addresses = new Map<string, string>();
    const fake: AdminNotificationChannel = {
      key: "telegram",
      availability: () => "operational",
      addressesFor: async (_db, adminUserId) => { const address = addresses.get(adminUserId); return address ? [address] : []; },
      render: real.render,
      send: async (message) => {
        sent.push({ address: message.address, text: message.text, link: message.link ?? null });
        return outcome();
      },
      probe: async () => ({ ok: true }),
    };
    const work = () => processDue({ db: fx.db, sms: { send: async () => ({ ok: true }) }, channels: [fake], workerId: "w1", siteUrl: "https://shop.example" });

    beforeEach(() => {
      setAdminChannels([fake]);
      sent.length = 0;
      addresses.clear();
      outcome = () => ({ ok: true });
    });

    it("carries only the generic copy and the link, never a name, a phone or the text", async () => {
      const admin = await access.admin({ permissions: ["manage-shop-content"] });
      addresses.set(admin.id, "chat-1");
      await send(input({ givenName: "Zahra", familyName: "Karimi", phone: "09127776655", message: "My secret order question, please call me" }));
      const outbox = await fx.q("SELECT * FROM notification_outbox WHERE recipient_user_id IS NOT NULL");
      expect(outbox).toHaveLength(1);
      expect(outbox[0]!.tokens ?? []).toEqual([]);
      await work();
      const [message] = await messages();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.text).toBe("<b>پیام تماس در انتظار پاسخ</b>\nیک پیام تماس منتظر پاسخ است.");
      expect(sent[0]!.link).toBe(`https://shop.example/admin/shop-content?tab=messages&message=${message!.id}`);
      const everything = JSON.stringify({ outbox, sent });
      for (const secret of ["Zahra", "Karimi", "09127776655", "989127776655", "secret order", "call me"]) expect(everything).not.toContain(secret);
    });

    it("uses the English generic sentence for an admin who chose English", async () => {
      const admin = await access.admin({ permissions: ["manage-shop-content"] });
      addresses.set(admin.id, "chat-2");
      await fx.q("INSERT INTO admin_notification_settings (admin_user_id, message_locale) VALUES ($1, 'en')", [admin.id]);
      await send();
      await work();
      expect(sent[0]!.text).toBe("<b>Contact message waiting</b>\nA contact message is waiting for a reply.");
    });

    it("queues nothing for an admin without the permission", async () => {
      const admin = await access.admin({ permissions: ["view-orders"] });
      addresses.set(admin.id, "chat-3");
      await send();
      expect(await fx.q("SELECT 1 FROM notification_outbox WHERE recipient_user_id IS NOT NULL")).toHaveLength(0);
    });

    it("never undoes the message when delivery fails", async () => {
      const admin = await access.admin({ permissions: ["manage-shop-content"] });
      addresses.set(admin.id, "chat-4");
      outcome = () => ({ ok: false, permanent: true, category: "recipient_rejected" });
      await send();
      await work();
      expect(sent).toHaveLength(1);
      expect(await messages()).toHaveLength(1);
      expect((await notifications())[0]!.resolved_at).toBeNull();
    });
  });
});
