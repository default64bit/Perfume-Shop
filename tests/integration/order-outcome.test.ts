// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { getPaymentOutcome } from "../../server/services/order-outcome.service";
import { createOrderFactory } from "../fixtures/order-factory";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The result page's read of an order's payment (checkout spec; matrix O4's server half for the owner rule).
dbSuite("payment outcome", () => {
  const fx = useCatalogFixtures();
  const orders = () => createOrderFactory(fx.q);
  const outcomeOf = (userId: string, orderId: string) => getPaymentOutcome({ db: fx.db, userId, orderId });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string } }) => error);

  afterEach(async () => {
    for (const table of ["wallet_ledger_entries", "wallet_accounts", "order_state_history", "order_items", "orders"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  it("reads a paid order as paid, with its lines, total and what the wallet paid", async () => {
    const userId = await fx.user();
    const order = await orders().order({ userId, state: "paid", lines: [{ unitPriceToman: 400_000, quantity: 2, sizeMl: 50 }] });
    const wallet = createWalletFactory(fx.q);
    await wallet.account({ userId, postedBalanceToman: 5_000_000 });
    await wallet.post({ accountId: (await wallet.accountOf(userId))!, type: "order_debit", amountToman: -order.payableTotalToman, orderId: order.id });
    const outcome = await outcomeOf(userId, order.id);
    expect(outcome).toMatchObject({ outcome: "paid", orderNumber: order.orderNumber, deadlineAt: null, canContinue: false, canCancel: false, startFailed: false, payableTotalToman: order.payableTotalToman, walletToman: order.payableTotalToman });
    expect(outcome.items).toEqual([{ perfumeNameFa: "ع", perfumeNameEn: "Factory perfume", sizeMl: 50, quantity: 2, lineSubtotalToman: 800_000 }]);
  });

  it("still reads an order that moved on after payment as paid", async () => {
    const userId = await fx.user();
    const order = await orders().order({ userId, state: "shipped" });
    expect((await outcomeOf(userId, order.id)).outcome).toBe("paid");
  });

  it("reads a pending order as pending and an order that ended unpaid as ended", async () => {
    const userId = await fx.user();
    const pending = await orders().order({ userId, state: "pending_payment" });
    const expired = await orders().order({ userId, state: "expired" });
    expect((await outcomeOf(userId, pending.id)).outcome).toBe("pending");
    expect((await outcomeOf(userId, expired.id)).outcome).toBe("ended");
  });

  it("answers 404 for another shopper's order and for one that does not exist", async () => {
    const owner = await fx.user();
    const stranger = await fx.user();
    const order = await orders().order({ userId: owner, state: "paid" });
    expect(await failure(outcomeOf(stranger, order.id))).toMatchObject({ statusCode: 404, data: { code: "order_not_found" } });
    expect(await failure(outcomeOf(owner, "0190a000-0000-7000-8000-000000000999"))).toMatchObject({ statusCode: 404 });
  });
});
