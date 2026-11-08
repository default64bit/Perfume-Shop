// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { countInboxUnread, listInbox, markAllInboxRead, setInboxRead } from "../../server/services/admin-inbox.service";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import type { AdminActor } from "../../server/services/authorization";
import { recordNotificationEvent, resolveAttention } from "../../server/services/notification-events.service";
import { attentionDedupeKey } from "../../shared/constants/notification-catalog";
import { encodeInboxCursor, parseInboxCursor } from "../../shared/utils/inbox-cursor";
import { createAccessFactory } from "../fixtures/access-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The admin inbox (admin-notifications spec; matrix N10 to N14) on real PostgreSQL: the unread count, read state
// isolated per admin, the mark-all cutoff, 404 for an invisible item, and nav-counts for any admin.
dbSuite("admin inbox", () => {
  const fx = useCatalogFixtures();
  const access = createAccessFactory(fx.q);
  const deps = () => ({ db: fx.db });

  const actorOf = (userId: string, ...permissions: string[]): AdminActor => ({ userId, permissions, isSuper: false, has: (key) => permissions.includes(key) });
  const admin = async (...permissions: string[]) => actorOf((await access.admin({ permissions: permissions as never })).id, ...permissions);

  const review = (reviewId = crypto.randomUUID()) =>
    fx.db.transaction((tx) => recordNotificationEvent(tx, { kind: "attention", type: "review.awaiting_moderation", ids: { reviewId }, tokens: { perfumeNameFa: "عطر", perfumeNameEn: "Oud" } })).then(() => reviewId);
  const paidOrder = (orderId = crypto.randomUUID()) =>
    fx.db.transaction((tx) => recordNotificationEvent(tx, { kind: "attention", type: "order.awaiting_processing", ids: { orderId }, tokens: { orderNumber: 1007, amount: 250000 } })).then(() => orderId);
  const resolveOrder = (orderId: string) => fx.db.transaction((tx) => resolveAttention(tx, attentionDedupeKey("order.awaiting_processing", { orderId })));
  const unread = (actor: AdminActor) => countInboxUnread(deps(), actor);
  const ids = async (actor: AdminActor, tab: "unread" | "all" | "open" | "read" = "all") => (await listInbox(deps(), actor, { tab, page: 1 })).items.map((item) => item.id);
  const idOf = async (actor: AdminActor) => (await listInbox(deps(), actor, { tab: "all", page: 1 })).items[0]!.id;

  afterEach(async () => {
    for (const table of ["notification_outbox", "admin_notification_reads", "notifications", "user_roles", "role_permissions", "roles"]) await fx.q(`DELETE FROM ${table}`);
  });

  describe("N10: the unread count", () => {
    it("counts unresolved, unread items the admin holds the permission for", async () => {
      const moderator = await admin("moderate-reviews");
      await review();
      await review();
      await paidOrder();
      expect(await unread(moderator)).toBe(2);
    });

    it("drops a task resolved by anyone from every admin's count, without reading it", async () => {
      const a = await admin("manage-order-fulfillment");
      const b = await admin("manage-order-fulfillment");
      const orderId = await paidOrder();
      expect([await unread(a), await unread(b)]).toEqual([1, 1]);
      await resolveOrder(orderId);
      expect([await unread(a), await unread(b)]).toEqual([0, 0]);
      const [item] = (await listInbox(deps(), a, { tab: "all", page: 1 })).items;
      expect(item).toMatchObject({ read: false, link: `/admin/orders/${orderId}` });
      expect(item!.resolvedAt).not.toBeNull();
    });

    it("evaluates permission at read time: gaining shows older items, losing hides them", async () => {
      await review();
      const id = (await access.admin({ permissions: [] })).id;
      expect(await unread(actorOf(id))).toBe(0);
      expect(await unread(actorOf(id, "moderate-reviews"))).toBe(1);
      expect(await unread(actorOf(id))).toBe(0);
    });

    it("lists the open set for the Popover (read or not) and honours the limit", async () => {
      const moderator = await admin("moderate-reviews");
      for (let n = 0; n < 12; n += 1) await review();
      await setInboxRead(deps(), moderator, await idOf(moderator), true);
      const open = await listInbox(deps(), moderator, { tab: "open", page: 1, limit: 10 });
      expect(open.items).toHaveLength(10);
      expect(open.total).toBe(12);
      expect((await listInbox(deps(), moderator, { tab: "unread", page: 1 })).total).toBe(11);
    });

    it("lists the Read set for the Popover: only what this admin marked read, done or not, and only theirs", async () => {
      const moderator = await admin("moderate-reviews");
      const other = await admin("moderate-reviews");
      for (let n = 0; n < 3; n += 1) await review();
      const marked = await idOf(moderator);
      expect(await ids(moderator, "read")).toEqual([]);
      await setInboxRead(deps(), moderator, marked, true);
      expect(await ids(moderator, "read")).toEqual([marked]);
      expect(await ids(other, "read")).toEqual([]);
      expect(await ids(moderator, "unread")).not.toContain(marked);
    });

    it("filters by type and pages newest first", async () => {
      const both = await admin("moderate-reviews", "manage-order-fulfillment");
      const first = await review();
      await paidOrder();
      const second = await review();
      const reviews = await listInbox(deps(), both, { tab: "all", type: "review.awaiting_moderation", page: 1 });
      expect(reviews.items.map((item) => item.link)).toEqual([`/admin/reviews?review=${second}`, `/admin/reviews?review=${first}`]);
      expect(await listInbox(deps(), both, { tab: "all", page: 2, limit: 2 })).toMatchObject({ total: 3, items: [{ type: "review.awaiting_moderation" }] });
    });
  });

  describe("N11: read state is per admin", () => {
    it("never changes another admin's state", async () => {
      const a = await admin("moderate-reviews");
      const b = await admin("moderate-reviews");
      await review();
      const id = await idOf(a);
      expect(await setInboxRead(deps(), a, id, true)).toEqual({ id, read: true });
      expect([await unread(a), await unread(b)]).toEqual([0, 1]);
      await setInboxRead(deps(), b, id, true);
      await setInboxRead(deps(), a, id, false);
      expect([await unread(a), await unread(b)]).toEqual([1, 0]);
      expect(await ids(a, "unread")).toEqual([id]);
    });

    it("is idempotent either way", async () => {
      const a = await admin("moderate-reviews");
      await review();
      const id = await idOf(a);
      await setInboxRead(deps(), a, id, true);
      await setInboxRead(deps(), a, id, true);
      await setInboxRead(deps(), a, id, false);
      await setInboxRead(deps(), a, id, false);
      expect(await unread(a)).toBe(1);
    });
  });

  describe("N12: mark all as read", () => {
    it("marks every unresolved visible item up to the cutoff and leaves later ones unread", async () => {
      const a = await admin("moderate-reviews", "manage-order-fulfillment");
      const b = await admin("moderate-reviews");
      await review();
      const orderId = await paidOrder();
      await resolveOrder(orderId);
      await paidOrder();
      const cutoff = new Date();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const later = await review();
      expect(await markAllInboxRead(deps(), a, cutoff)).toEqual({ marked: 2 });
      expect(await ids(a, "unread")).toEqual([(await listInbox(deps(), a, { tab: "all", page: 1 })).items.find((item) => item.link === `/admin/reviews?review=${later}`)!.id]);
      // Resolved items are not marked, and the other admin is untouched.
      const resolved = (await listInbox(deps(), a, { tab: "all", page: 1 })).items.find((item) => item.link === `/admin/orders/${orderId}`)!;
      expect(resolved.read).toBe(false);
      expect(await unread(b)).toBe(2);
    });

    it("treats a cutoff in the future as now", async () => {
      const a = await admin("moderate-reviews");
      await review();
      const now = new Date();
      expect(await markAllInboxRead(deps(), a, new Date(now.getTime() + 3_600_000), now)).toEqual({ marked: 1 });
    });
  });

  describe("N13: an item the admin may not see", () => {
    it("is a 404 for read and unread, and for an id that does not exist", async () => {
      const moderator = await admin("moderate-reviews");
      const outsider = await admin("view-audit-log");
      await review();
      const id = await idOf(moderator);
      for (const read of [true, false]) {
        await expect(setInboxRead(deps(), outsider, id, read)).rejects.toMatchObject({ statusCode: 404 });
        await expect(setInboxRead(deps(), moderator, crypto.randomUUID(), read)).rejects.toMatchObject({ statusCode: 404 });
      }
      expect(await fx.q("SELECT 1 FROM admin_notification_reads")).toHaveLength(0);
    });
  });

  describe("N14: nav-counts", () => {
    it("gives any admin inboxUnread, and a queue key only for a permission they hold", async () => {
      const plain = await admin("view-audit-log");
      const moderator = await admin("moderate-reviews");
      await review();
      expect(await getNavCounts(deps(), plain)).toEqual({ newest: null, inboxUnread: 0 });
      expect(await getNavCounts(deps(), moderator)).toEqual({ newest: { id: expect.any(String), createdAt: expect.any(String) }, inboxUnread: 1, pendingReviews: 0 });
    });

    it("names the newest unresolved item the admin may see: read or not, never a resolved or invisible one", async () => {
      const moderator = await admin("moderate-reviews");
      const clerk = await admin("manage-order-fulfillment", "moderate-reviews");
      expect((await getNavCounts(deps(), moderator)).newest).toBeNull();
      await review();
      await new Promise((resolve) => setTimeout(resolve, 5));
      const orderId = await paidOrder();
      const forModerator = (await getNavCounts(deps(), moderator)).newest!;
      const forClerk = (await getNavCounts(deps(), clerk)).newest!;
      expect(forClerk.id).not.toBe(forModerator.id); // the order is newer, and only the clerk may see it
      expect(forClerk.id).toBe((await listInbox(deps(), clerk, { tab: "all", page: 1 })).items[0]!.id);
      await setInboxRead(deps(), clerk, forClerk.id, true);
      expect((await getNavCounts(deps(), clerk)).newest).toEqual(forClerk);
      await resolveOrder(orderId);
      expect((await getNavCounts(deps(), clerk)).newest).toEqual(forModerator);
      expect((await getNavCounts(deps(), await admin())).newest).toBeNull();
    });
  });

  describe("live inbox: the after cursor", () => {
    const at = (id: string, createdAt: string) => fx.q("UPDATE notifications SET created_at = $2 WHERE id = $1", [id, createdAt]);
    const open = async (actor: AdminActor, after?: string) =>
      (await listInbox(deps(), actor, { tab: "open", page: 1, ...(after ? { after: parseInboxCursor(after)! } : {}) })).items.map((item) => item.id);
    const all = async (actor: AdminActor) => (await listInbox(deps(), actor, { tab: "all", page: 1 })).items;

    it("lists only the items after the cursor, newest first, and nothing after the newest", async () => {
      const moderator = await admin("moderate-reviews");
      for (let n = 0; n < 4; n += 1) {
        await review();
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const items = await all(moderator); // newest first
      expect(await open(moderator, encodeInboxCursor(items[3]!))).toEqual([items[0]!.id, items[1]!.id, items[2]!.id]);
      expect(await open(moderator, encodeInboxCursor(items[1]!))).toEqual([items[0]!.id]);
      expect(await open(moderator, encodeInboxCursor(items[0]!))).toEqual([]);
    });

    it("tells items with the same timestamp apart by id", async () => {
      const moderator = await admin("moderate-reviews");
      for (let n = 0; n < 3; n += 1) await review();
      const created = (await all(moderator)).map((item) => item.id);
      for (const id of created) await at(id, "2026-01-01T10:00:00.123Z");
      const ordered = [...created].sort(); // equal timestamps: id order, ascending
      const instant = "2026-01-01T10:00:00.123Z";
      expect(await open(moderator, `${instant}_${ordered[0]}`)).toEqual([ordered[2], ordered[1]]);
      expect(await open(moderator, `${instant}_${ordered[1]}`)).toEqual([ordered[2]]);
      expect(await open(moderator, `${instant}_${ordered[2]}`)).toEqual([]);
      expect(await open(moderator, `2026-01-01T10:00:00.122Z_${ordered[2]}`)).toEqual([ordered[2], ordered[1], ordered[0]]);
    });

    it("never returns an item as after its own cursor, whatever the database's sub-millisecond digits", async () => {
      const moderator = await admin("moderate-reviews");
      await review();
      const [item] = await all(moderator);
      await at(item!.id, "2026-01-01T10:00:00.123987Z");
      const [stored] = await all(moderator);
      expect(stored!.createdAt).toBe("2026-01-01T10:00:00.123Z");
      expect(await open(moderator, encodeInboxCursor(stored!))).toEqual([]);
      expect((await getNavCounts(deps(), moderator)).newest).toEqual({ id: item!.id, createdAt: "2026-01-01T10:00:00.123Z" });
    });

    it("scopes by permission: an item the admin may not see never appears after a cursor", async () => {
      const moderator = await admin("moderate-reviews");
      await review();
      const [seen] = await all(moderator);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await paidOrder();
      await paidOrder();
      expect(await open(moderator, encodeInboxCursor(seen!))).toEqual([]);
      const clerk = await admin("manage-order-fulfillment", "moderate-reviews");
      expect(await open(clerk, encodeInboxCursor(seen!))).toHaveLength(2);
    });

    it("combines with the tab and counts the total after the cursor", async () => {
      const moderator = await admin("moderate-reviews");
      await review();
      const [first] = await all(moderator);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await review();
      await new Promise((resolve) => setTimeout(resolve, 5));
      await review();
      const [newest] = await all(moderator);
      await setInboxRead(deps(), moderator, newest!.id, true);
      const unreadAfter = await listInbox(deps(), moderator, { tab: "unread", page: 1, after: parseInboxCursor(encodeInboxCursor(first!))! });
      expect(unreadAfter.items).toHaveLength(1);
      expect(unreadAfter.total).toBe(1);
    });
  });
});
