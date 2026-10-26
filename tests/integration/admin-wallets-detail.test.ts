// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { getAdminWallet, listAdminWalletTransactions } from "../../server/services/admin-wallets.service";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the wallet detail reads (admin-wallets spec "Wallet detail page" and
// "API contract"): header, holds, pending payments, every open case, history with the adjusting admin.
dbSuite("admin wallet detail reads", () => {
  const fx = useCatalogFixtures();
  const factory = () => createWalletFactory(fx.q);
  const NOW = new Date("2026-10-23T12:00:00.000Z");
  const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
  const ACTOR = "11111111-1111-4111-8111-111111111111";
  const detail = (userId: string, actorId = ACTOR) => getAdminWallet({ db: fx.db, now: () => NOW }, actorId, userId);
  const history = (userId: string, page = 1) => listAdminWalletTransactions({ db: fx.db }, userId, { page });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string } }) => error);
  const count = async (sql: string) => Number((await fx.q(sql))[0]!.count);
  const ZERO = "00000000-0000-4000-8000-000000000000";

  afterEach(async () => {
    for (const table of ["payment_reconciliation_cases", "wallet_holds", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_accounts", "order_state_history", "order_items", "orders"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  describe("detail", () => {
    it("reads a user with no wallet row as zeros and creates nothing", async () => {
      const userId = await fx.user();
      await fx.q("UPDATE users SET given_name = 'Nia', status = 'disabled' WHERE id = $1", [userId]);
      const read = await detail(userId);
      expect(read).toMatchObject({
        user: { id: userId, givenName: "Nia", familyName: null, disabled: true },
        postedBalanceToman: 0,
        heldToman: 0,
        availableToman: 0,
        holds: [],
        pendingTopups: [],
        openCases: [],
      });
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
      expect(await history(userId)).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
    });

    it("marks the admin's own wallet, and no other", async () => {
      const userId = await fx.user();
      expect((await detail(userId, userId)).ownWallet).toBe(true);
      expect((await detail(userId)).ownWallet).toBe(false);
    });

    it("answers 404 not_found for an unknown user, in both reads", async () => {
      expect(await failure(detail(ZERO))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
      expect(await failure(history(ZERO))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });

    it("shows the three balances, with spendable as posted minus held", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      await f.post({ accountId, type: "topup_credit", amountToman: 500_000 });
      await f.hold({ accountId, amountToman: 200_000 });
      expect(await detail(userId)).toMatchObject({ postedBalanceToman: 500_000, heldToman: 200_000, availableToman: 300_000 });
    });

    it("lists only active holds, newest first, with the order number and time", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId, postedBalanceToman: 900_000, heldTotalToman: 0 });
      const first = await f.hold({ accountId, amountToman: 100_000 });
      await f.hold({ accountId, amountToman: 50_000, status: "consumed" });
      await f.hold({ accountId, amountToman: 40_000, status: "released" });
      const second = await f.hold({ accountId, amountToman: 70_000 });
      await fx.q("UPDATE wallet_holds SET created_at = $2 WHERE id = $1", [first, minutes(-60)]);
      await fx.q("UPDATE wallet_holds SET created_at = $2 WHERE id = $1", [second, minutes(-5)]);
      const { holds } = await detail(userId);
      expect(holds.map((hold) => hold.amountToman)).toEqual([70_000, 100_000]);
      const [order] = await fx.q("SELECT o.id, o.order_number FROM wallet_holds h JOIN orders o ON o.id = h.order_id WHERE h.id = $1", [second]);
      expect(holds[0]).toEqual({ orderId: order!.id, orderNumber: Number(order!.order_number), amountToman: 70_000, createdAt: minutes(-5).toISOString() });
    });

    it("lists waiting top-ups only while open and inside the deadline, and never expires one", async () => {
      const f = factory();
      const userId = await f.user();
      const waiting = await f.intent({ userId, status: "open", deadlineAt: minutes(8), redirectCount: 2, amountToman: 120_000 });
      await f.intent({ userId, status: "open", deadlineAt: minutes(-1) }); // past its deadline, still `open` in the table
      await f.intent({ userId, status: "settled", deadlineAt: minutes(8) });
      await f.intent({ userId, status: "cancelled", deadlineAt: minutes(8) });
      const other = await f.user();
      await f.intent({ userId: other, status: "open", deadlineAt: minutes(8) });
      const { pendingTopups } = await detail(userId);
      expect(pendingTopups).toEqual([{ intentId: waiting, amountToman: 120_000, deadlineAt: minutes(8).toISOString(), redirectCount: 2 }]);
      expect(await count("SELECT count(*) FROM payment_intents WHERE status = 'open'")).toBe(3);
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
    });

    it("lists every open case, of both intent kinds and every reason, and not resolved ones", async () => {
      const f = factory();
      const userId = await f.user();
      const reasons = ["unknown", "late_success", "superseded_success", "duplicate_success", "amount_mismatch", "no_callback"] as const;
      const topupIntent = await f.intent({ userId, status: "expired", deadlineAt: minutes(-90) });
      for (const [index, reason] of reasons.entries()) {
        const intent = index === 0 ? topupIntent : await f.intent({ userId, status: "expired", deadlineAt: minutes(-90) });
        const id = await f.reconciliationCase({ intentId: intent, reason, amountToman: 10_000 + index });
        await fx.q("UPDATE payment_reconciliation_cases SET opened_at = $2 WHERE id = $1", [id, minutes(-index)]);
      }
      const orderIntent = await f.intent({ userId, kind: "order", status: "expired", deadlineAt: minutes(-90) });
      const orderCase = await f.reconciliationCase({ intentId: orderIntent, kind: "order", reason: "late_success", amountToman: 77_000 });
      await fx.q("UPDATE payment_reconciliation_cases SET opened_at = $2 WHERE id = $1", [orderCase, minutes(1)]);
      const resolvedIntent = await f.intent({ userId, status: "expired", deadlineAt: minutes(-90) });
      const resolved = await f.reconciliationCase({ intentId: resolvedIntent });
      await fx.q(
        `UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'no_funds_received', resolved_by = $2, resolved_at = now(), evidence_reference = 'r', resolution_reason = 'ok' WHERE id = $1`,
        [resolved, userId],
      );
      const { openCases } = await detail(userId);
      expect(openCases).toHaveLength(7);
      expect(openCases.map((c) => c.reason).sort()).toEqual([...reasons, "late_success"].sort());
      // Newest first; the order case carries its order number, the top-up cases none.
      expect(openCases[0]).toMatchObject({ id: orderCase, intentKind: "order", reason: "late_success", expectedAmountToman: 77_000, openedAt: minutes(1).toISOString() });
      const [order] = await fx.q("SELECT o.order_number FROM payment_intents i JOIN orders o ON o.id = i.order_id WHERE i.id = $1", [orderIntent]);
      expect(openCases[0]!.orderNumber).toBe(Number(order!.order_number));
      expect(openCases.slice(1).every((c) => c.intentKind === "wallet_topup" && c.orderNumber === null)).toBe(true);
      expect(openCases.find((c) => c.id === resolved)).toBeUndefined();
    });

    it("does not show another user's holds, top-ups or cases", async () => {
      const f = factory();
      const a = await f.user();
      const b = await f.user();
      const accountB = await f.account({ userId: b, postedBalanceToman: 10_000 });
      await f.hold({ accountId: accountB, amountToman: 1_000 });
      await f.intent({ userId: b, status: "open", deadlineAt: minutes(5) });
      expect(await detail(a)).toMatchObject({ holds: [], pendingTopups: [], openCases: [] });
    });
  });

  describe("transactions", () => {
    it("pages by 20, newest first by created_at then id, with a real total and an empty page past the end", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      const ids: string[] = [];
      for (let i = 0; i < 25; i += 1) ids.push((await f.post({ accountId, type: "topup_credit", amountToman: 1_000, createdAt: minutes(-i) })).id);
      const first = await history(userId, 1);
      const second = await history(userId, 2);
      expect([first.items.length, second.items.length, first.total]).toEqual([20, 5, 25]);
      expect([...first.items, ...second.items].map((item) => item.id)).toEqual(ids);
      expect(await history(userId, 9)).toMatchObject({ items: [], total: 25, page: 9 });
    });

    it("breaks ties on the time by id, descending", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      const ids = [];
      for (let i = 0; i < 3; i += 1) ids.push((await f.post({ accountId, type: "topup_credit", amountToman: 1_000, createdAt: minutes(0) })).id);
      expect((await history(userId)).items.map((item) => item.id)).toEqual([...ids].sort().reverse());
    });

    it("carries type, signed amount, balance after, order number, intent and reason, and the adjusting admin only on adjustments", async () => {
      const f = factory();
      const userId = await f.user();
      const admin = await f.user();
      await fx.q("UPDATE users SET given_name = 'Sara', family_name = 'Admin' WHERE id = $1", [admin]);
      const nameless = await f.user();
      const accountId = await f.account({ userId });
      const credit = await f.post({ accountId, type: "topup_credit", amountToman: 500_000, createdAt: minutes(-40) });
      const debit = await f.post({ accountId, type: "order_debit", amountToman: -120_000, createdAt: minutes(-30) });
      const named = await f.post({ accountId, type: "adjustment", amountToman: 30_000, actorUserId: admin, reason: "Courier delay goodwill", createdAt: minutes(-20) });
      const anonymous = await f.post({ accountId, type: "adjustment", amountToman: -10_000, actorUserId: nameless, reason: "Correction", createdAt: minutes(-10) });
      const { items } = await history(userId);
      expect(items.map((item) => item.id)).toEqual([anonymous.id, named.id, debit.id, credit.id]);
      expect(items[0]).toMatchObject({ type: "adjustment", amountToman: -10_000, balanceAfterToman: 400_000, reason: "Correction", actor: { id: nameless, name: null }, orderNumber: null, paymentIntentId: null });
      expect(items[1]).toMatchObject({ amountToman: 30_000, balanceAfterToman: 410_000, reason: "Courier delay goodwill", actor: { id: admin, name: "Sara Admin" } });
      expect(items[2]).toEqual({
        id: debit.id, type: "order_debit", amountToman: -120_000, balanceAfterToman: 380_000, createdAt: minutes(-30).toISOString(),
        orderNumber: debit.orderNumber, paymentIntentId: null, reason: null, actor: null,
      });
      expect(items[3]).toMatchObject({ type: "topup_credit", amountToman: 500_000, paymentIntentId: credit.paymentIntentId, orderNumber: null, actor: null });
    });

    it("lists holds nowhere and another user's entries never", async () => {
      const f = factory();
      const a = await f.user();
      const b = await f.user();
      const accountA = await f.account({ userId: a });
      const accountB = await f.account({ userId: b });
      await f.post({ accountId: accountA, type: "topup_credit", amountToman: 5_000 });
      await f.post({ accountId: accountB, type: "topup_credit", amountToman: 9_000 });
      await f.hold({ accountId: accountA, amountToman: 1_000 });
      expect((await history(a)).items.map((item) => item.amountToman)).toEqual([5_000]);
    });
  });

  it("reads change nothing: no wallet row, no expiry, no audit event", async () => {
    const f = factory();
    const empty = await f.user();
    const funded = await f.user();
    const accountId = await f.account({ userId: funded });
    await f.post({ accountId, type: "topup_credit", amountToman: 5_000 });
    const stale = await f.intent({ userId: funded, status: "open", deadlineAt: minutes(-30) });
    const snapshot = async () => JSON.stringify([await fx.q("SELECT * FROM wallet_accounts ORDER BY id"), await fx.q("SELECT * FROM payment_intents ORDER BY id"), await fx.q("SELECT * FROM wallet_ledger_entries"), await fx.q("SELECT id FROM admin_audit_events")]);
    const before = await snapshot();
    for (const userId of [empty, funded]) {
      await detail(userId);
      await history(userId);
    }
    expect(await snapshot()).toBe(before);
    expect((await fx.q("SELECT status FROM payment_intents WHERE id = $1", [stale]))[0]!.status).toBe("open");
  });
});
