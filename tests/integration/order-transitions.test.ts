// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { ORDER_STATES } from "../../shared/constants/database-enums";
import { transitionOrder, type OrderActor } from "../../server/services/order-transitions.service";
import { createOrderFactory, type OrderState } from "../fixtures/order-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the one order transition function (state-machine doc "Allowed order
// transitions", orders effort slice 1): the strict path, the cancellation_pending guard, no admin-initiated
// cancel, and an append-only history row with the actor in the same transaction.
dbSuite("order transitions", () => {
  const fx = useCatalogFixtures();
  const factory = () => createOrderFactory(fx.q);
  const system: OrderActor = { type: "system" };

  afterEach(async () => {
    for (const table of ["order_refunds", "order_cancellation_requests", "payment_reconciliation_cases", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_accounts"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  // A fresh admin per call: the fixture clears users between tests, so none can be shared across them.
  const adminActor = async (): Promise<OrderActor> => ({ type: "admin", userId: await fx.user() });
  const run = (input: Parameters<typeof transitionOrder>[1]) => fx.db.transaction((tx) => transitionOrder(tx, input));
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; current?: unknown } }) => error);
  const stateOf = async (id: string) => (await fx.q("SELECT state FROM orders WHERE id = $1", [id]))[0]!.state as OrderState;
  const history = (id: string) => fx.q("SELECT * FROM order_state_history WHERE order_id = $1 ORDER BY created_at, id", [id]);

  describe("the allowed paths", () => {
    type Path = { from: OrderState; to: OrderState; actor: "system" | "owner" | "admin"; cancelRequest?: boolean };
    const paths: Path[] = [
      { from: "pending_payment", to: "paid", actor: "system" },
      { from: "pending_payment", to: "expired", actor: "system" },
      { from: "pending_payment", to: "cancelled", actor: "owner" },
      { from: "paid", to: "processing", actor: "admin" },
      { from: "paid", to: "cancelled", actor: "admin", cancelRequest: true },
      { from: "processing", to: "shipped", actor: "admin" },
      { from: "processing", to: "cancelled", actor: "admin", cancelRequest: true },
      { from: "shipped", to: "delivered", actor: "admin" },
      { from: "cancelled", to: "refunded", actor: "admin" },
    ];

    for (const path of paths) {
      it(`${path.from} -> ${path.to} by ${path.actor} changes the state and writes the history row`, async () => {
        const f = factory();
        // A cancelled-then-refunded order was paid before it was cancelled.
        const order = await f.order({ state: path.from, ...(path.from === "cancelled" ? { paidAt: new Date() } : {}) });
        const actor: OrderActor = path.actor === "system" ? system : path.actor === "owner" ? { type: "user", userId: order.userId } : await adminActor();
        const cancellationRequestId = path.cancelRequest ? await f.cancellationRequest({ orderId: order.id }) : undefined;

        const result = await run({ orderId: order.id, to: path.to, actor, reason: "because", correlationId: "req-1", cancellationRequestId });

        expect(result).toEqual({ orderId: order.id, from: path.from, to: path.to });
        expect(await stateOf(order.id)).toBe(path.to);
        const rows = await history(order.id);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          from_state: path.from,
          to_state: path.to,
          actor_type: actor.type,
          actor_user_id: actor.type === "system" ? null : actor.userId,
          reason: "because",
          correlation_id: "req-1",
        });
      });
    }

    it("sets paid_at when the order is paid and leaves it alone afterwards", async () => {
      const f = factory();
      const order = await f.order({ state: "pending_payment" });
      const paidAt = new Date("2026-10-24T09:30:00.000Z");
      await run({ orderId: order.id, to: "paid", actor: system, now: paidAt });
      const row = (await fx.q("SELECT paid_at FROM orders WHERE id = $1", [order.id]))[0]!;
      expect((row.paid_at as Date).toISOString()).toBe(paidAt.toISOString());

      await run({ orderId: order.id, to: "processing", actor: await adminActor() });
      const after = (await fx.q("SELECT paid_at FROM orders WHERE id = $1", [order.id]))[0]!;
      expect((after.paid_at as Date).toISOString()).toBe(paidAt.toISOString());
    });
  });

  describe("everything else is refused", () => {
    const allowed = new Set(["pending_payment>paid", "pending_payment>expired", "pending_payment>cancelled", "paid>processing", "paid>cancelled", "processing>shipped", "processing>cancelled", "shipped>delivered", "cancelled>refunded"]);
    const forbidden = ORDER_STATES.flatMap((from) => ORDER_STATES.filter((to) => !allowed.has(`${from}>${to}`)).map((to) => [from, to] as const));

    it("refuses every pair outside the state-machine table with 409 invalid_transition, leaving state and history untouched", async () => {
      const f = factory();
      const owner = await fx.user();
      for (const [from, to] of forbidden) {
        const order = await f.order({ userId: owner, state: from });
        // The strongest actor: an admin who also names a cancellation request, so only the table can refuse.
        const request = await f.cancellationRequest({ orderId: order.id, status: "approved", decidedBy: owner });
        const error = await failure(run({ orderId: order.id, to, actor: await adminActor(), cancellationRequestId: request }));
        expect(error, `${from} -> ${to}`).toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: from } } });
        expect(await stateOf(order.id)).toBe(from);
        expect(await history(order.id)).toHaveLength(0);
      }
    });

    it("refuses paid -> shipped explicitly", async () => {
      const order = await factory().order({ state: "paid" });
      const error = await failure(run({ orderId: order.id, to: "shipped", actor: await adminActor() }));
      expect(error?.data.code).toBe("invalid_transition");
    });

    it("answers 404 for an order that does not exist", async () => {
      const error = await failure(run({ orderId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", to: "paid", actor: system }));
      expect(error).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });
  });

  describe("who may move an order", () => {
    it("offers no admin-initiated cancel: paid and processing orders cannot be cancelled without a cancellation request", async () => {
      const f = factory();
      for (const from of ["paid", "processing"] as const) {
        const order = await f.order({ state: from });
        const error = await failure(run({ orderId: order.id, to: "cancelled", actor: await adminActor() }));
        expect(error?.data.code, from).toBe("invalid_transition");
        expect(await stateOf(order.id)).toBe(from);
      }
    });

    it("refuses a cancellation request that belongs to another order or was rejected", async () => {
      const f = factory();
      const order = await f.order({ state: "paid" });
      const other = await f.order({ state: "paid" });
      const foreign = await f.cancellationRequest({ orderId: other.id });
      const rejected = await f.cancellationRequest({ orderId: order.id, status: "rejected" });
      for (const cancellationRequestId of [foreign, rejected]) {
        const error = await failure(run({ orderId: order.id, to: "cancelled", actor: await adminActor(), cancellationRequestId }));
        expect(error?.data.code).toBe("invalid_transition");
      }
      expect(await stateOf(order.id)).toBe("paid");
    });

    it("lets only the system settle or expire a pending order", async () => {
      const f = factory();
      const order = await f.order({ state: "pending_payment" });
      for (const to of ["paid", "expired"] as const) {
        const asAdmin = await failure(run({ orderId: order.id, to, actor: await adminActor() }));
        const asUser = await failure(run({ orderId: order.id, to, actor: { type: "user", userId: order.userId } }));
        expect(asAdmin?.data.code).toBe("invalid_transition");
        expect(asUser?.data.code).toBe("invalid_transition");
      }
      expect(await stateOf(order.id)).toBe("pending_payment");
    });

    it("lets a shopper cancel only their own pending order, and answers 404 for someone else's", async () => {
      const f = factory();
      const order = await f.order({ state: "pending_payment" });
      const stranger = await fx.user();
      const error = await failure(run({ orderId: order.id, to: "cancelled", actor: { type: "user", userId: stranger } }));
      expect(error).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
      expect(await stateOf(order.id)).toBe("pending_payment");
    });

    it("keeps fulfillment and refund completion for admins", async () => {
      const f = factory();
      const paid = await f.order({ state: "paid" });
      const asUser = await failure(run({ orderId: paid.id, to: "processing", actor: { type: "user", userId: paid.userId } }));
      const asSystem = await failure(run({ orderId: paid.id, to: "processing", actor: system }));
      expect(asUser?.data.code).toBe("invalid_transition");
      expect(asSystem?.data.code).toBe("invalid_transition");
    });
  });

  describe("while a cancellation request is pending", () => {
    it("refuses paid -> processing and processing -> shipped with 409 cancellation_pending", async () => {
      const f = factory();
      for (const [from, to] of [["paid", "processing"], ["processing", "shipped"]] as const) {
        const order = await f.order({ state: from });
        await f.cancellationRequest({ orderId: order.id, status: "pending" });
        const error = await failure(run({ orderId: order.id, to, actor: await adminActor() }));
        expect(error, `${from} -> ${to}`).toMatchObject({ statusCode: 409, data: { code: "cancellation_pending" } });
        expect(await stateOf(order.id)).toBe(from);
        expect(await history(order.id)).toHaveLength(0);
      }
    });

    it("still lets the admin approve the request, and moves again once a request is rejected", async () => {
      const f = factory();
      const approved = await f.order({ state: "paid" });
      const request = await f.cancellationRequest({ orderId: approved.id, status: "pending" });
      await run({ orderId: approved.id, to: "cancelled", actor: await adminActor(), cancellationRequestId: request });
      expect(await stateOf(approved.id)).toBe("cancelled");

      const rejected = await f.order({ state: "paid" });
      await f.cancellationRequest({ orderId: rejected.id, status: "rejected" });
      await run({ orderId: rejected.id, to: "processing", actor: await adminActor() });
      expect(await stateOf(rejected.id)).toBe("processing");
    });
  });

  describe("concurrency and atomicity", () => {
    it("lets exactly one of two parallel identical transitions win; the other gets invalid_transition naming the current state", async () => {
      const order = await factory().order({ state: "paid" });
      const actor = await adminActor();
      const results = await Promise.all([
        failure(run({ orderId: order.id, to: "processing", actor })),
        failure(run({ orderId: order.id, to: "processing", actor })),
      ]);
      const losers = results.filter((error) => error !== null);
      expect(losers).toHaveLength(1);
      expect(losers[0]).toMatchObject({ statusCode: 409, data: { code: "invalid_transition", current: { state: "processing" } } });
      expect(await history(order.id)).toHaveLength(1);
    });

    it("rolls the state and the history row back together with the caller's transaction", async () => {
      const order = await factory().order({ state: "paid" });
      const actor = await adminActor();
      await fx.db
        .transaction(async (tx) => {
          await transitionOrder(tx, { orderId: order.id, to: "processing", actor });
          throw new Error("caller failed after the transition");
        })
        .catch(() => undefined);
      expect(await stateOf(order.id)).toBe("paid");
      expect(await history(order.id)).toHaveLength(0);
    });
  });
});
