// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { listAdminWallets } from "../../server/services/admin-wallets.service";
import { createWalletFactory } from "../fixtures/wallet-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the admin wallets list (admin-wallets spec): order, who appears, the
// phone exception, name search, filters, totals, the pending count, and that a read writes nothing.
dbSuite("admin wallets list", () => {
  const fx = useCatalogFixtures();
  const factory = () => createWalletFactory(fx.q);
  const NOW = new Date("2026-10-23T12:00:00.000Z");
  const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
  const day = (n: number) => new Date(Date.UTC(2026, 9, n, 8));
  const list = (query: Partial<Parameters<typeof listAdminWallets>[1]> = {}) => listAdminWallets({ db: fx.db, now: () => NOW }, { page: 1, ...query });
  const names = async (query?: Parameters<typeof list>[0]) => (await list(query)).items.map((item) => item.givenName ?? item.phoneE164);
  const count = async (sql: string) => Number((await fx.q(sql))[0]!.count);

  /** A user with a wallet row of the given counters, named, with a chosen last-activity time. */
  async function owner(f: ReturnType<typeof factory>, options: { given?: string | null; family?: string | null; posted?: number; held?: number; updatedAt?: Date; status?: "active" | "disabled" } = {}) {
    const userId = await f.user();
    await fx.q("UPDATE users SET given_name = $2, family_name = $3, status = $4 WHERE id = $1", [userId, options.given ?? null, options.family ?? null, options.status ?? "active"]);
    const accountId = await f.account({ userId, postedBalanceToman: options.posted ?? 0, heldTotalToman: options.held ?? 0 });
    if (options.updatedAt) await fx.q("UPDATE wallet_accounts SET updated_at = $2 WHERE id = $1", [accountId, options.updatedAt]);
    return { userId, accountId };
  }

  afterEach(async () => {
    for (const table of ["payment_reconciliation_cases", "wallet_holds", "wallet_ledger_entries", "payment_attempts", "payment_intents", "wallet_accounts", "order_state_history", "order_items", "orders"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
  });

  it("lists wallet owners, admins and disabled accounts included, with the item shape", async () => {
    const f = factory();
    const a = await owner(f, { given: "Sara", family: "Rad", posted: 500_000, held: 200_000, updatedAt: day(1), status: "disabled" });
    const result = await list();
    const [phone] = await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [a.userId]);
    expect(result).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(result.items[0]).toEqual({
      userId: a.userId,
      givenName: "Sara",
      familyName: "Rad",
      phoneE164: phone!.phone_e164,
      disabled: true,
      postedBalanceToman: 500_000,
      heldToman: 200_000,
      availableToman: 300_000,
      pendingCount: 0,
      lastActivityAt: day(1).toISOString(),
    });
  });

  it("does not list a user who has no wallet row unless their exact phone is searched", async () => {
    const f = factory();
    await owner(f, { given: "Has", updatedAt: day(1) });
    await f.user();
    expect(await names()).toEqual(["Has"]);
    expect(await names({ q: "Has" })).toEqual(["Has"]);
    expect((await list()).total).toBe(1);
  });

  describe("order and paging", () => {
    it("newest wallet activity first, then wallet id descending", async () => {
      const f = factory();
      await owner(f, { given: "Old", updatedAt: day(1) });
      await owner(f, { given: "Fresh", updatedAt: day(9) });
      const tieA = await owner(f, { given: "TieA", updatedAt: day(5) });
      const tieB = await owner(f, { given: "TieB", updatedAt: day(5) });
      const tied = [tieA, tieB].sort((x, y) => (x.accountId < y.accountId ? 1 : -1)).map((t) => (t === tieA ? "TieA" : "TieB"));
      expect(await names()).toEqual(["Fresh", ...tied, "Old"]);
    });

    it("pages by 20 and answers an empty page past the end with the real total", async () => {
      const f = factory();
      for (let i = 0; i < 25; i += 1) await owner(f, { given: `U${i}`, updatedAt: day(1) });
      const first = await list({ page: 1 });
      const second = await list({ page: 2 });
      expect([first.items.length, second.items.length, first.total]).toEqual([20, 5, 25]);
      expect(new Set([...first.items, ...second.items].map((i) => i.userId)).size).toBe(25);
      expect(await list({ page: 9 })).toMatchObject({ items: [], total: 25, page: 9 });
    });
  });

  describe("search", () => {
    it("an Iranian mobile is an exact phone match, in any digit script and form", async () => {
      const f = factory();
      const a = await owner(f, { given: "Target" });
      await owner(f, { given: "Other" });
      const [{ phone_e164: phone }] = (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [a.userId])) as { phone_e164: string }[];
      const local = `0${phone.slice(3)}`;
      expect(await names({ q: phone })).toEqual(["Target"]);
      expect(await names({ q: local })).toEqual(["Target"]);
      expect(await names({ q: local.slice(1) })).toEqual(["Target"]); // without the leading zero
      expect(await names({ q: local.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d))) })).toEqual(["Target"]);
      expect(await names({ q: "09129999999" })).toEqual([]);
      expect(await names({ q: local.slice(0, 8) })).toEqual([]);
    });

    it("finds a user with no wallet row by phone, with zeros and no last activity, and a disabled one too", async () => {
      const f = factory();
      const bare = await f.user();
      await fx.q("UPDATE users SET status = 'disabled', given_name = 'Ghost' WHERE id = $1", [bare]);
      const [{ phone_e164: phone }] = (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [bare])) as { phone_e164: string }[];
      const result = await list({ q: phone });
      expect(result.total).toBe(1);
      expect(result.items[0]).toEqual({
        userId: bare, givenName: "Ghost", familyName: null, phoneE164: phone, disabled: true,
        postedBalanceToman: 0, heldToman: 0, availableToman: 0, pendingCount: 0, lastActivityAt: null,
      });
    });

    it("matches a name by contains, normalized, with Yeh and Kaf variants and Persian digits", async () => {
      const f = factory();
      await owner(f, { given: "علی", family: "رضایی" });
      await owner(f, { given: "کامران", family: "Smith 12" });
      await owner(f, { given: "Zed" });
      expect(await names({ q: "رضائي" })).toEqual(["علی"]); // Arabic Yeh and hamza-Yeh
      expect(await names({ q: "علی رضایی" })).toEqual(["علی"]); // given + family
      expect(await names({ q: "كامران" })).toEqual(["کامران"]); // Arabic Kaf
      expect(await names({ q: "smith ۱۲" })).toEqual(["کامران"]);
      expect(await names({ q: "SMITH" })).toEqual(["کامران"]);
      expect(await names({ q: "nobody" })).toEqual([]);
    });

    it("stores arabic Yeh and Kaf names and still matches a Persian query", async () => {
      const f = factory();
      await owner(f, { given: "كريم", family: "عليزاده" });
      expect(await names({ q: "کریم" })).toEqual(["كريم"]);
    });

    it("never name-matches a user without a wallet row, and treats % and _ literally", async () => {
      const f = factory();
      const bare = await f.user();
      await fx.q("UPDATE users SET given_name = 'Walletless' WHERE id = $1", [bare]);
      await owner(f, { given: "100% Real" });
      await owner(f, { given: "Plain" });
      expect(await names({ q: "Walletless" })).toEqual([]);
      expect(await names({ q: "%" })).toEqual(["100% Real"]);
      expect(await names({ q: "_" })).toEqual([]);
    });
  });

  describe("filters", () => {
    it("balance: posted above zero; held: hold above zero; each combined with search", async () => {
      const f = factory();
      await owner(f, { given: "Empty" });
      await owner(f, { given: "Funded", posted: 10_000 });
      await owner(f, { given: "Held", posted: 20_000, held: 5_000 });
      expect((await names({ filter: "balance" })).sort()).toEqual(["Funded", "Held"]);
      expect(await names({ filter: "held" })).toEqual(["Held"]);
      expect(await names({ filter: "balance", q: "fund" })).toEqual(["Funded"]);
      expect((await list({ filter: "held" })).total).toBe(1);
    });

    it("pending: an open top-up with a future deadline, or an open case; not an expired-deadline or settled intent", async () => {
      const f = factory();
      const waiting = await owner(f, { given: "Waiting" });
      const casey = await owner(f, { given: "Casey" });
      const late = await owner(f, { given: "Late" });
      const done = await owner(f, { given: "Done" });
      await owner(f, { given: "None" });
      await f.intent({ userId: waiting.userId, status: "open", deadlineAt: minutes(10) });
      const caseIntent = await f.intent({ userId: casey.userId, status: "expired", deadlineAt: minutes(-30) });
      await f.reconciliationCase({ intentId: caseIntent });
      await f.intent({ userId: late.userId, status: "open", deadlineAt: minutes(-1) }); // open but past its deadline
      const settled = await f.intent({ userId: done.userId, status: "settled", deadlineAt: minutes(10) });
      await fx.q("UPDATE payment_intents SET status = 'settled' WHERE id = $1", [settled]);
      expect((await names({ filter: "pending" })).sort()).toEqual(["Casey", "Waiting"]);
    });
  });

  describe("pendingCount", () => {
    it("adds open top-ups inside their deadline to open cases on any of the user's intents, order or top-up", async () => {
      const f = factory();
      const u = await owner(f, { given: "Busy" });
      await f.intent({ userId: u.userId, status: "open", deadlineAt: minutes(5) });
      await f.intent({ userId: u.userId, status: "open", deadlineAt: minutes(20) });
      await f.intent({ userId: u.userId, status: "open", deadlineAt: minutes(-5) }); // past its deadline: not counted
      await f.intent({ userId: u.userId, status: "cancelled", deadlineAt: minutes(20) }); // not open
      const topupCase = await f.intent({ userId: u.userId, status: "expired", deadlineAt: minutes(-60) });
      await f.reconciliationCase({ intentId: topupCase, reason: "no_callback" });
      const orderIntent = await f.intent({ userId: u.userId, kind: "order", status: "expired", deadlineAt: minutes(-60) });
      await f.reconciliationCase({ intentId: orderIntent, kind: "order", reason: "late_success" });
      const resolvedIntent = await f.intent({ userId: u.userId, status: "expired", deadlineAt: minutes(-60) });
      const resolved = await f.reconciliationCase({ intentId: resolvedIntent });
      await fx.q(
        `UPDATE payment_reconciliation_cases SET status = 'resolved', resolution = 'no_funds_received', resolved_by = $2, resolved_at = now(),
           evidence_reference = 'ref', resolution_reason = 'checked' WHERE id = $1`,
        [resolved, u.userId],
      );
      const [item] = (await list()).items;
      // 2 open top-ups + 2 open cases; the resolved case is not counted.
      expect(item!.pendingCount).toBe(4);
    });

    it("counts another user's pending items for that user only", async () => {
      const f = factory();
      const a = await owner(f, { given: "A", updatedAt: day(2) });
      await owner(f, { given: "B", updatedAt: day(1) });
      await f.intent({ userId: a.userId, status: "open", deadlineAt: minutes(5) });
      expect((await list()).items.map((i) => [i.givenName, i.pendingCount])).toEqual([["A", 1], ["B", 0]]);
    });

    it("shows a pending top-up on a user with no wallet row found by phone", async () => {
      const f = factory();
      const bare = await f.user();
      await f.intent({ userId: bare, status: "open", deadlineAt: minutes(5) });
      const [{ phone_e164: phone }] = (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [bare])) as { phone_e164: string }[];
      expect((await list({ q: phone, filter: "pending" })).items[0]).toMatchObject({ userId: bare, pendingCount: 1, lastActivityAt: null });
      expect((await list({ q: phone, filter: "balance" })).items).toEqual([]);
    });
  });

  describe("totals", () => {
    it("sum every wallet and ignore the search, the filter and the page", async () => {
      const f = factory();
      await owner(f, { given: "A", posted: 1_000_000, held: 100_000 });
      await owner(f, { given: "B", posted: 2_000_000_000, held: 0 });
      await owner(f, { given: "C", posted: 0, held: 0 });
      const all = (await list()).totals;
      expect(all).toEqual({ postedToman: 2_001_000_000, heldToman: 100_000 });
      expect((await list({ q: "A" })).totals).toEqual(all);
      expect((await list({ filter: "held" })).totals).toEqual(all);
      expect((await list({ page: 7 })).totals).toEqual(all);
    });

    it("are zero with no wallets", async () => {
      expect((await list()).totals).toEqual({ postedToman: 0, heldToman: 0 });
    });
  });

  it("is a pure read: creates no wallet row, expires no intent, changes no counter", async () => {
    const f = factory();
    const bare = await f.user();
    const u = await owner(f, { given: "Reader", posted: 10_000, updatedAt: day(1) });
    const stale = await f.intent({ userId: u.userId, status: "open", deadlineAt: minutes(-30) });
    const [{ phone_e164: phone }] = (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [bare])) as { phone_e164: string }[];
    const snapshot = async () => JSON.stringify([await fx.q("SELECT * FROM wallet_accounts ORDER BY id"), await fx.q("SELECT * FROM payment_intents ORDER BY id"), await fx.q("SELECT * FROM wallet_ledger_entries")]);
    const before = await snapshot();
    await list();
    await list({ q: phone });
    await list({ filter: "pending" });
    await list({ q: "Reader", filter: "balance" });
    expect(await snapshot()).toBe(before);
    expect(await count("SELECT count(*) FROM wallet_accounts")).toBe(1);
    expect((await fx.q("SELECT status FROM payment_intents WHERE id = $1", [stale]))[0]!.status).toBe("open");
  });
});
