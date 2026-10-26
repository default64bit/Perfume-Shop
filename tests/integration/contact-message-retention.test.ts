// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { purgeContactMessages } from "../../server/services/contact-message-retention.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the Contact message retention purge (shop-content spec "Contact message retention"):
// handled messages lose their personal details 180 days after handling, unhandled ones 365 days after receipt.
dbSuite("contact message retention purge", () => {
  const fx = useCatalogFixtures();

  const NOW = new Date("2026-10-26T12:00:00.000Z");
  const DAY = 24 * 60 * 60 * 1000;
  const ago = (ms: number) => new Date(NOW.getTime() - ms);
  const run = (now = NOW) => purgeContactMessages({ db: fx.db, now: () => now });

  let counter = 0;
  /** A message, optionally handled; its personal columns are filled until the purge clears them. */
  const message = async (o: { createdAt: Date; handledAt?: Date; handledBy?: string; userId?: string }) => {
    counter += 1;
    const [row] = await fx.q(
      `INSERT INTO contact_messages (user_id, given_name, family_name, phone_e164, body, locale, ip_hash, token_id, status, handled_at, handled_by, created_at)
       VALUES ($1, 'Mina', 'Rad', $2, 'Where is my order?', 'fa', 'ip-hash', $3, $4, $5, $6, $7) RETURNING id`,
      [o.userId ?? null, `+98912000${String(1000 + counter)}`, `token-${counter}`, o.handledAt ? "handled" : "new", o.handledAt ?? null, o.handledBy ?? null, o.createdAt],
    );
    return row.id as string;
  };
  const handled = async (handledAt: Date, extra: { userId?: string } = {}) => message({ createdAt: ago(400 * DAY), handledAt, handledBy: await fx.user(), ...extra });
  const row = async (id: string) => (await fx.q("SELECT * FROM contact_messages WHERE id = $1", [id]))[0];
  const audit = () => fx.q("SELECT actor_user_id, action, entity_type, entity_id, outcome, change_summary FROM admin_audit_events WHERE action = 'contact_message.purge' ORDER BY created_at, id");

  afterEach(async () => {
    for (const table of ["admin_audit_events", "contact_messages"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  describe("the handled clock (180 days after handling)", () => {
    it("purges a message handled more than 180 days ago and not one handled exactly 180 days ago", async () => {
      const outside = await handled(new Date(ago(180 * DAY).getTime() - 1));
      const boundary = await handled(ago(180 * DAY));
      const inside = await handled(new Date(ago(180 * DAY).getTime() + 1));
      expect(await run()).toEqual({ purged: 1, handled: 1, unhandled: 0 });
      expect((await row(outside)).personal_purged_at).not.toBeNull();
      expect((await row(boundary)).personal_purged_at).toBeNull();
      expect((await row(inside)).personal_purged_at).toBeNull();
    });

    it("counts from the handled time, not the received time, so an old message handled recently stays", async () => {
      const id = await message({ createdAt: ago(700 * DAY), handledAt: ago(10 * DAY), handledBy: await fx.user() });
      expect(await run()).toEqual({ purged: 0, handled: 0, unhandled: 0 });
      expect((await row(id)).given_name).toBe("Mina");
    });
  });

  describe("the unhandled clock (365 days after receipt)", () => {
    it("purges a still-new message received more than 365 days ago and not one received exactly 365 days ago", async () => {
      const outside = await message({ createdAt: new Date(ago(365 * DAY).getTime() - 1) });
      const boundary = await message({ createdAt: ago(365 * DAY) });
      const inside = await message({ createdAt: new Date(ago(365 * DAY).getTime() + 1) });
      expect(await run()).toEqual({ purged: 1, handled: 0, unhandled: 1 });
      expect((await row(outside)).personal_purged_at).not.toBeNull();
      expect((await row(boundary)).personal_purged_at).toBeNull();
      expect((await row(inside)).personal_purged_at).toBeNull();
    });

    it("never applies the 365-day clock to a handled message", async () => {
      const id = await handled(ago(179 * DAY)); // received 400 days ago, handled recently
      expect(await run()).toEqual({ purged: 0, handled: 0, unhandled: 0 });
      expect((await row(id)).personal_purged_at).toBeNull();
    });

    it("never applies the 180-day clock to a new message", async () => {
      const id = await message({ createdAt: ago(200 * DAY) });
      expect(await run()).toEqual({ purged: 0, handled: 0, unhandled: 0 });
      expect((await row(id)).personal_purged_at).toBeNull();
    });
  });

  describe("what is removed", () => {
    it("nulls exactly the personal fields and the purge time is set, keeping id, language, status and timestamps", async () => {
      const userId = await fx.user();
      const handler = await fx.user();
      const handledAt = ago(181 * DAY);
      const createdAt = ago(300 * DAY);
      const id = await message({ createdAt, handledAt, handledBy: handler, userId });
      const before = await row(id);
      await run();
      const after = await row(id);
      expect(after).toMatchObject({ given_name: null, family_name: null, phone_e164: null, body: null, ip_hash: null, user_id: null });
      expect(after.personal_purged_at).toEqual(NOW);
      for (const kept of ["id", "locale", "status", "token_id", "created_at", "handled_at", "handled_by"]) expect(after[kept], kept).toEqual(before[kept]);
      expect(after).toMatchObject({ locale: "fa", status: "handled", handled_by: handler });
    });

    it("purges an unhandled message the same way and keeps it new", async () => {
      const id = await message({ createdAt: ago(366 * DAY), userId: await fx.user() });
      await run();
      expect(await row(id)).toMatchObject({ given_name: null, family_name: null, phone_e164: null, body: null, ip_hash: null, user_id: null, status: "new", locale: "fa" });
    });
  });

  describe("the audit event", () => {
    it("writes exactly one system-actor event with counts only for a run that purged rows", async () => {
      await handled(ago(200 * DAY));
      await handled(ago(300 * DAY));
      await message({ createdAt: ago(400 * DAY) });
      await message({ createdAt: ago(10 * DAY) });
      await run();
      const events = await audit();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ actor_user_id: null, action: "contact_message.purge", entity_type: "contact_message", entity_id: null, outcome: "success" });
      expect(events[0].change_summary).toEqual({ purged: 3, handled: 2, unhandled: 1 });
    });

    it("contains no personal text", async () => {
      await handled(ago(200 * DAY));
      await run();
      const text = JSON.stringify(await audit());
      for (const personal of ["Mina", "Rad", "+98912", "Where is my order", "ip-hash"]) expect(text).not.toContain(personal);
    });

    it("writes none for a run that purged nothing", async () => {
      await message({ createdAt: ago(10 * DAY) });
      await handled(ago(10 * DAY));
      expect(await run()).toEqual({ purged: 0, handled: 0, unhandled: 0 });
      expect(await audit()).toHaveLength(0);
    });

    it("writes none when the table is empty", async () => {
      expect(await run()).toEqual({ purged: 0, handled: 0, unhandled: 0 });
      expect(await audit()).toHaveLength(0);
    });
  });

  describe("re-running", () => {
    it("changes nothing the second time: same rows, the original purge time, no second event", async () => {
      const id = await handled(ago(200 * DAY));
      await run();
      const first = await row(id);
      expect(await run(new Date(NOW.getTime() + DAY))).toEqual({ purged: 0, handled: 0, unhandled: 0 });
      expect(await row(id)).toEqual(first);
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("concurrent runs", () => {
    it("purge each row once between them and write one event in total", async () => {
      for (let i = 0; i < 5; i += 1) await handled(ago((200 + i) * DAY));
      const results = await Promise.all([run(), run(), run()]);
      expect(results.reduce((sum, r) => sum + r.purged, 0)).toBe(5);
      const events = await audit();
      expect(events).toHaveLength(1);
      expect(events[0].change_summary).toEqual({ purged: 5, handled: 5, unhandled: 0 });
      expect(await fx.q("SELECT 1 FROM contact_messages WHERE personal_purged_at IS NULL")).toHaveLength(0);
    });
  });

  describe("after the purge", () => {
    it("no longer matches a phone or text search", async () => {
      const id = await handled(ago(200 * DAY));
      const { phone_e164: phone } = await row(id);
      const search = () =>
        fx.q("SELECT id FROM contact_messages WHERE phone_e164 = $1 OR body ILIKE '%order%' OR given_name ILIKE '%mina%' OR family_name ILIKE '%rad%'", [phone]);
      expect((await search()).map((r) => r.id)).toEqual([id]);
      await run();
      expect(await search()).toEqual([]);
    });

    it("no longer counts as a new message waiting", async () => {
      await message({ createdAt: ago(400 * DAY) });
      const waiting = async () => Number((await fx.q("SELECT count(*) FROM contact_messages WHERE status = 'new' AND personal_purged_at IS NULL"))[0].count);
      expect(await waiting()).toBe(1);
      await run();
      expect(await waiting()).toBe(0);
    });
  });
});
