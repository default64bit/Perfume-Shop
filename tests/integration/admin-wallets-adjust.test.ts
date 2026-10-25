// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMockGatewayState, createMockPaymentProvider } from "../../server/payments/mock-provider";
import { adjustWallet } from "../../server/services/admin-wallets.service";
import type { AdminActor } from "../../server/services/authorization";
import { handlePaymentCallback } from "../../server/services/payment-callback.service";
import { createTopup } from "../../server/services/topups.service";
import { getWallet, listWalletTransactions } from "../../server/services/wallet.service";
import type { WalletAdjustmentBody } from "../../shared/schemas/admin-wallets";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the wallet adjustment and the shared ledger writer (admin-wallets
// spec "Wallet adjustment"): the row lock, the caps, idempotency, the audit event and its rollback,
// and the race with top-up settlement.
dbSuite("admin wallet adjustment", () => {
  const fx = useCatalogFixtures();
  // One factory for the file: its phone numbers are unique per instance.
  const shared = createWalletFactory(fx.q);
  const factory = () => shared;
  const NOBODY = "00000000-0000-4000-8000-000000000000";
  let adminId: string;
  const actorOf = (userId: string): AdminActor => ({ userId, permissions: ["view-wallets", "adjust-wallets"], isSuper: false, has: () => true });
  const body = (over: Partial<WalletAdjustmentBody> = {}): WalletAdjustmentBody => ({ direction: "credit", amountToman: 50_000, reason: "Welcome gift", requestId: randomUUID(), ...over });
  const adjust = (userId: string, input: WalletAdjustmentBody, actorId = adminId, context = { actorUserId: actorId }) =>
    adjustWallet({ db: fx.db }, actorOf(actorId), context, userId, input);
  const rejection = async (promise: Promise<unknown>) => (await promise.then(() => null, (error: unknown) => error)) as { statusCode: number; data: { code: string; availableToman?: number } };
  const wallet = async (userId: string) => (await fx.q("SELECT * FROM wallet_accounts WHERE user_id = $1", [userId]))[0];
  const entries = (userId: string) => fx.q("SELECT l.* FROM wallet_ledger_entries l JOIN wallet_accounts w ON w.id = l.wallet_account_id WHERE w.user_id = $1 ORDER BY l.created_at, l.id", [userId]);
  const audits = () => fx.q("SELECT * FROM admin_audit_events WHERE action = 'wallet.adjust' ORDER BY created_at");
  const count = async (sql: string) => Number((await fx.q(sql))[0]!.count);

  beforeEach(async () => {
    adminId = await fx.user();
  });
  afterEach(async () => {
    for (const table of ["payment_reconciliation_cases", "wallet_holds", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_accounts", "order_state_history", "order_items", "orders"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  /** A wallet of the given posted balance and active hold, built from the ledger like production. */
  async function funded(posted: number, held = 0) {
    const f = factory();
    const userId = await f.user();
    const accountId = await f.account({ userId });
    if (posted) await f.post({ accountId, type: "topup_credit", amountToman: posted });
    if (held) await f.hold({ accountId, amountToman: held });
    return { userId, accountId };
  }

  describe("a credit", () => {
    it("to a user with no wallet row creates the row and exactly one adjustment entry, with the audit event", async () => {
      const userId = await fx.user();
      const input = body({ amountToman: 50_000, reason: "Welcome gift" });
      const { result, replayed } = await adjust(userId, input);
      expect(replayed).toBe(false);
      expect(result.balances).toEqual({ postedBalanceToman: 50_000, heldToman: 0, availableToman: 50_000 });
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "50000", held_total_toman: "0" });
      const rows = await entries(userId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ type: "adjustment", amount_toman: "50000", balance_after_toman: "50000", actor_user_id: adminId, reason: "Welcome gift", idempotency_key: `adjustment:${input.requestId}`, order_id: null, payment_intent_id: null });
      expect(result.entry).toMatchObject({ id: rows[0]!.id, type: "adjustment", amountToman: 50_000, balanceAfterToman: 50_000, reason: "Welcome gift", actor: { id: adminId } });
      const [event, ...rest] = await audits();
      expect(rest).toEqual([]);
      expect(event).toMatchObject({ actor_user_id: adminId, entity_type: "wallet", entity_id: (await wallet(userId))!.id, outcome: "success", reason: "Welcome gift" });
      expect(event!.change_summary).toEqual({ userId, amountToman: 50_000, balanceBeforeToman: 0, balanceAfterToman: 50_000, ledgerEntryId: rows[0]!.id });
    });

    it("adds to an existing balance and keeps holds untouched", async () => {
      const { userId } = await funded(100_000, 30_000);
      const { result } = await adjust(userId, body({ amountToman: 20_000 }));
      expect(result.balances).toEqual({ postedBalanceToman: 120_000, heldToman: 30_000, availableToman: 90_000 });
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "120000", held_total_toman: "30000" });
    });

    it("works on a disabled user's wallet", async () => {
      const { userId } = await funded(10_000);
      await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [userId]);
      expect((await adjust(userId, body({ amountToman: 5_000 }))).result.balances.postedBalanceToman).toBe(15_000);
    });
  });

  describe("a deduction", () => {
    it("within Spendable posts a negative entry and lowers the balance", async () => {
      const { userId } = await funded(500_000, 200_000);
      const { result } = await adjust(userId, body({ direction: "debit", amountToman: 100_000, reason: "Duplicate refund" }));
      expect(result.entry).toMatchObject({ amountToman: -100_000, balanceAfterToman: 400_000 });
      expect(result.balances).toEqual({ postedBalanceToman: 400_000, heldToman: 200_000, availableToman: 200_000 });
      expect((await audits())[0]!.change_summary).toMatchObject({ amountToman: -100_000, balanceBeforeToman: 500_000, balanceAfterToman: 400_000 });
    });

    it("exactly at Spendable succeeds and leaves the held funds in place", async () => {
      const { userId } = await funded(500_000, 200_000);
      const { result } = await adjust(userId, body({ direction: "debit", amountToman: 300_000 }));
      expect(result.balances).toEqual({ postedBalanceToman: 200_000, heldToman: 200_000, availableToman: 0 });
    });

    it("beyond Spendable is 422 insufficient_funds with the current Spendable, and nothing is posted", async () => {
      const { userId } = await funded(500_000, 200_000);
      const error = await rejection(adjust(userId, body({ direction: "debit", amountToman: 300_001 })));
      expect([error.statusCode, error.data.code, error.data.availableToman]).toEqual([422, "insufficient_funds", 300_000]);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "500000", held_total_toman: "200000" });
      expect(await entries(userId)).toHaveLength(1); // only the factory's top-up credit
      expect(await audits()).toEqual([]);
    });

    it("on a user without a wallet row always fails and creates no row", async () => {
      const userId = await fx.user();
      const error = await rejection(adjust(userId, body({ direction: "debit", amountToman: 1 })));
      expect([error.statusCode, error.data.code, error.data.availableToman]).toEqual([422, "insufficient_funds", 0]);
      expect(await count("SELECT count(*) FROM wallet_accounts WHERE user_id = '" + userId + "'")).toBe(0);
      expect(await audits()).toEqual([]);
    });
  });

  describe("guards", () => {
    it("refuses an admin their own wallet with 403 own_wallet, creating nothing", async () => {
      const error = await rejection(adjust(adminId, body()));
      expect([error.statusCode, error.data.code]).toEqual([403, "own_wallet"]);
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
    });

    it("answers 404 not_found for an unknown user, creating nothing", async () => {
      expect(await rejection(adjust(NOBODY, body()))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
      expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
    });
  });

  describe("idempotency", () => {
    it("a replay with the same request id and values returns the original entry (replayed) and posts nothing", async () => {
      const userId = await fx.user();
      const input = body({ amountToman: 40_000 });
      const first = await adjust(userId, input);
      const again = await adjust(userId, input);
      expect(first.replayed).toBe(false);
      expect(again.replayed).toBe(true);
      expect(again.result.entry).toEqual(first.result.entry);
      expect(again.result.balances).toEqual(first.result.balances);
      expect(await entries(userId)).toHaveLength(1);
      expect(await audits()).toHaveLength(1);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "40000" });
    });

    it("a replay of a deduction still answers the original entry, though Spendable has since changed", async () => {
      const { userId } = await funded(100_000);
      const input = body({ direction: "debit", amountToman: 100_000 });
      await adjust(userId, input);
      const again = await adjust(userId, input);
      expect(again.replayed).toBe(true);
      expect(again.result.balances.postedBalanceToman).toBe(0);
      expect(await audits()).toHaveLength(1);
    });

    it("concurrent requests with one request id post exactly one entry and one audit event, and both answer that entry", async () => {
      for (let round = 0; round < 4; round += 1) {
        const userId = await fx.user();
        const input = body({ amountToman: 25_000 });
        const results = await Promise.all([adjust(userId, input), adjust(userId, input), adjust(userId, input)]);
        expect(results.filter((r) => !r.replayed)).toHaveLength(1);
        expect(new Set(results.map((r) => r.result.entry.id)).size).toBe(1);
        expect(await entries(userId)).toHaveLength(1);
        expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "25000" });
      }
      expect(await audits()).toHaveLength(4);
    });

    it("the same request id with a different amount, direction, reason or user is 409 idempotency_conflict and posts nothing", async () => {
      const { userId } = await funded(500_000);
      const other = await funded(500_000);
      const input = body({ amountToman: 10_000, reason: "Original reason" });
      await adjust(userId, input);
      for (const changed of [{ amountToman: 10_001 }, { direction: "debit" as const }, { reason: "Another reason" }]) {
        expect((await rejection(adjust(userId, { ...input, ...changed }))).data.code, JSON.stringify(changed)).toBe("idempotency_conflict");
      }
      expect(await rejection(adjust(other.userId, input))).toMatchObject({ statusCode: 409, data: { code: "idempotency_conflict" } });
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "510000" });
      expect(await wallet(other.userId)).toMatchObject({ posted_balance_toman: "500000" });
      expect(await audits()).toHaveLength(1);
    });

    it("different request ids post separately", async () => {
      const userId = await fx.user();
      await adjust(userId, body({ amountToman: 1_000 }));
      await adjust(userId, body({ amountToman: 1_000 }));
      expect(await entries(userId)).toHaveLength(2);
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "2000" });
    });
  });

  describe("concurrency", () => {
    it("two deductions that together exceed Spendable: exactly one succeeds, the other is insufficient_funds", async () => {
      const { userId } = await funded(100_000);
      const results = await Promise.allSettled([adjust(userId, body({ direction: "debit", amountToman: 70_000 })), adjust(userId, body({ direction: "debit", amountToman: 70_000 }))]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const lost = results.find((r): r is PromiseRejectedResult => r.status === "rejected")!;
      expect(lost.reason).toMatchObject({ statusCode: 422, data: { code: "insufficient_funds", availableToman: 30_000 } });
      expect(await wallet(userId)).toMatchObject({ posted_balance_toman: "30000" });
    });

    it("an adjustment racing a top-up settlement on one wallet: both apply, the counters equal the ledger and the balance chain is consistent", async () => {
      const CALLBACK = "https://shop.test/api/v1/payments/callback/mock";
      const gateway = createMockGatewayState();
      const provider = createMockPaymentProvider(gateway);
      const now = () => new Date();
      for (let round = 0; round < 4; round += 1) {
        const userId = await fx.user();
        await adjust(userId, body({ amountToman: 10_000 })); // a wallet row to race on
        const created = await createTopup({ userId, amountToman: 60_000, locale: "fa" }, { db: fx.db, provider, callbackUrl: CALLBACK, now });
        const authority = created.redirectUrl.split("/").pop()!;
        await Promise.all([
          handlePaymentCallback({ Authority: authority, Status: "OK" }, { db: fx.db, provider, now }),
          adjust(userId, body({ amountToman: 5_000 })),
          adjust(userId, body({ direction: "debit", amountToman: 2_000 })),
        ]);
        const rows = await entries(userId);
        expect(rows).toHaveLength(4);
        const sum = rows.reduce((total, row) => total + Number(row.amount_toman), 0);
        expect(Number((await wallet(userId))!.posted_balance_toman)).toBe(sum);
        expect(sum).toBe(10_000 + 60_000 + 5_000 - 2_000);
        // Ordered by commit time, every balance_after is the running sum of the amounts before it.
        let running = 0;
        for (const row of rows) {
          running += Number(row.amount_toman);
          expect(Number(row.balance_after_toman)).toBe(running);
        }
      }
    });
  });

  it("rolls everything back when the audit event cannot be written: no wallet row, no entry, no balance", async () => {
    const userId = await fx.user();
    await expect(adjust(userId, body(), adminId, { actorUserId: NOBODY })).rejects.toThrow();
    expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(0);
    expect(await count("SELECT count(*) FROM wallet_ledger_entries")).toBe(0);
    const { userId: existing } = await funded(10_000);
    await expect(adjust(existing, body({ direction: "debit", amountToman: 4_000 }), adminId, { actorUserId: NOBODY })).rejects.toThrow();
    expect(await wallet(existing)).toMatchObject({ posted_balance_toman: "10000" });
    expect(await entries(existing)).toHaveLength(1);
  });

  it("shows the shopper a Shop adjustment with the reason and no admin identity", async () => {
    const userId = await fx.user();
    await fx.q("UPDATE users SET given_name = 'Sara', family_name = 'Admin' WHERE id = $1", [adminId]);
    await adjust(userId, body({ amountToman: 50_000, reason: "Welcome gift" }));
    const history = await listWalletTransactions({ db: fx.db, userId });
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({ type: "adjustment", amountToman: 50_000, reason: "Welcome gift" });
    expect(JSON.stringify(history)).not.toMatch(/Sara|Admin|actor|"adminId"/i);
    expect(JSON.stringify(history)).not.toContain(adminId);
    expect(await getWallet({ db: fx.db, userId, now: () => new Date(), topupLimits: { minToman: 1_000, maxToman: 100_000_000 } })).toMatchObject({ postedBalanceToman: 50_000, availableToman: 50_000 });
  });
});
