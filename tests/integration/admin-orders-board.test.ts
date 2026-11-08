// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { adminOrderBoardQuerySchema } from "../../shared/schemas/admin-orders-board";
import { listAdminOrderBoardColumn } from "../../server/services/admin-orders.service";
import { createOrderFactory } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The Orders Board read (admin-orders spec "Board view"; matrix A17, A18), on real PostgreSQL.
dbSuite("admin orders board", () => {
  const fx = useCatalogFixtures();
  const NOW = new Date("2026-10-25T12:00:00.000Z");
  const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

  const SCRATCH = ["payment_reconciliation_cases", "order_refunds", "refund_destinations", "wallet_ledger_entries", "wallet_holds", "wallet_accounts", "payment_attempts", "payment_intents", "order_cancellation_requests", "order_delivery_corrections", "order_state_history", "order_items", "orders"];
  afterEach(async () => {
    for (const table of SCRATCH) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  const orders = () => createOrderFactory(fx.q);
  const column = (input: Record<string, unknown>) => listAdminOrderBoardColumn({ db: fx.db, mediaBaseUrl: "https://media.example/" }, adminOrderBoardQuerySchema.parse(input));
  const ids = async (input: Record<string, unknown>) => (await column(input)).items.map((item) => item.id);
  const enteredState = (orderId: string, from: string | null, to: string, at: Date) =>
    fx.q("INSERT INTO order_state_history (order_id, from_state, to_state, actor_type, created_at) VALUES ($1, $2, $3, 'system', $4)", [orderId, from, to, at]);

  describe("columns (A17)", () => {
    it("lists only the column's state, Paid and Processing oldest first, the rest newest first", async () => {
      const f = orders();
      const paidNew = await f.order({ state: "paid", createdAt: minutes(-10) });
      const paidOld = await f.order({ state: "paid", createdAt: minutes(-90) });
      const shippedOld = await f.order({ state: "shipped", createdAt: minutes(-80) });
      const shippedNew = await f.order({ state: "shipped", createdAt: minutes(-5) });
      await f.order({ state: "processing", createdAt: minutes(-50) });
      expect(await ids({ state: "paid" })).toEqual([paidOld.id, paidNew.id]);
      expect(await ids({ state: "shipped" })).toEqual([shippedNew.id, shippedOld.id]);
      expect(await ids({ state: "delivered" })).toEqual([]);
    });

    it("pages by 20 from the offset and reports the total and the next offset", async () => {
      const f = orders();
      for (let i = 0; i < 23; i++) await f.order({ state: "delivered", createdAt: minutes(-i) });
      const first = await column({ state: "delivered" });
      expect(first.items).toHaveLength(20);
      expect(first.total).toBe(23);
      expect(first.nextOffset).toBe(20);
      const second = await column({ state: "delivered", offset: 20 });
      expect(second.items).toHaveLength(3);
      expect(second.nextOffset).toBeNull();
      expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(23);
    });

    it("applies the list's search, date and flag filters to the column", async () => {
      const f = orders();
      const match = await f.order({ state: "paid", createdAt: minutes(-30) });
      await fx.q("UPDATE orders SET gift_wrap_selected = true WHERE id = $1", [match.id]);
      await f.order({ state: "paid", createdAt: minutes(-20) });
      expect(await ids({ state: "paid", flag: "gift-wrap" })).toEqual([match.id]);
      expect(await ids({ state: "paid", q: String(match.orderNumber) })).toEqual([match.id]);
      expect(await ids({ state: "paid", from: "2030-01-01" })).toEqual([]);
    });

    it("rejects an unknown state or a negative offset at the boundary", () => {
      expect(adminOrderBoardQuerySchema.safeParse({ state: "lost" }).success).toBe(false);
      expect(adminOrderBoardQuerySchema.safeParse({ state: "paid", offset: -20 }).success).toBe(false);
      expect(adminOrderBoardQuerySchema.safeParse({}).success).toBe(false);
    });
  });

  describe("card content per state (A18)", () => {
    it("Paid shows at most 3 lines with image URLs, the line count and when it was paid", async () => {
      const f = orders();
      const order = await f.order({ state: "paid", lines: [{ sizeMl: 30 }, { sizeMl: 50, quantity: 2 }, { sizeMl: 100 }, { sizeMl: 75 }] });
      await enteredState(order.id, "pending_payment", "paid", minutes(-45));
      const [card] = (await column({ state: "paid" })).items;
      expect(card!.lineCount).toBe(4);
      expect(card!.lines).toHaveLength(3);
      expect(card!.lines![0]).toMatchObject({ nameEn: "Factory perfume", imageUrl: "https://media.example/order.webp" });
      expect(card!.stateSince).toBe(minutes(-45).toISOString());
      expect(card!.destination).toBeUndefined();
    });

    it("Processing and Shipped show the active destination: the latest correction over the snapshot", async () => {
      const f = orders();
      const order = await f.order({ state: "processing", recipient: { givenName: "Sara", familyName: "Ahmadi" } });
      expect((await column({ state: "processing" })).items[0]!.destination).toEqual({ recipientName: "Sara Ahmadi", city: "Tehran", province: "tehran" });
      const admin = (await fx.q("SELECT user_id FROM orders WHERE id = $1", [order.id]))[0]!.user_id;
      await fx.q(
        `INSERT INTO order_delivery_corrections (order_id, corrected_by, reason, delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone, recipient_given_name, recipient_family_name)
         VALUES ($1, $2, 'wrong city', 'fars', 'Shiraz', '1234567890', 'street', '+989120000001', 'Reza', 'Karimi')`,
        [order.id, admin],
      );
      const card = (await column({ state: "processing" })).items[0]!;
      expect(card.destination).toEqual({ recipientName: "Reza Karimi", city: "Shiraz", province: "fars" });
      expect(card.flags).toContain("delivery-corrected");
    });

    it("Shipped shows the tracking code, or null without one", async () => {
      const f = orders();
      const withCode = await f.order({ state: "shipped", createdAt: minutes(-2) });
      await f.order({ state: "shipped", createdAt: minutes(-1) });
      await fx.q("UPDATE orders SET tracking_code = 'RR123456789IR' WHERE id = $1", [withCode.id]);
      const items = (await column({ state: "shipped" })).items;
      expect(items.map((item) => item.trackingCode)).toEqual([null, "RR123456789IR"]);
      expect(items[0]!.lines).toBeUndefined();
    });

    it("Pending payment shows the bank deadline and dates its state from when it was placed", async () => {
      const f = orders();
      const order = await f.order({ state: "pending_payment", createdAt: minutes(-5) });
      await f.orderIntent({ orderId: order.id });
      const card = (await column({ state: "pending_payment" })).items[0]!;
      expect(card.paymentDeadline).toBe(minutes(10).toISOString());
      expect(card.stateSince).toBe(minutes(-5).toISOString());
    });

    it("a paid, cancelled order without a refund row waits for the whole payable total; an unpaid one has no refund", async () => {
      const f = orders();
      const paid = await f.order({ state: "cancelled", paidAt: minutes(-60), createdAt: minutes(-70) });
      await f.order({ state: "cancelled", createdAt: minutes(-80) });
      const items = (await column({ state: "cancelled" })).items;
      expect(items[0]).toMatchObject({ id: paid.id, refund: { method: null, amountToman: paid.payableTotalToman, detailsNeeded: false } });
      expect(items[1]!.refund).toBeUndefined();
    });

    it("Refunded shows the method and amount of the completed refund", async () => {
      const f = orders();
      const order = await f.order({ state: "cancelled", paidAt: minutes(-60) });
      await f.refund({ orderId: order.id, method: "wallet", completed: true });
      await fx.q("ALTER TABLE orders DISABLE TRIGGER ALL");
      await fx.q("UPDATE orders SET state = 'refunded' WHERE id = $1", [order.id]);
      await fx.q("ALTER TABLE orders ENABLE TRIGGER ALL");
      const card = (await column({ state: "refunded" })).items[0]!;
      expect(card.refund).toEqual({ method: "wallet", amountToman: order.payableTotalToman, detailsNeeded: false });
    });
  });
});
