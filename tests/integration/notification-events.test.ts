// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordNotificationEvent, resolveAttention } from "../../server/services/notification-events.service";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the event writer (notifications spec, "Events are written in the source
// transaction"; matrix rows N1, N2): one logical event writes once, whatever replays it, and only if the
// caller's transaction commits.
dbSuite("notification events", () => {
  const fx = useCatalogFixtures();
  const run = <T>(work: Parameters<typeof fx.db.transaction<T>>[0]) => fx.db.transaction(work);
  let order: { id: string; orderNumber: number };

  beforeEach(async () => {
    for (const key of ["manage-order-fulfillment", "review-cancellation-requests", "issue-refunds", "resolve-payment-reconciliation", "moderate-reviews"]) {
      await fx.q("INSERT INTO permissions (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
    }
    order = await createOrderFactory(fx.q).order({ state: "paid" });
  });
  afterEach(async () => {
    await fx.q("DELETE FROM notification_outbox");
    await fx.q("DELETE FROM notifications");
  });

  const outbox = () => fx.q("SELECT * FROM notification_outbox ORDER BY created_at, id");
  const notifications = () => fx.q("SELECT * FROM notifications ORDER BY created_at, id");
  const paidSms = () =>
    ({
      kind: "sms",
      event: "order.paid",
      subject: { orderId: order.id },
      order: { id: order.id, locale: "fa", phone: "+989120000000" },
      values: { number: order.orderNumber, total: 1250000 },
    }) as const;
  const awaitingProcessing = () => ({ kind: "attention", type: "order.awaiting_processing", ids: { orderId: order.id }, tokens: { orderNumber: order.orderNumber, amount: 1250000 } }) as const;

  describe("customer SMS", () => {
    it("queues one outbox row for the purchaser's phone with tokens formatted for the order locale", async () => {
      const result = await run((tx) => recordNotificationEvent(tx, paidSms()));
      expect(result.created).toBe(true);
      const rows = await outbox();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        channel: "sms",
        event_key: "order.paid",
        locale: "fa",
        recipient: "+989120000000",
        tokens: [`${String(order.orderNumber).replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d)))}`, "۱٬۲۵۰٬۰۰۰"],
        source_entity_type: "order",
        source_entity_id: order.id,
        dedupe_key: `sms:order.paid:${order.id}`,
        status: "queued",
        recipient_user_id: null,
        notification_id: null,
      });
    });

    it("writes nothing new when the same transition or callback replays, even in parallel", async () => {
      const results = await Promise.all([run((tx) => recordNotificationEvent(tx, paidSms())), run((tx) => recordNotificationEvent(tx, paidSms()))]);
      expect(results.map((r) => r.created).sort()).toEqual([false, true]);
      expect(await run((tx) => recordNotificationEvent(tx, paidSms()))).toMatchObject({ created: false });
      expect(await outbox()).toHaveLength(1);
    });

    it("sends one shipped SMS per order whichever variant is queued first", async () => {
      const tracked = { kind: "sms", event: "order.shipped", subject: { orderId: order.id }, order: { id: order.id, locale: "en", phone: "+989120000000" }, values: { number: order.orderNumber, trackingCode: "RR1" } } as const;
      const untracked = { kind: "sms", event: "order.shipped_untracked", subject: { orderId: order.id }, order: { id: order.id, locale: "en", phone: "+989120000000" }, values: { number: order.orderNumber } } as const;
      await run((tx) => recordNotificationEvent(tx, untracked));
      expect(await run((tx) => recordNotificationEvent(tx, tracked))).toMatchObject({ created: false });
      const rows = await outbox();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ event_key: "order.shipped_untracked", tokens: [String(order.orderNumber)] });
    });

    it("keeps a refund and a reconciliation return as separate logical events", async () => {
      const base = { kind: "sms", event: "order.refund_completed", order: { id: order.id, locale: "en", phone: "+989120000000" }, values: { number: order.orderNumber, amount: 5000 } } as const;
      await run((tx) => recordNotificationEvent(tx, { ...base, subject: { refundId: "f1" } }));
      await run((tx) => recordNotificationEvent(tx, { ...base, subject: { caseId: "c1" } }));
      expect((await outbox()).map((r) => r.dedupe_key).sort()).toEqual(["sms:order.refund_completed:case:c1", "sms:order.refund_completed:refund:f1"]);
    });

    it("refuses an event whose token is missing instead of queueing an empty one", async () => {
      const broken = { ...paidSms(), values: { number: order.orderNumber } };
      await expect(run((tx) => recordNotificationEvent(tx, broken))).rejects.toThrow(/total/);
      expect(await outbox()).toHaveLength(0);
    });
  });

  describe("admin attention", () => {
    it("inserts one notification with its permission, source, raw non-personal tokens and dedupe key, and no outbox row", async () => {
      const result = await run((tx) => recordNotificationEvent(tx, awaitingProcessing()));
      expect(result.created).toBe(true);
      const rows = await notifications();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        type: "order.awaiting_processing",
        required_permission: "manage-order-fulfillment",
        source_entity_type: "order",
        source_entity_id: order.id,
        tokens: [String(order.orderNumber), "1250000"],
        dedupe_key: `attention:order-paid:${order.id}`,
        resolved_at: null,
      });
      expect(await outbox()).toHaveLength(0);
    });

    it("writes nothing new for a repeated or parallel event", async () => {
      const results = await Promise.all([run((tx) => recordNotificationEvent(tx, awaitingProcessing())), run((tx) => recordNotificationEvent(tx, awaitingProcessing()))]);
      expect(results.map((r) => r.created).sort()).toEqual([false, true]);
      expect(await notifications()).toHaveLength(1);
    });

    it("scopes refund details to the right permission for a refund and for a return", async () => {
      await run((tx) => recordNotificationEvent(tx, { kind: "attention", type: "refund.details_added", ids: { orderId: order.id, refundId: "f1" }, tokens: { orderNumber: order.orderNumber } }));
      await run((tx) => recordNotificationEvent(tx, { kind: "attention", type: "refund.details_added", ids: { caseId: "c1" }, tokens: { orderNumber: order.orderNumber } }));
      const rows = await notifications();
      expect(rows.map((r) => [r.dedupe_key, r.required_permission]).sort()).toEqual([
        ["attention:details:case:c1", "resolve-payment-reconciliation"],
        ["attention:details:refund:f1", "issue-refunds"],
      ]);
    });
  });

  describe("resolveAttention", () => {
    it("sets resolved_at once and leaves the first resolution time on repeats", async () => {
      await run((tx) => recordNotificationEvent(tx, awaitingProcessing()));
      const key = `attention:order-paid:${order.id}`;
      expect(await run((tx) => resolveAttention(tx, key))).toBe(true);
      const first = (await notifications())[0]!.resolved_at as Date;
      expect(first).toBeInstanceOf(Date);
      expect(await run((tx) => resolveAttention(tx, key))).toBe(false);
      expect(((await notifications())[0]!.resolved_at as Date).getTime()).toBe(first.getTime());
    });

    it("does nothing for a key that was never raised, such as a review pending before this shipped", async () => {
      expect(await run((tx) => resolveAttention(tx, "attention:review:unknown"))).toBe(false);
      expect(await notifications()).toHaveLength(0);
    });
  });

  describe("the caller's transaction", () => {
    it("leaves no notification and no outbox row when the caller rolls back after recording (N2)", async () => {
      await run(async (tx) => {
        await recordNotificationEvent(tx, paidSms());
        await recordNotificationEvent(tx, awaitingProcessing());
        throw new Error("settlement failed after the events were recorded");
      }).catch(() => undefined);
      expect(await outbox()).toHaveLength(0);
      expect(await notifications()).toHaveLength(0);
    });

    it("lets the same event be recorded again after a rolled-back attempt", async () => {
      await run(async (tx) => {
        await recordNotificationEvent(tx, paidSms());
        throw new Error("rolled back");
      }).catch(() => undefined);
      expect(await run((tx) => recordNotificationEvent(tx, paidSms()))).toMatchObject({ created: true });
      expect(await outbox()).toHaveLength(1);
    });
  });
});
