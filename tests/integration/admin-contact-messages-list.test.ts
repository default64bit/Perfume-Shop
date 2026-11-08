// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { adminContactMessageListQuerySchema } from "../../shared/schemas/admin-contact-messages";
import { listAdminContactMessages } from "../../server/services/admin-contact-messages.service";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import type { AdminActor } from "../../server/services/authorization";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the admin Messages list (admin-shop-content spec "Messages tab", "Messages API"):
// ordering per status, the phone and text search (normalized, escaped), the page boundaries, the counts, purged rows
// and the menu badge's presence rules.
dbSuite("admin contact messages: list", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);

  const BASE = new Date("2026-10-01T10:00:00.000Z");
  const MINUTE = 60 * 1000;
  let counter = 0;

  interface Seed {
    givenName?: string;
    familyName?: string;
    phone?: string;
    body?: string;
    minute?: number;
    handledMinute?: number;
    handledBy?: string;
    userId?: string;
    locale?: "fa" | "en";
    purged?: boolean;
  }
  /** One message `minute` minutes after BASE; handled when `handledMinute` is given. Returns its id. */
  const message = async (o: Seed = {}) => {
    counter += 1;
    const handled = o.handledMinute !== undefined;
    const handler = handled ? (o.handledBy ?? (await access.user({ givenName: "Hana", familyName: "Admin" })).id) : null;
    const [row] = await fx.q(
      `INSERT INTO contact_messages (user_id, given_name, family_name, phone_e164, body, locale, ip_hash, token_id, status, handled_at, handled_by, personal_purged_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'ip-hash', $7, $8, $9, $10, $11, $12) RETURNING id`,
      [
        o.userId ?? null,
        o.purged ? null : (o.givenName ?? "Mina"),
        o.purged ? null : (o.familyName ?? "Rad"),
        o.purged ? null : (o.phone ?? `+98912000${String(1000 + counter)}`),
        o.purged ? null : (o.body ?? "Where is my order?"),
        o.locale ?? "fa",
        `token-${counter}`,
        handled ? "handled" : "new",
        handled ? new Date(BASE.getTime() + o.handledMinute! * MINUTE) : null,
        handler,
        o.purged ? new Date(BASE.getTime() + 500 * MINUTE) : null,
        new Date(BASE.getTime() + (o.minute ?? counter) * MINUTE),
      ],
    );
    return row.id as string;
  };
  const list = (query: Record<string, unknown> = {}) => listAdminContactMessages({ db: fx.db }, adminContactMessageListQuerySchema.parse(query));
  const ids = async (query: Record<string, unknown> = {}) => (await list(query)).items.map((item) => item.id);
  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });

  afterEach(async () => {
    for (const table of ["admin_notification_reads", "notifications", "contact_messages"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  describe("status tabs and ordering", () => {
    it("defaults to New, oldest first, and shows no handled message there", async () => {
      const newest = await message({ minute: 30 });
      const oldest = await message({ minute: 10 });
      const middle = await message({ minute: 20 });
      await message({ minute: 5, handledMinute: 6 });
      expect(await ids()).toEqual([oldest, middle, newest]);
    });

    it("shows Handled with the most recently handled first, whatever the received order", async () => {
      const handledFirst = await message({ minute: 30, handledMinute: 40 });
      const handledLast = await message({ minute: 10, handledMinute: 90 });
      const handledMiddle = await message({ minute: 20, handledMinute: 60 });
      await message({ minute: 1 });
      expect(await ids({ status: "handled" })).toEqual([handledLast, handledMiddle, handledFirst]);
    });

    it("breaks a tie on the time by id, so a page never repeats or skips a row", async () => {
      for (let n = 0; n < 5; n += 1) await message({ minute: 10 });
      const first = await ids();
      expect(first).toHaveLength(5);
      expect(first).toEqual([...first].sort());
    });

    it("rejects an unknown status", () => {
      expect(adminContactMessageListQuerySchema.safeParse({ status: "all" }).success).toBe(false);
    });
  });

  describe("row content", () => {
    it("carries the sender, the signed-in flag, the excerpt, the language and who handled it", async () => {
      const shopper = await access.user();
      const id = await message({ givenName: "Sara", familyName: "Noor", phone: "+989125550931", body: "Line one\nLine two", userId: shopper.id, locale: "en", minute: 1, handledMinute: 15 });
      const { items } = await list({ status: "handled" });
      expect(items).toEqual([
        {
          id,
          status: "handled",
          givenName: "Sara",
          familyName: "Noor",
          phoneE164: "+989125550931",
          signedIn: true,
          excerpt: "Line one\nLine two",
          locale: "en",
          createdAt: new Date(BASE.getTime() + MINUTE).toISOString(),
          handledAt: new Date(BASE.getTime() + 15 * MINUTE).toISOString(),
          handler: { id: expect.any(String), name: "Hana Admin" },
          personalPurgedAt: null,
        },
      ]);
    });

    it("cuts the excerpt at 200 characters and marks a guest", async () => {
      await message({ body: "x".repeat(900) });
      const [item] = (await list()).items;
      expect(item!.excerpt).toBe("x".repeat(200));
      expect(item!.signedIn).toBe(false);
    });

    it("leaves a handler without a profile name null", async () => {
      const bare = await access.user();
      await message({ handledMinute: 5, handledBy: bare.id });
      expect((await list({ status: "handled" })).items[0]!.handler).toEqual({ id: bare.id, name: null });
    });

    it("lists a purged row with no personal field and its purge time, in both statuses", async () => {
      const purgedNew = await message({ purged: true });
      const purgedHandled = await message({ purged: true, handledMinute: 5 });
      const [newItem] = (await list()).items;
      expect(newItem).toMatchObject({ id: purgedNew, givenName: null, familyName: null, phoneE164: null, excerpt: null, signedIn: false });
      expect(newItem!.personalPurgedAt).not.toBeNull();
      expect((await list({ status: "handled" })).items[0]).toMatchObject({ id: purgedHandled, givenName: null, phoneE164: null });
    });
  });

  describe("search", () => {
    it("matches a phone typed in any spelling exactly, mobile or landline", async () => {
      const mobile = await message({ phone: "+989125550931" });
      const landline = await message({ phone: "+982112345678" });
      await message({ phone: "+989125550932" });
      expect(await ids({ q: "09125550931" })).toEqual([mobile]);
      expect(await ids({ q: "۰۹۱۲ ۵۵۵ ۰۹۳۱" })).toEqual([mobile]);
      expect(await ids({ q: "+98 912 555 0931" })).toEqual([mobile]);
      expect(await ids({ q: "021-1234 5678" })).toEqual([landline]);
    });

    it("does not treat a phone as a prefix", async () => {
      await message({ phone: "+989125550931" });
      expect(await ids({ q: "0912555093" })).toEqual([]);
    });

    it("matches names and text with a case-insensitive contains-match", async () => {
      const byGiven = await message({ givenName: "Mina", familyName: "Zed", body: "hello" });
      const byFamily = await message({ givenName: "Ali", familyName: "Minaei", body: "hello" });
      const byText = await message({ givenName: "Ali", familyName: "Zed", body: "Is the MINA perfume in stock?" });
      await message({ givenName: "Ali", familyName: "Zed", body: "nothing here" });
      expect(new Set(await ids({ q: "mina" }))).toEqual(new Set([byGiven, byFamily, byText]));
      expect(await ids({ q: "in stock" })).toEqual([byText]);
    });

    it("unifies Arabic and Persian letters and digits on both sides", async () => {
      const arabic = await message({ givenName: "علي", body: "سفارش ١٢٣" });
      const persian = await message({ givenName: "علی", body: "سفارش ۱۲۳" });
      expect(new Set(await ids({ q: "علی" }))).toEqual(new Set([arabic, persian]));
      expect(new Set(await ids({ q: "علي" }))).toEqual(new Set([arabic, persian]));
      expect(new Set(await ids({ q: "سفارش 123" }))).toEqual(new Set([arabic, persian]));
      expect(new Set(await ids({ q: "۱۲۳" }))).toEqual(new Set([arabic, persian]));
    });

    it("ignores diacritics, zero-width joiners and repeated spaces", async () => {
      const id = await message({ givenName: "José", body: "می‌خواهم   سفارش بدهم" });
      expect(await ids({ q: "jose" })).toEqual([id]);
      expect(await ids({ q: "می خواهم" })).toEqual([]);
      expect(await ids({ q: "میخواهم سفارش" })).toEqual([id]);
    });

    it("treats LIKE metacharacters literally", async () => {
      const percent = await message({ body: "a 100% sure" });
      const underscore = await message({ body: "snake_case here" });
      const backslash = await message({ body: String.raw`path\to` });
      await message({ body: "abc" });
      expect(await ids({ q: "100%" })).toEqual([percent]);
      expect(await ids({ q: "%" })).toEqual([percent]);
      expect(await ids({ q: "_" })).toEqual([underscore]);
      expect(await ids({ q: "a_c" })).toEqual([]);
      expect(await ids({ q: String.raw`\to` })).toEqual([backslash]);
    });

    it("searches inside the chosen status only", async () => {
      const waiting = await message({ body: "the parcel" });
      const done = await message({ body: "the parcel", handledMinute: 9 });
      expect(await ids({ q: "parcel" })).toEqual([waiting]);
      expect(await ids({ q: "parcel", status: "handled" })).toEqual([done]);
    });

    it("never finds a purged row by what it used to hold", async () => {
      await message({ purged: true });
      expect(await ids({ q: "order" })).toEqual([]);
    });

    it("treats a whitespace-only search as no search", async () => {
      const id = await message();
      expect(await ids({ q: "   " })).toEqual([id]);
    });

    it("returns an empty page, not an error, when nothing matches", async () => {
      await message();
      expect(await list({ q: "zzz" })).toMatchObject({ items: [], page: 1, hasNext: false });
    });
  });

  describe("pages", () => {
    const seedMany = async (count: number) => {
      for (let n = 0; n < count; n += 1) await message({ minute: n + 1 });
    };

    it("pages 20 at a time and reports whether a next page exists", async () => {
      await seedMany(45);
      const first = await list();
      expect(first).toMatchObject({ page: 1, pageSize: 20, hasNext: true });
      expect(first.items).toHaveLength(20);
      const second = await list({ page: 2 });
      expect(second).toMatchObject({ page: 2, hasNext: true });
      const third = await list({ page: 3 });
      expect(third).toMatchObject({ page: 3, hasNext: false });
      expect(third.items).toHaveLength(5);
      const all = [...first.items, ...second.items, ...third.items].map((item) => item.id);
      expect(new Set(all).size).toBe(45);
    });

    it("has no next page at exactly 20 rows, and one at 21", async () => {
      await seedMany(20);
      expect(await list()).toMatchObject({ hasNext: false });
      await message({ minute: 99 });
      expect(await list()).toMatchObject({ hasNext: true });
    });

    it("answers a page past the end with the last page", async () => {
      await seedMany(25);
      const result = await list({ page: 9 });
      expect(result.page).toBe(2);
      expect(result.items).toHaveLength(5);
      expect(result.hasNext).toBe(false);
    });

    it("answers page 1 for an empty tab, whatever page was asked", async () => {
      expect(await list({ page: 4 })).toMatchObject({ items: [], page: 1, hasNext: false });
    });

    it("rejects a page below 1 and a non-numeric page", () => {
      expect(adminContactMessageListQuerySchema.safeParse({ page: 0 }).success).toBe(false);
      expect(adminContactMessageListQuerySchema.safeParse({ page: "x" }).success).toBe(false);
    });

    it("pages the search result too", async () => {
      for (let n = 0; n < 22; n += 1) await message({ body: "match me", minute: n + 1 });
      for (let n = 0; n < 5; n += 1) await message({ body: "other", minute: 100 + n });
      const second = await list({ q: "match", page: 2 });
      expect(second.items).toHaveLength(2);
      expect(second.hasNext).toBe(false);
    });
  });

  describe("counts", () => {
    it("reports both statuses whatever the tab, search or page, purged rows included", async () => {
      await message();
      await message();
      await message({ purged: true });
      await message({ handledMinute: 5 });
      expect((await list()).counts).toEqual({ new: 3, handled: 1 });
      expect((await list({ status: "handled", q: "zzz", page: 3 })).counts).toEqual({ new: 3, handled: 1 });
    });

    it("is zero in both on an empty table", async () => {
      expect((await list()).counts).toEqual({ new: 0, handled: 0 });
    });
  });

  describe("the menu badge", () => {
    it("counts new messages that are not purged, and only for the content permission", async () => {
      await message();
      await message();
      await message({ purged: true });
      await message({ handledMinute: 5 });
      expect(await getNavCounts({ db: fx.db }, actor("manage-shop-content"))).toEqual({ newest: null, inboxUnread: 0, newContactMessages: 2 });
      expect(await getNavCounts({ db: fx.db }, actor("view-users"))).toEqual({ newest: null, inboxUnread: 0 });
    });

    it("is present and zero for a holder when nothing is waiting", async () => {
      expect(await getNavCounts({ db: fx.db }, actor("manage-shop-content"))).toEqual({ newest: null, inboxUnread: 0, newContactMessages: 0 });
    });
  });
});
