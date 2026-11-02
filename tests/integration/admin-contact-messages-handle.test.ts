// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { getAdminContactMessage, handleAdminContactMessage } from "../../server/services/admin-contact-messages.service";
import { recordNotificationEvent } from "../../server/services/notification-events.service";
import type { AdminActor } from "../../server/services/authorization";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for opening and handling a contact message (admin-shop-content spec "Message Sheet",
// "Messages API"): the detail read, the new-to-handled transition, its idempotency and single audit event, the inbox
// item resolved for every admin without touching anyone's read state, and the 404s.
dbSuite("admin contact messages: open and handle", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);

  let counter = 0;
  const message = async (o: { userId?: string; purged?: boolean; handled?: boolean } = {}) => {
    counter += 1;
    const handler = o.handled ? (await access.user({ givenName: "Hana", familyName: "Admin" })).id : null;
    const [row] = await fx.q(
      `INSERT INTO contact_messages (user_id, given_name, family_name, phone_e164, body, locale, ip_hash, token_id, status, handled_at, handled_by, personal_purged_at)
       VALUES ($1, $2, $3, $4, $5, 'en', 'ip', $6, $7, $8, $9, $10) RETURNING id`,
      [
        o.purged ? null : (o.userId ?? null),
        o.purged ? null : "Mina",
        o.purged ? null : "Rad",
        o.purged ? null : "+989125550931",
        o.purged ? null : "Line one\nLine two <b>not html</b>",
        `token-${counter}`,
        o.handled ? "handled" : "new",
        o.handled ? new Date("2026-10-01T10:00:00Z") : null,
        handler,
        o.purged ? new Date("2026-10-02T10:00:00Z") : null,
      ],
    );
    return row.id as string;
  };
  /** The inbox item the submit writes, in the same shape. */
  const inboxItem = async (messageId: string) => {
    await fx.db.transaction((tx) => recordNotificationEvent(tx, { kind: "attention", type: "contact.message_waiting", ids: { messageId }, tokens: {} }));
  };
  const notification = async (messageId: string) => (await fx.q("SELECT id, resolved_at FROM notifications WHERE dedupe_key = $1", [attentionDedupeKey("contact.message_waiting", { messageId })]))[0];
  const reads = () => fx.q("SELECT notification_id, admin_user_id, read_at FROM admin_notification_reads ORDER BY admin_user_id");
  const audit = () => fx.q("SELECT actor_user_id, action, entity_type, entity_id, outcome, change_summary, correlation_id FROM admin_audit_events WHERE action = 'contact_message.mark_handled' ORDER BY created_at, id");
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: Record<string, unknown> }) => error);

  const actorFor = (userId: string): AdminActor => ({ userId, permissions: ["manage-shop-content"], isSuper: false, has: (key) => key === "manage-shop-content" });
  const handle = (id: string, adminId: string) => handleAdminContactMessage({ db: fx.db }, actorFor(adminId), { actorUserId: adminId, correlationId: "req-1" }, id);

  afterEach(async () => {
    for (const table of ["admin_notification_reads", "notifications", "admin_audit_events", "contact_messages"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  describe("opening a message", () => {
    it("returns the whole text with its line breaks, the phone, the language and the account of a signed-in sender", async () => {
      const shopper = await access.user();
      const id = await message({ userId: shopper.id });
      expect(await getAdminContactMessage({ db: fx.db }, id)).toEqual({
        id,
        status: "new",
        givenName: "Mina",
        familyName: "Rad",
        phoneE164: "+989125550931",
        signedIn: true,
        userId: shopper.id,
        body: "Line one\nLine two <b>not html</b>",
        locale: "en",
        createdAt: expect.any(String),
        handledAt: null,
        handler: null,
        personalPurgedAt: null,
      });
    });

    it("shows who handled a handled message and when", async () => {
      const id = await message({ handled: true });
      expect(await getAdminContactMessage({ db: fx.db }, id)).toMatchObject({ status: "handled", handledAt: "2026-10-01T10:00:00.000Z", handler: { name: "Hana Admin" } });
    });

    it("returns a purged message with its metadata only", async () => {
      const id = await message({ purged: true });
      const detail = await getAdminContactMessage({ db: fx.db }, id);
      expect(detail).toMatchObject({ givenName: null, familyName: null, phoneE164: null, body: null, userId: null, signedIn: false, personalPurgedAt: "2026-10-02T10:00:00.000Z" });
    });

    it("is a 404 for an unknown id, and writes no audit and no read state", async () => {
      expect(await failure(getAdminContactMessage({ db: fx.db }, crypto.randomUUID()))).toMatchObject({ statusCode: 404 });
      const id = await message();
      await inboxItem(id);
      await getAdminContactMessage({ db: fx.db }, id);
      expect(await audit()).toEqual([]);
      expect(await reads()).toEqual([]);
      expect((await notification(id))!.resolved_at).toBeNull();
    });
  });

  describe("marking handled", () => {
    it("moves it to handled with the handler and time, and answers the new state", async () => {
      const admin = await access.user({ givenName: "Sam", familyName: "Admin" });
      const id = await message();
      const result = await handle(id, admin.id);
      expect(result).toMatchObject({ id, status: "handled", handler: { id: admin.id, name: "Sam Admin" }, handledAt: expect.any(String) });
      const [row] = await fx.q("SELECT status, handled_by, handled_at FROM contact_messages WHERE id = $1", [id]);
      expect(row).toMatchObject({ status: "handled", handled_by: admin.id });
      expect(row!.handled_at).not.toBeNull();
    });

    it("writes one audit event with the status change only, and no personal data", async () => {
      const admin = await access.user();
      const id = await message();
      await handle(id, admin.id);
      const events = await audit();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ actor_user_id: admin.id, entity_type: "contact_message", entity_id: id, outcome: "success", correlation_id: "req-1", change_summary: { from: "new", to: "handled" } });
      const text = JSON.stringify(events[0]);
      for (const personal of ["Mina", "Rad", "0912", "9125550931", "Line one"]) expect(text).not.toContain(personal);
    });

    it("is idempotent: a repeat answers the current state and writes no second audit event, handler or time change", async () => {
      const first = await access.user();
      const second = await access.user();
      const id = await message();
      const once = await handle(id, first.id);
      const again = await handle(id, second.id);
      expect(again).toEqual(once);
      expect(await audit()).toHaveLength(1);
      expect((await fx.q("SELECT handled_by FROM contact_messages WHERE id = $1", [id]))[0]!.handled_by).toBe(first.id);
    });

    it("handles a message that is already handled without error or audit", async () => {
      const admin = await access.user();
      const id = await message({ handled: true });
      expect(await handle(id, admin.id)).toMatchObject({ status: "handled" });
      expect(await audit()).toEqual([]);
    });

    it("is a 404 for an unknown id and audits nothing", async () => {
      const admin = await access.user();
      expect(await failure(handle(crypto.randomUUID(), admin.id))).toMatchObject({ statusCode: 404 });
      expect(await audit()).toEqual([]);
    });

    it("two admins at once handle it once and audit once", async () => {
      const a = await access.user();
      const b = await access.user();
      const id = await message();
      const [x, y] = await Promise.all([handle(id, a.id), handle(id, b.id)]);
      expect(x.status).toBe("handled");
      expect(y.status).toBe("handled");
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("the inbox", () => {
    it("resolves the item for every admin, and leaves every admin's read state exactly as it was", async () => {
      const reader = await access.user();
      const other = await access.user();
      const handler = await access.user();
      const id = await message();
      await inboxItem(id);
      const item = (await notification(id))!;
      await fx.q("INSERT INTO admin_notification_reads (notification_id, admin_user_id) VALUES ($1, $2)", [item.id, reader.id]);
      const before = await reads();
      await handle(id, handler.id);
      expect((await notification(id))!.resolved_at).not.toBeNull();
      expect(await reads()).toEqual(before);
      expect((await reads()).map((r) => r.admin_user_id)).not.toContain(other.id);
      expect((await reads()).map((r) => r.admin_user_id)).not.toContain(handler.id);
    });

    it("handling a message with no inbox item (already purged or resolved) still works", async () => {
      const admin = await access.user();
      const id = await message();
      expect(await handle(id, admin.id)).toMatchObject({ status: "handled" });
    });
  });
});
