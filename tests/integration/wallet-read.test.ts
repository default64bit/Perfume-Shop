// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { getWallet, listWalletTransactions } from "../../server/services/wallet.service";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the wallet reads (wallet spec: balances, pending payments, history,
// the lazily created account).
dbSuite("wallet reads", () => {
  const fx = useCatalogFixtures();
  const factory = () => createWalletFactory(fx.q);
  const NOW = new Date("2026-10-23T12:00:00.000Z");
  const LIMITS = { minToman: 1_000, maxToman: 100_000_000 };
  const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
  const wallet = (userId: string) => getWallet({ db: fx.db, userId, now: () => NOW, topupLimits: LIMITS });
  const history = (userId: string, cursor?: string) => listWalletTransactions({ db: fx.db, userId, cursor });
  const count = async (sql: string, params: unknown[] = []) => Number((await fx.q(sql, params))[0].count);
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; fieldErrors?: unknown } }) => error);

  // The shared fixtures delete users before each test; money tables that reference them go first.
  afterEach(async () => {
    for (const table of ["payment_reconciliation_cases", "wallet_holds", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_accounts", "order_state_history", "order_items", "orders"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  describe("balances", () => {
    it("reads a user with no wallet row as zeros and never creates the row", async () => {
      const userId = await fx.user();
      expect(await wallet(userId)).toEqual({ postedBalanceToman: 0, heldToman: 0, availableToman: 0, pendingTopups: [], topupLimits: LIMITS });
      expect(await history(userId)).toEqual({ items: [], nextCursor: null });
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
    });

    it("shows posted, held and available as posted minus active holds", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      await f.post({ accountId, type: "topup_credit", amountToman: 500_000 });
      await f.hold({ accountId, amountToman: 200_000 });
      expect(await wallet(userId)).toMatchObject({ postedBalanceToman: 500_000, heldToman: 200_000, availableToman: 300_000 });
    });

    it("does not subtract consumed or released holds, and adds up to the ledger", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      await f.post({ accountId, type: "topup_credit", amountToman: 800_000 });
      await f.post({ accountId, type: "order_debit", amountToman: -150_000 });
      await f.post({ accountId, type: "refund_credit", amountToman: 50_000 });
      await f.hold({ accountId, amountToman: 100_000, status: "consumed" });
      await f.hold({ accountId, amountToman: 70_000, status: "released" });
      const read = await wallet(userId);
      expect(read).toMatchObject({ postedBalanceToman: 700_000, heldToman: 0, availableToman: 700_000 });
      const ledgerSum = Number((await fx.q("SELECT sum(amount_toman) AS s FROM wallet_ledger_entries WHERE wallet_account_id = $1", [accountId]))[0].s);
      expect(read.postedBalanceToman).toBe(ledgerSum);
    });

    it("shows a zero hold as 0 and the whole balance as available", async () => {
      const f = factory();
      const userId = await f.user();
      await f.account({ userId, postedBalanceToman: 42_000 });
      expect(await wallet(userId)).toMatchObject({ postedBalanceToman: 42_000, heldToman: 0, availableToman: 42_000 });
    });

    it("never shows another user's balance", async () => {
      const f = factory();
      const [mine, theirs] = [await f.user(), await f.user()];
      await f.account({ userId: theirs, postedBalanceToman: 9_000_000, heldTotalToman: 1_000 });
      await f.account({ userId: mine, postedBalanceToman: 5_000 });
      expect(await wallet(mine)).toMatchObject({ postedBalanceToman: 5_000, heldToman: 0, availableToman: 5_000 });
    });

    it("returns the top-up limits it is given", async () => {
      expect((await getWallet({ db: fx.db, userId: await fx.user(), now: () => NOW, topupLimits: { minToman: 5, maxToman: 10 } })).topupLimits).toEqual({ minToman: 5, maxToman: 10 });
    });
  });

  describe("pending top-ups", () => {
    it("lists each open top-up with its own amount and deadline, newest first, never merged", async () => {
      const f = factory();
      const userId = await f.user();
      const older = await f.intent({ userId, amountToman: 100_000, createdAt: minutes(-10), deadlineAt: minutes(5) });
      const newer = await f.intent({ userId, amountToman: 250_000, createdAt: minutes(-2), deadlineAt: minutes(13) });
      const read = await wallet(userId);
      expect(read.pendingTopups).toEqual([
        { id: newer, amountToman: 250_000, state: "waiting", deadlineAt: minutes(13).toISOString(), canContinue: true },
        { id: older, amountToman: 100_000, state: "waiting", deadlineAt: minutes(5).toISOString(), canContinue: true },
      ]);
    });

    describe("Continue payment", () => {
      const stateOf = async (userId: string, id: string) => (await wallet(userId)).pendingTopups.find((row) => row.id === id);

      it.each([
        [0, true],
        [1, true],
        [2, true],
        [3, false],
      ])("is %s redirects used: allowed %s", async (redirectCount, allowed) => {
        const f = factory();
        const userId = await f.user();
        const id = await f.intent({ userId, createdAt: minutes(-10), deadlineAt: minutes(5), redirectCount });
        expect((await stateOf(userId, id))?.canContinue).toBe(allowed);
      });

      it("is refused while the current attempt's verification is taken and not failed, and allowed again once that payment failed", async () => {
        const f = factory();
        const userId = await f.user();
        const id = await f.intent({ userId, createdAt: minutes(-10), deadlineAt: minutes(5), redirectCount: 1 });
        const attemptId = await f.attempt({ intentId: id });
        await fx.q("UPDATE payment_attempts SET callback_received_at = $2, verification_started_at = $2 WHERE id = $1", [attemptId, minutes(-1)]);
        expect((await stateOf(userId, id))?.canContinue).toBe(false);
        await fx.q("UPDATE payment_attempts SET status = 'failed' WHERE id = $1", [attemptId]);
        expect((await stateOf(userId, id))?.canContinue).toBe(true);
      });

      it("is refused for a top-up under review", async () => {
        const f = factory();
        const userId = await f.user();
        const id = await f.intent({ userId, createdAt: minutes(-10), deadlineAt: minutes(5), redirectCount: 1 });
        await f.reconciliationCase({ intentId: id, reason: "unknown" });
        expect(await stateOf(userId, id)).toMatchObject({ state: "under_review", canContinue: false });
      });
    });

    it("does not list an open intent past its deadline, nor failed, cancelled, expired or settled ones", async () => {
      const f = factory();
      const userId = await f.user();
      await f.intent({ userId, status: "open", createdAt: minutes(-30), deadlineAt: minutes(-15) });
      await f.intent({ userId, status: "open", createdAt: minutes(-30), deadlineAt: minutes(-0.001) });
      for (const status of ["cancelled", "expired", "settled"] as const) await f.intent({ userId, status, createdAt: minutes(-30), deadlineAt: minutes(-15) });
      // A deadline in the future on an intent that has already ended is not pending either.
      for (const status of ["cancelled", "expired", "settled"] as const) await f.intent({ userId, status, deadlineAt: minutes(10) });
      expect((await wallet(userId)).pendingTopups).toEqual([]);
    });

    it("lists an intent whose deadline is exactly now as not pending, and one a moment later as waiting", async () => {
      const f = factory();
      const userId = await f.user();
      await f.intent({ userId, deadlineAt: NOW });
      const later = await f.intent({ userId, deadlineAt: new Date(NOW.getTime() + 1) });
      expect((await wallet(userId)).pendingTopups.map((row) => row.id)).toEqual([later]);
    });

    it("does not list order intents or other users' top-ups", async () => {
      const f = factory();
      const [mine, theirs] = [await f.user(), await f.user()];
      await f.intent({ userId: mine, kind: "order", deadlineAt: minutes(10) });
      await f.intent({ userId: theirs, deadlineAt: minutes(10) });
      expect((await wallet(mine)).pendingTopups).toEqual([]);
    });

    it.each(["unknown", "late_success", "amount_mismatch"] as const)("lists an expired top-up with an open %s case as under review", async (reason) => {
      const f = factory();
      const userId = await f.user();
      const id = await f.intent({ userId, status: "expired", amountToman: 300_000, createdAt: minutes(-60), deadlineAt: minutes(-30) });
      await f.reconciliationCase({ intentId: id, reason, amountToman: 300_000 });
      expect((await wallet(userId)).pendingTopups).toEqual([{ id, amountToman: 300_000, state: "under_review", deadlineAt: minutes(-30).toISOString(), canContinue: false }]);
    });

    it("shows under review rather than waiting for an open intent whose outcome is unknown", async () => {
      const f = factory();
      const userId = await f.user();
      const id = await f.intent({ userId, status: "open", deadlineAt: minutes(8) });
      await f.reconciliationCase({ intentId: id, reason: "unknown" });
      expect((await wallet(userId)).pendingTopups).toEqual([expect.objectContaining({ id, state: "under_review" })]);
    });

    it.each(["no_callback", "superseded_success", "duplicate_success"] as const)("does not list an expired top-up whose only case is %s", async (reason) => {
      const f = factory();
      const userId = await f.user();
      const id = await f.intent({ userId, status: "expired", createdAt: minutes(-60), deadlineAt: minutes(-30) });
      await f.reconciliationCase({ intentId: id, reason });
      expect((await wallet(userId)).pendingTopups).toEqual([]);
    });

    it("stops listing a top-up once its case is resolved", async () => {
      const f = factory();
      const userId = await f.user();
      const id = await f.intent({ userId, status: "expired", createdAt: minutes(-60), deadlineAt: minutes(-30) });
      const caseId = await f.reconciliationCase({ intentId: id, reason: "unknown" });
      expect((await wallet(userId)).pendingTopups).toHaveLength(1);
      const admin = await f.user();
      await fx.q(
        `UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'no_funds_received', resolved_by = $2, resolved_at = now(), evidence_reference = 'portal', resolution_reason = 'nothing received' WHERE id = $1`,
        [caseId, admin],
      );
      expect((await wallet(userId)).pendingTopups).toEqual([]);
    });

    it("reads a user with pending top-ups but no wallet row as zero balances plus the pending list, still creating no row", async () => {
      const f = factory();
      const userId = await f.user();
      await f.intent({ userId, deadlineAt: minutes(10) });
      const read = await wallet(userId);
      expect(read).toMatchObject({ postedBalanceToman: 0, heldToman: 0, availableToman: 0 });
      expect(read.pendingTopups).toHaveLength(1);
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
    });
  });

  describe("history", () => {
    async function fill(f: ReturnType<typeof factory>, n: number, userId: string) {
      const accountId = await f.account({ userId });
      const ids: string[] = [];
      for (let i = 0; i < n; i += 1) {
        const entry = await f.post({ accountId, type: "topup_credit", amountToman: 1_000 + i, createdAt: new Date(NOW.getTime() - (n - i) * 60_000) });
        ids.push(entry.id);
      }
      return { accountId, ids };
    }

    it("returns up to 20 entries newest first with a cursor, then the rest without one", async () => {
      const f = factory();
      const userId = await f.user();
      const { ids } = await fill(f, 45, userId);
      const first = await history(userId);
      expect(first.items).toHaveLength(20);
      expect(first.items.map((item) => item.id)).toEqual(ids.slice(-20).reverse());
      expect(first.nextCursor).toEqual(expect.any(String));
      const second = await history(userId, first.nextCursor!);
      const third = await history(userId, second.nextCursor!);
      expect(second.items).toHaveLength(20);
      expect(third.items).toHaveLength(5);
      expect(third.nextCursor).toBeNull();
      const all = [...first.items, ...second.items, ...third.items].map((item) => item.id);
      expect(all).toEqual([...ids].reverse());
      expect(new Set(all).size).toBe(45);
    });

    it("has no cursor when the history fits one page, including exactly 20 entries", async () => {
      const f = factory();
      const userId = await f.user();
      await fill(f, 20, userId);
      const page = await history(userId);
      expect(page.items).toHaveLength(20);
      expect(page.nextCursor).toBeNull();
    });

    it("keeps pages stable while newer entries are posted between requests: no gaps, no repeats", async () => {
      const f = factory();
      const userId = await f.user();
      const { accountId, ids } = await fill(f, 45, userId);
      const first = await history(userId);
      // Two credits arrive after the first page was read, one of them sharing a timestamp with the newest entry.
      const newest = new Date(NOW.getTime() - 60_000);
      await f.post({ accountId, type: "topup_credit", amountToman: 5_000, createdAt: new Date(NOW.getTime()) });
      await f.post({ accountId, type: "topup_credit", amountToman: 6_000, createdAt: newest });
      const second = await history(userId, first.nextCursor!);
      const third = await history(userId, second.nextCursor!);
      const seen = [...first.items, ...second.items, ...third.items].map((item) => item.id);
      expect(seen).toEqual([...ids].reverse());
      // A fresh read from the top sees the new credits first.
      const fresh = await history(userId);
      expect(fresh.items[0]!.amountToman).toBe(5_000);
    });

    it("pages correctly through entries that share a millisecond and differ only in microseconds", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      const ids: string[] = [];
      for (let i = 0; i < 25; i += 1) ids.push((await f.post({ accountId, type: "topup_credit", amountToman: 1_000 + i })).id);
      // The ledger is immutable by trigger; like the fixtures do elsewhere, rewrite time with triggers off.
      await fx.q("ALTER TABLE wallet_ledger_entries DISABLE TRIGGER ALL");
      for (const [i, id] of ids.entries()) {
        await fx.q("UPDATE wallet_ledger_entries SET created_at = $2::timestamptz WHERE id = $1", [id, `2026-10-23 10:00:00.${String(123_000 + i * 7).padStart(6, "0")}+00`]);
      }
      await fx.q("ALTER TABLE wallet_ledger_entries ENABLE TRIGGER ALL");
      const first = await history(userId);
      const second = await history(userId, first.nextCursor!);
      const all = [...first.items, ...second.items].map((item) => item.id);
      expect(all).toEqual([...ids].reverse());
    });

    it("breaks timestamp ties by id so equal times never repeat or skip", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      const same = new Date("2026-10-23T09:00:00.000Z");
      const ids: string[] = [];
      for (let i = 0; i < 30; i += 1) ids.push((await f.post({ accountId, type: "topup_credit", amountToman: 1_000 + i, createdAt: same })).id);
      const first = await history(userId);
      const second = await history(userId, first.nextCursor!);
      const all = [...first.items, ...second.items].map((item) => item.id);
      expect(all).toHaveLength(30);
      expect(new Set(all).size).toBe(30);
      expect(all).toEqual([...ids].sort().reverse());
    });

    it("shows each type with its signed amount, the order number for payments and refunds and the reason for an adjustment only", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      const topup = await f.post({ accountId, type: "topup_credit", amountToman: 500_000, createdAt: minutes(-50) });
      const late = await f.post({ accountId, type: "late_topup_credit", amountToman: 120_000, createdAt: minutes(-40) });
      const debit = await f.post({ accountId, type: "order_debit", amountToman: -200_000, createdAt: minutes(-30) });
      const refund = await f.post({ accountId, type: "refund_credit", amountToman: 200_000, createdAt: minutes(-20) });
      const adjustment = await f.post({ accountId, type: "adjustment", amountToman: -10_000, reason: "Duplicate promo credit", createdAt: minutes(-10) });
      const { items } = await history(userId);
      expect(items).toEqual([
        { id: adjustment.id, type: "adjustment", amountToman: -10_000, createdAt: minutes(-10).toISOString(), orderId: null, orderNumber: null, reason: "Duplicate promo credit" },
        { id: refund.id, type: "refund_credit", amountToman: 200_000, createdAt: minutes(-20).toISOString(), orderId: refund.orderId, orderNumber: refund.orderNumber, reason: null },
        { id: debit.id, type: "order_debit", amountToman: -200_000, createdAt: minutes(-30).toISOString(), orderId: debit.orderId, orderNumber: debit.orderNumber, reason: null },
        { id: late.id, type: "late_topup_credit", amountToman: 120_000, createdAt: minutes(-40).toISOString(), orderId: null, orderNumber: null, reason: null },
        { id: topup.id, type: "topup_credit", amountToman: 500_000, createdAt: minutes(-50).toISOString(), orderId: null, orderNumber: null, reason: null },
      ]);
      expect(debit.orderNumber).toBeGreaterThanOrEqual(100_001);
    });

    it("never exposes the admin's identity or any internal reference", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      const adjustment = await f.post({ accountId, type: "adjustment", amountToman: 25_000, reason: "Goodwill" });
      await f.post({ accountId, type: "order_debit", amountToman: -1_000 });
      const { items } = await history(userId);
      const serialized = JSON.stringify(items);
      expect(serialized).not.toContain(adjustment.actorUserId!);
      expect(serialized).not.toMatch(/actor|admin|idempotency|balanceAfter|paymentIntent|walletAccount|userId/i);
      for (const item of items) expect(Object.keys(item).sort()).toEqual(["amountToman", "createdAt", "id", "orderId", "orderNumber", "reason", "type"]);
    });

    it("never returns a hold as a history row", async () => {
      const f = factory();
      const userId = await f.user();
      const accountId = await f.account({ userId });
      await f.post({ accountId, type: "topup_credit", amountToman: 500_000 });
      await f.hold({ accountId, amountToman: 200_000 });
      await f.hold({ accountId, amountToman: 10_000, status: "released" });
      const { items } = await history(userId);
      expect(items).toHaveLength(1);
      expect(items[0]!.type).toBe("topup_credit");
    });

    it("lists only the user's own entries, even when a cursor taken from another user's history is used", async () => {
      const f = factory();
      const [mine, theirs] = [await f.user(), await f.user()];
      const mineIds = (await fill(f, 3, mine)).ids;
      const theirIds = (await fill(f, 30, theirs)).ids;
      const theirFirst = await history(theirs);
      expect(theirFirst.items.every((item) => theirIds.includes(item.id))).toBe(true);
      const withForeignCursor = await history(mine, theirFirst.nextCursor!);
      expect(withForeignCursor.items.every((item) => mineIds.includes(item.id) || item.id === undefined)).toBe(true);
      const all = (await history(mine)).items.map((item) => item.id);
      expect(all.sort()).toEqual([...mineIds].sort());
      expect(all.some((id) => theirIds.includes(id))).toBe(false);
    });

    it("rejects a malformed or forged cursor with 400 naming the cursor", async () => {
      const userId = await fx.user();
      for (const cursor of ["!!!", "bm9wZQ", Buffer.from(JSON.stringify({ v: 1, t: "x", i: "y" })).toString("base64url")]) {
        expect(await failure(history(userId, cursor)), cursor).toMatchObject({ statusCode: 400, data: { code: "validation_failed", fieldErrors: { cursor: ["invalid"] } } });
      }
    });
  });
});
