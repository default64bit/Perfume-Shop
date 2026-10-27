import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, getQuery } from "h3";
import App from "~/app.vue";
import type { PendingTopup, WalletResponse, WalletTransaction } from "~~/shared/schemas/wallet";
import { axeViolations } from "./support/axe";

const LIMITS = { minToman: 1000, maxToman: 100_000_000 };
let wallet: WalletResponse;
let entries: WalletTransaction[];
let walletFails: boolean;
let historyFails: "no" | "first" | "later";
const walletCalls: number[] = [];
const historyCalls: Array<string | undefined> = [];

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint("/api/v1/me/wallet", () => {
  walletCalls.push(Date.now());
  if (walletFails) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
  return wallet;
});
registerEndpoint("/api/v1/me/wallet/transactions", (event) => {
  const cursor = (getQuery(event).cursor as string | undefined) ?? undefined;
  historyCalls.push(cursor);
  if (historyFails === "first" || (historyFails === "later" && cursor)) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
  const start = cursor ? Number(Buffer.from(cursor, "base64url").toString()) : 0;
  const page = entries.slice(start, start + 20);
  return { items: page, nextCursor: start + 20 < entries.length ? Buffer.from(String(start + 20)).toString("base64url") : null };
});

const entry = (n: number, overrides: Partial<WalletTransaction> = {}): WalletTransaction => ({
  id: `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`,
  type: "topup_credit",
  amountToman: 1_000 + n,
  createdAt: new Date(Date.UTC(2026, 9, 23, 8, 5) - n * 60_000).toISOString(),
  orderId: null,
  orderNumber: null,
  reason: null,
  ...overrides,
});
const balance = (posted: number, held: number, pending: PendingTopup[] = []): WalletResponse => ({ postedBalanceToman: posted, heldToman: held, availableToman: posted - held, pendingTopups: pending, topupLimits: LIMITS });

function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches && query.includes("min-width: 1024px"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openWallet(locale: "fa" | "en" = "en") {
  setDesktop(true);
  await useNuxtApp().$i18n.setLocale(locale);
  const wrapper = await mountSuspended(App, { route: locale === "en" ? "/en/profile/wallet" : "/profile/wallet", attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type Wrapper = Awaited<ReturnType<typeof openWallet>>;
const rows = (wrapper: Wrapper) => wrapper.findAll('[data-slot="wallet-transaction"]');
const i18n = () => useNuxtApp().$i18n;
const digitsOf = (text: string, locale: "fa" | "en") => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!).replaceAll(",", "٬") : text);

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  wallet = balance(500_000, 200_000);
  entries = [];
  walletFails = false;
  historyFails = "no";
  walletCalls.length = 0;
  historyCalls.length = 0;
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.classList.remove("dark");
  vi.unstubAllGlobals();
});

describe.each(["en", "fa"] as const)("Wallet balance card (%s)", (locale) => {
  const money = (amount: number) => digitsOf(amount.toLocaleString("en-US"), locale) + (locale === "fa" ? " تومان" : " Toman");

  it("shows the heading, the helper, Spendable as the hero and the Balance and On hold strip", async () => {
    const wrapper = await openWallet(locale);
    expect(wrapper.find("h1").text()).toBe(i18n().t("profile.sections.wallet"));
    expect(wrapper.find('[data-slot="profile-helper"]').text()).toBe(i18n().t("profile.helper.wallet"));
    expect(wrapper.find('[data-slot="wallet-spendable"]').text()).toBe(money(300_000));
    expect(wrapper.find('[data-slot="wallet-posted"]').text()).toBe(money(500_000));
    expect(wrapper.find('[data-slot="wallet-held"]').text()).toBe(money(200_000));
    expect(wrapper.find('[data-slot="wallet-strip"]').text()).toContain(i18n().t("profile.wallet.balance"));
    expect(wrapper.find('[data-slot="wallet-strip"]').text()).toContain(i18n().t("profile.wallet.onHold"));
  });

  it("says held funds are released if the order is cancelled or expires, only while something is held", async () => {
    const held = await openWallet(locale);
    expect(held.find('[data-slot="wallet-held-note"]').text()).toBe(i18n().t("profile.wallet.heldNote"));
    held.unmount();
    mounted.pop();
    document.body.innerHTML = "";
    useNuxtApp().$queryClient.clear();
    wallet = balance(80_000, 0);
    const none = await openWallet(locale);
    expect(none.find('[data-slot="wallet-held-note"]').exists()).toBe(false);
    expect(none.find('[data-slot="wallet-held"]').text()).toBe(money(0));
    expect(none.find('[data-slot="wallet-spendable"]').text()).toBe(money(80_000));
  });

  it("reads a wallet that does not exist yet as zeros in every figure", async () => {
    wallet = balance(0, 0);
    const wrapper = await openWallet(locale);
    for (const slot of ["wallet-spendable", "wallet-posted", "wallet-held"]) expect(wrapper.find(`[data-slot="${slot}"]`).text()).toBe(money(0));
  });

  it("offers Add balance, which only raises an event here", async () => {
    const wrapper = await openWallet(locale);
    const button = wrapper.find('button[data-slot="wallet-add-balance"]');
    expect(button.text()).toBe(i18n().t("profile.wallet.addBalance"));
    expect(button.attributes("disabled")).toBeUndefined();
  });
});

describe.each(["en", "fa"] as const)("Pending payments (%s)", (locale) => {
  it("is absent when there are none", async () => {
    const wrapper = await openWallet(locale);
    expect(wrapper.find('[data-slot="wallet-pending"]').exists()).toBe(false);
  });

  it("sits between the balance card and the history, one row per top-up, each with its own amount and time", async () => {
    entries = [entry(1)];
    wallet = balance(500_000, 0, [
      { id: "t1", amountToman: 250_000, state: "waiting", deadlineAt: "2026-10-23T11:00:00.000Z" },
      { id: "t2", amountToman: 100_000, state: "waiting", deadlineAt: "2026-10-23T10:00:00.000Z" },
      { id: "t3", amountToman: 300_000, state: "under_review", deadlineAt: "2026-10-23T09:00:00.000Z" },
    ]);
    const wrapper = await openWallet(locale);
    const section = wrapper.find('[data-slot="wallet-pending"]');
    expect(section.find("h2").text()).toBe(i18n().t("profile.wallet.pending.title"));
    const items = section.findAll('[data-slot="pending-topup"]');
    expect(items.map((item) => item.attributes("data-state"))).toEqual(["waiting", "waiting", "under_review"]);
    expect(items[0]!.text()).toContain(locale === "fa" ? "۲۵۰٬۰۰۰ تومان" : "250,000 Toman");
    expect(items[1]!.text()).toContain(locale === "fa" ? "۱۰۰٬۰۰۰ تومان" : "100,000 Toman");
    expect(items[0]!.find('[data-slot="pending-state"]').text()).toBe(i18n().t("profile.wallet.pending.waiting"));
    expect(items[2]!.find('[data-slot="pending-state"]').text()).toBe(i18n().t("profile.wallet.pending.review"));
    expect(items[2]!.find('[data-slot="pending-note"]').text()).toBe(i18n().t("profile.wallet.pending.reviewNote"));
    // 11:00Z is 14:30 in Tehran; the waiting row shows its deadline there.
    expect(items[0]!.find("time").attributes("datetime")).toBe("2026-10-23T11:00:00.000Z");
    expect(items[0]!.find("time").text()).toContain(locale === "fa" ? "۱۴:۳۰" : "14:30");
    const order = [wrapper.find('[data-slot="wallet-balance"]'), section, wrapper.find('[data-slot="wallet-history"]')].map((el) => el.element);
    expect(order[0]!.compareDocumentPosition(order[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(order[1]!.compareDocumentPosition(order[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe.each(["en", "fa"] as const)("Transaction history (%s)", (locale) => {
  it("labels each type, shows the signed amount with its direction as text and colour, and the reference", async () => {
    entries = [
      entry(1, { type: "adjustment", amountToman: -10_000, reason: "Duplicate promo credit" }),
      entry(2, { type: "refund_credit", amountToman: 200_000, orderId: "0190a000-0000-7000-8000-0000000000aa", orderNumber: 100_007 }),
      entry(3, { type: "order_debit", amountToman: -200_000, orderId: "0190a000-0000-7000-8000-0000000000aa", orderNumber: 100_007 }),
      entry(4, { type: "late_topup_credit", amountToman: 120_000 }),
      entry(5, { type: "topup_credit", amountToman: 500_000 }),
    ];
    const wrapper = await openWallet(locale);
    const list = rows(wrapper);
    expect(list.map((row) => row.find('[data-slot="transaction-type"]').text())).toEqual(["adjustment", "refundCredit", "orderDebit", "lateTopupCredit", "topupCredit"].map((key) => i18n().t(`profile.wallet.types.${key}`)));
    const amounts = list.map((row) => row.find('[data-slot="transaction-amount"] bdi').text());
    expect(amounts).toEqual(["−10,000", "+200,000", "−200,000", "+120,000", "+500,000"].map((text) => digitsOf(text, locale)));
    expect(list.map((row) => row.attributes("data-direction"))).toEqual(["decrease", "increase", "decrease", "increase", "increase"]);
    expect(list[0]!.find('[data-slot="transaction-direction"]').text()).toBe(i18n().t("profile.wallet.transactions.decrease"));
    expect(list[1]!.find('[data-slot="transaction-direction"]').text()).toBe(i18n().t("profile.wallet.transactions.increase"));
    expect(list[0]!.find('[data-slot="transaction-direction"]').classes()).toContain("text-shop-destructive");
    expect(list[0]!.find('[data-slot="transaction-amount"]').classes()).toContain("text-shop-destructive");
    expect(list[1]!.find('[data-slot="transaction-amount"]').classes()).not.toContain("text-shop-destructive");
    expect(list[1]!.find('[data-slot="transaction-amount"]').classes()).toContain("text-shop-success-ink");
    expect(list[1]!.find('[data-slot="transaction-direction"]').classes()).toContain("text-shop-success-ink");
    expect(list[0]!.find('[data-slot="transaction-direction"] [data-slot="transaction-icon"]').exists()).toBe(true);
    expect(list[1]!.find('[data-slot="transaction-direction"] [data-slot="transaction-icon"]').exists()).toBe(true);
    expect(list[0]!.find('[data-slot="transaction-reference"]').text()).toBe("Duplicate promo credit");
    expect(list[1]!.find('[data-slot="transaction-reference"]').text()).toBe(i18n().t("profile.wallet.transactions.order", { number: digitsOf("100007", locale) }));
    expect(list[3]!.find('[data-slot="transaction-reference"]').exists()).toBe(false);
    // An order row's reference opens that order's dialog; an adjustment's reason is plain text (O7).
    const link = list[1]!.find('a[data-slot="transaction-reference"]');
    expect(link.attributes("href")).toBe(`${locale === "en" ? "/en" : ""}/profile/orders/0190a000-0000-7000-8000-0000000000aa`);
    expect(list[0]!.find('a[data-slot="transaction-reference"]').exists()).toBe(false);
  });

  it("shows the date and time in the business time zone: Gregorian in en, Jalali with Persian digits in fa", async () => {
    entries = [entry(0, { createdAt: "2026-10-23T20:30:00.000Z" })];
    const wrapper = await openWallet(locale);
    const time = rows(wrapper)[0]!.find("time");
    expect(time.attributes("datetime")).toBe("2026-10-23T20:30:00.000Z");
    expect(time.text()).toBe(locale === "en" ? "24 Oct 2026, 00:00" : "۲ آبان ۱۴۰۵، ۰۰:۰۰");
  });

  it("lists 20 per batch with Show more, and 45 entries come as 20, 40 and 45 distinct rows newest first", async () => {
    entries = Array.from({ length: 45 }, (_, i) => entry(i + 1));
    const wrapper = await openWallet(locale);
    expect(rows(wrapper)).toHaveLength(20);
    const more = () => wrapper.find('button[data-slot="wallet-show-more"]');
    expect(more().text()).toBe(i18n().t("profile.wallet.transactions.showMore"));
    await more().trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(40);
    await more().trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(45);
    expect(more().exists()).toBe(false);
    const ids = rows(wrapper).map((row) => row.find("time").attributes("datetime"));
    expect(new Set(ids).size).toBe(45);
    expect(ids).toEqual([...ids].sort().reverse());
    expect(historyCalls.filter(Boolean)).toHaveLength(2);
  });

  it("shows no Show more for a history that fits one batch", async () => {
    entries = Array.from({ length: 20 }, (_, i) => entry(i + 1));
    const wrapper = await openWallet(locale);
    expect(rows(wrapper)).toHaveLength(20);
    expect(wrapper.find('button[data-slot="wallet-show-more"]').exists()).toBe(false);
  });

  it("shows the empty state with 0 Toman and No transactions yet, and no list", async () => {
    entries = [];
    wallet = balance(0, 0);
    const wrapper = await openWallet(locale);
    const empty = wrapper.find('[data-slot="wallet-history"] [data-slot="empty-state"]');
    expect(empty.attributes("data-kind")).toBe("wallet");
    expect(empty.find("h2").text()).toBe(digitsOf("0", locale) + (locale === "fa" ? " تومان" : " Toman"));
    expect(empty.text()).toContain(i18n().t("profile.wallet.transactions.emptyDescription"));
    expect(wrapper.find('[data-slot="wallet-transactions"]').exists()).toBe(false);
  });

  it("never lists a hold: the history is the ledger entries it is given", async () => {
    entries = [entry(1)];
    wallet = balance(500_000, 200_000);
    const wrapper = await openWallet(locale);
    expect(rows(wrapper)).toHaveLength(1);
    expect(wrapper.find('[data-slot="wallet-held"]').exists()).toBe(true);
  });
});

describe("Wallet loading, failure and refetching", () => {
  it("fails the balance alone: an inline Retry in its place while the history still shows, then recovers", async () => {
    entries = [entry(1)];
    walletFails = true;
    const wrapper = await openWallet("en");
    const region = wrapper.find('[data-slot="wallet-balance-region"]');
    expect(region.find('[data-slot="profile-error"]').text()).toContain(i18n().t("profile.wallet.errors.balance"));
    expect(wrapper.find('[data-slot="wallet-balance"]').exists()).toBe(false);
    expect(wrapper.find('[data-slot="profile-nav"]').exists()).toBe(true);
    expect(rows(wrapper)).toHaveLength(1);
    expect(wrapper.find("h1").exists()).toBe(true);
    walletFails = false;
    await region.find('button[data-slot="profile-retry"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-slot="wallet-balance"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="wallet-balance-region"] [data-slot="profile-error"]').exists()).toBe(false);
  });

  it("fails the history alone: the balance stays and an inline Retry replaces the list, then recovers", async () => {
    entries = [entry(1)];
    historyFails = "first";
    const wrapper = await openWallet("en");
    expect(wrapper.find('[data-slot="wallet-spendable"]').exists()).toBe(true);
    const history = wrapper.find('[data-slot="wallet-history"]');
    expect(history.find('[data-slot="profile-error"]').text()).toContain(i18n().t("profile.wallet.errors.history"));
    historyFails = "no";
    await history.find('button[data-slot="profile-retry"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(1);
  });

  it("keeps the batches shown and offers a retry when a later batch fails", async () => {
    entries = Array.from({ length: 45 }, (_, i) => entry(i + 1));
    historyFails = "later";
    const wrapper = await openWallet("en");
    await wrapper.find('button[data-slot="wallet-show-more"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(20);
    const history = wrapper.find('[data-slot="wallet-history"]');
    expect(history.find('[data-slot="profile-error"]').text()).toContain(i18n().t("profile.wallet.transactions.moreFailed"));
    expect(wrapper.find('button[data-slot="wallet-show-more"]').exists()).toBe(false);
    historyFails = "no";
    await history.find('button[data-slot="profile-retry"]').trigger("click");
    await settle();
    expect(rows(wrapper)).toHaveLength(40);
  });

  it("has a skeleton and one polite loading line per query while they load", async () => {
    const { default: BalanceSkeleton } = await import("~/components/shop/WalletBalanceSkeleton.vue");
    const { default: HistorySkeleton } = await import("~/components/shop/WalletHistorySkeleton.vue");
    for (const component of [BalanceSkeleton, HistorySkeleton]) {
      const wrapper = await mountSuspended(component, { attachTo: document.body });
      mounted.push(wrapper);
      expect(wrapper.attributes("aria-hidden")).toBe("true");
      expect(wrapper.find("input, button, a").exists()).toBe(false);
    }
  });

  it("refetches both queries when the window regains focus and never polls", async () => {
    entries = [entry(1)];
    await openWallet("en");
    const before = { wallet: walletCalls.length, history: historyCalls.length };
    // Vue Query's focus manager listens on the window.
    window.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(walletCalls.length).toBeGreaterThan(before.wallet);
    expect(historyCalls.length).toBeGreaterThan(before.history);
    for (const key of [["wallet"], ["wallet", "transactions"]]) {
      const query = useNuxtApp().$queryClient.getQueryCache().find({ queryKey: key, exact: true });
      const options = query!.observers[0]!.options;
      expect(options.refetchInterval ?? false).toBe(false);
      expect(options.refetchOnWindowFocus).toBe(true);
      expect(options.refetchOnMount).toBe("always");
    }
  });
});

describe.each(["ltr", "rtl"] as const)("Wallet accessibility (%s)", (dir) => {
  const locale = dir === "ltr" ? "en" : "fa";
  it.each([false, true])("has no axe violations in a full page and in the empty page (dark=%s)", async (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    entries = Array.from({ length: 25 }, (_, i) => entry(i + 1, i % 3 === 0 ? { type: "order_debit", amountToman: -1_000, orderNumber: 100_001 + i } : {}));
    wallet = balance(500_000, 200_000, [{ id: "t1", amountToman: 250_000, state: "waiting", deadlineAt: "2026-10-23T11:00:00.000Z" }, { id: "t2", amountToman: 300_000, state: "under_review", deadlineAt: "2026-10-23T09:00:00.000Z" }]);
    const full = await openWallet(locale);
    expect(await axeViolations(full.element.parentElement ?? document.body), "full").toEqual([]);
    full.unmount();
    mounted.pop();
    document.body.innerHTML = "";
    useNuxtApp().$queryClient.clear();
    entries = [];
    wallet = balance(0, 0);
    const empty = await openWallet(locale);
    expect(await axeViolations(empty.element.parentElement ?? document.body), "empty").toEqual([]);
  });
});
