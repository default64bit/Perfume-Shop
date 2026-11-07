import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import ReportsPage from "~/pages/admin/reports.vue";
import { ORDER_STATES } from "~~/shared/constants/database-enums";
import type { AnyReport, ReportChart } from "~~/shared/schemas/admin-analytics";
import { axeViolations } from "./support/axe";

// The seven reports besides Sales (admin-analytics spec "Report contents", "Reports permissions", "Reports page layout"), in
// Persian and English: the four headline figures in order, the "now" badges, a drill-down link, the fresh-shop state, the error
// state and axe.
type Key = "products" | "customers" | "orders" | "payments" | "cancellations" | "wallet" | "discounts";
let answers: Partial<Record<Key, unknown>> = {};
let permissions: string[] = [];

const c = (current: number | null, previous: number | null) => ({ current, previous });
const base = { range: "last-30-days", period: { from: "2026-10-04", to: "2026-11-02" }, previousPeriod: { from: "2026-09-04", to: "2026-10-03" }, includesToday: true, bucketSize: "day" as const };
const bucket = (day: number, partial = false) => ({ from: `2026-10-0${day}`, to: `2026-10-0${day}`, partial });
const chart = (key: string, kind: "bar" | "line", format: "money" | "count" | "percent", values: (number | null)[], previous: (number | null)[] | null = values.map(() => 0)): ReportChart => ({
  buckets: values.map((_, i) => bucket(i + 1, i === values.length - 1)),
  series: [{ key, kind, format, values, previous }],
});
const ISO_3_DAYS = () => new Date(Date.now() - 3 * 86_400_000).toISOString();
const statuses = (counts: Record<string, number>) => ORDER_STATES.map((state) => ({ state, count: counts[state] ?? 0 }));

interface Case {
  key: Key;
  labels: string[];
  badges: number;
  full: () => AnyReport;
  empty: () => AnyReport;
  link: { selector: string; contains: string };
  nothing: string;
}

const CASES: Case[] = [
  {
    key: "products",
    labels: ["products.bottlesSold", "products.perfumesSold", "products.published", "products.noSales"],
    badges: 2,
    full: () => ({
      report: "products", ...base, figures: { bottlesSold: c(12, 8), perfumesSold: c(5, 4) }, chart: chart("bottles", "bar", "count", [3, 9]),
      topPerfumes: [{ perfumeId: "p1", nameFa: "عطر یک", nameEn: "Perfume One", archived: false, bottles: 7, netSalesToman: 700_000 }, { perfumeId: "p2", nameFa: null, nameEn: "Perfume Two", archived: true, bottles: 5, netSalesToman: 500_000 }],
      mostFavorited: [{ perfumeId: "p1", nameFa: "عطر یک", nameEn: "Perfume One", archived: false, favorites: 3 }],
      now: { counts: { published: 9, draft: 2, archived: 1, unavailable: 1 }, noSales: { total: 30, perfumes: [{ perfumeId: "p3", nameFa: null, nameEn: "Old one", unavailable: true }] } },
    }),
    empty: () => ({
      report: "products", ...base, figures: { bottlesSold: c(0, 0), perfumesSold: c(0, 0) }, chart: chart("bottles", "bar", "count", [0, 0]), topPerfumes: [], mostFavorited: [],
      now: { counts: { published: 0, draft: 0, archived: 0, unavailable: 0 }, noSales: { total: 0, perfumes: [] } },
    }),
    link: { selector: '[data-slot="products-report-top"] [data-slot="report-row-link"]', contains: "/admin/products/p1" },
    nothing: "products-report-top",
  },
  {
    key: "customers",
    labels: ["customers.newAccounts", "customers.newCustomers", "customers.returningRate", "customers.allAccounts"],
    badges: 1,
    full: () => ({
      report: "customers", ...base, figures: { newAccounts: c(10, 5), newCustomers: c(3, 2), returningRate: c(40, 50) }, chart: chart("newAccounts", "bar", "count", [4, 6]),
      newCustomersChart: chart("newCustomers", "bar", "count", [1, 2]), now: { accounts: { all: 100, disabled: 4, admins: 3 } },
    }),
    empty: () => ({
      report: "customers", ...base, figures: { newAccounts: c(0, 0), newCustomers: c(0, 0), returningRate: c(null, null) }, chart: chart("newAccounts", "bar", "count", [0, 0]),
      newCustomersChart: chart("newCustomers", "bar", "count", [0, 0]), now: { accounts: { all: 0, disabled: 0, admins: 0 } },
    }),
    link: { selector: '[data-slot="customers-report-accounts"] [data-slot="report-row-link"]', contains: "/admin/users" },
    nothing: "customers-report-chart",
  },
  {
    key: "orders",
    labels: ["orders.completionRate", "orders.medianShip", "orders.p90Ship", "orders.oldest"],
    badges: 1,
    full: () => ({
      report: "orders", ...base, figures: { completionRate: c(80, 70), medianHoursToShip: c(18.5, 30), p90HoursToShip: c(40, 60) }, chart: chart("paidOrders", "bar", "count", [2, 5]),
      completionChart: chart("completionRate", "line", "percent", [80, null]), now: { statuses: statuses({ paid: 3, shipped: 4 }), oldestPaidAt: ISO_3_DAYS() },
    }),
    empty: () => ({
      report: "orders", ...base, figures: { completionRate: c(null, null), medianHoursToShip: c(null, null), p90HoursToShip: c(null, null) }, chart: chart("paidOrders", "bar", "count", [0, 0]),
      completionChart: chart("completionRate", "line", "percent", [null, null]), now: { statuses: statuses({}), oldestPaidAt: null },
    }),
    link: { selector: '[data-slot="orders-report-statuses"] [data-slot="report-row-link"]', contains: "state=paid" },
    nothing: "orders-report-chart",
  },
  {
    key: "payments",
    labels: ["payments.gatewayOrders", "payments.gatewayTopups", "payments.needsReview", "payments.manualReturns"],
    badges: 1,
    full: () => ({
      report: "payments", ...base, figures: { gatewayOrders: c(90, 80), gatewayTopups: c(50, null), manualReturns: { count: c(2, 1), toman: c(500_000, 100_000) } }, chart: chart("gatewaySuccess", "line", "percent", [90, null, 50]),
      split: { orders: { succeeded: 9, finished: 10 }, topups: { succeeded: 1, finished: 2 } }, failureCodes: [{ code: "-51", count: 3 }, { code: null, count: 1 }],
      now: { needsReview: { count: 2, oldestAt: ISO_3_DAYS() } },
    }),
    empty: () => ({
      report: "payments", ...base, figures: { gatewayOrders: c(null, null), gatewayTopups: c(null, null), manualReturns: { count: c(0, 0), toman: c(0, 0) } }, chart: chart("gatewaySuccess", "line", "percent", [null, null]),
      split: { orders: { succeeded: 0, finished: 0 }, topups: { succeeded: 0, finished: 0 } }, failureCodes: [], now: { needsReview: { count: 0, oldestAt: null } },
    }),
    link: { selector: '[data-figure="needs-review"] [data-slot="report-figure-link"]', contains: "/admin/payment-reconciliation" },
    nothing: "payments-report-failures",
  },
  {
    key: "cancellations",
    labels: ["cancellations.requests", "cancellations.afterPaymentRate", "cancellations.refundsPending", "cancellations.refundsCompleted"],
    badges: 1,
    full: () => ({
      report: "cancellations", ...base, figures: { requests: c(4, 2), cancelledAfterPaymentRate: c(5.5, 3), refundsCompleted: { count: c(2, 1), toman: c(600_000, 300_000) } }, chart: chart("requests", "bar", "count", [1, 3]),
      byReason: [{ reason: "changed_mind", count: 3 }, { reason: "other", count: 1 }],
      completedByMethod: [{ method: "wallet", count: 1, toman: 200_000 }, { method: "bank_transfer", count: 1, toman: 400_000 }],
      now: { refundsPending: { count: 2, toman: 900_000, waitingForBankDetails: 1 } },
    }),
    empty: () => ({
      report: "cancellations", ...base, figures: { requests: c(0, 0), cancelledAfterPaymentRate: c(null, null), refundsCompleted: { count: c(0, 0), toman: c(0, 0) } }, chart: chart("requests", "bar", "count", [0, 0]),
      byReason: [], completedByMethod: [], now: { refundsPending: { count: 0, toman: 0, waitingForBankDetails: 0 } },
    }),
    link: { selector: '[data-figure="refunds-pending"] [data-slot="report-figure-link"]', contains: "flag=refund-pending" },
    nothing: "cancellations-report-reasons",
  },
  {
    key: "wallet",
    labels: ["wallet.owed", "wallet.held", "wallet.topUps", "wallet.spent"],
    badges: 2,
    full: () => ({
      report: "wallet", ...base, figures: { topUps: c(5_000_000, 4_000_000), spent: c(2_000_000, 3_000_000) },
      flows: { topUps: c(5_000_000, 4_000_000), spent: c(2_000_000, 3_000_000), refundsToWallet: c(700_000, 0), adminCredits: c(300_000, 0), adminDebits: c(200_000, 100_000) },
      chart: { buckets: [bucket(1), bucket(2, true)], series: [{ key: "topUps", kind: "bar", format: "money", values: [1, 2], previous: null }, { key: "spent", kind: "bar", format: "money", values: [3, 4], previous: null }] },
      now: { owedToman: 9_000_000, heldToman: 1_000_000 },
    }),
    empty: () => ({
      report: "wallet", ...base, figures: { topUps: c(0, 0), spent: c(0, 0) },
      flows: { topUps: c(0, 0), spent: c(0, 0), refundsToWallet: c(0, 0), adminCredits: c(0, 0), adminDebits: c(0, 0) },
      chart: { buckets: [bucket(1), bucket(2, true)], series: [{ key: "topUps", kind: "bar", format: "money", values: [0, 0], previous: null }, { key: "spent", kind: "bar", format: "money", values: [0, 0], previous: null }] },
      now: { owedToman: 0, heldToman: 0 },
    }),
    link: { selector: '[data-figure="owed"] [data-slot="report-figure-link"]', contains: "/admin/wallets" },
    nothing: "wallet-report-chart",
  },
  {
    key: "discounts",
    labels: ["discounts.given", "discounts.costShare", "discounts.withCode", "discounts.promotionSavings"],
    badges: 0,
    full: () => ({
      report: "discounts", ...base, figures: { discountGiven: c(300_000, 200_000), costShare: c(10, 8), ordersWithCode: c(50, 40), promotionSavings: c(100_000, 0) }, chart: chart("discountGiven", "bar", "money", [100_000, 200_000]),
      codes: [{ code: "SAVE10", redemptions: 3, salesToman: 2_700_000, discountToman: 300_000 }],
      promotions: [{ promotionId: "pr1", titleFa: "پاییزه", titleEn: "Autumn", bottles: 4, revenueToman: 900_000, savingsToman: 100_000 }],
    }),
    empty: () => ({
      report: "discounts", ...base, figures: { discountGiven: c(0, 0), costShare: c(null, null), ordersWithCode: c(null, null), promotionSavings: c(0, 0) }, chart: chart("discountGiven", "bar", "money", [0, 0]), codes: [], promotions: [],
    }),
    link: { selector: '[data-slot="discounts-report-codes"] [data-slot="report-row-link"]', contains: "q=SAVE10" },
    nothing: "discounts-report-codes",
  },
];

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => ({ modules: [], isDefault: true, ranges: {}, chartStyle: "soft", arrangementUpdatedAt: null, pickerModules: [] }));
for (const { key } of CASES) {
  registerEndpoint(`/api/v1/admin/analytics/reports/${key}`, () => {
    const answer = answers[key];
    if (answer === "fail") throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
    return answer;
  });
}

const ALL = ["view-analytics", "view-orders", "view-users", "view-products", "view-payment-reconciliation", "view-wallets", "view-wallet-transactions", "review-cancellation-requests", "manage-discounts"];
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 80));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function open(key: Key, locale: "fa" | "en") {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(ReportsPage, { attachTo: document.body, route: `${locale === "en" ? "/en" : ""}/admin/reports?report=${key}` });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const i18n = () => useNuxtApp().$i18n;
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  answers = {};
  permissions = ALL;
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Reports · the other seven (%s)", (locale) => {
  describe.each(CASES)("$key", (scenario) => {
    it("lists every report the admin may open and shows this one's title and four figures in order", async () => {
      answers[scenario.key] = scenario.full();
      await open(scenario.key, locale);
      expect(document.querySelectorAll('[data-slot="reports-side-list"] a')).toHaveLength(8);
      expect($('[data-slot="reports-title"]')!.textContent).toBe(i18n().t(`admin.reports.names.${scenario.key}`));
      const labels = [...document.querySelectorAll('[data-slot="report-figures"] [data-slot="report-figure"] dt')].map((el) => el.textContent);
      expect(labels).toEqual(scenario.labels.map((label) => i18n().t(`admin.reports.${label}`)));
    });

    it("marks a now figure with the badge and gives it no change", async () => {
      answers[scenario.key] = scenario.full();
      await open(scenario.key, locale);
      expect(document.querySelectorAll('[data-slot="report-now-badge"]')).toHaveLength(scenario.badges);
      for (const figure of document.querySelectorAll('[data-slot="report-now-figure"]')) expect(figure.querySelector('[data-slot="sales-summary-change"], [data-slot="payment-rate-change"]')).toBeNull();
    });

    it("links to the admin list it matches when the admin may open it, and shows plain text when not", async () => {
      answers[scenario.key] = scenario.full();
      await open(scenario.key, locale);
      const hrefs = [...document.querySelectorAll<HTMLAnchorElement>(scenario.link.selector)].map((link) => decodeURIComponent(link.getAttribute("href")!));
      expect(hrefs.some((href) => href.includes(scenario.link.contains))).toBe(true);
      if (locale === "en") expect(hrefs.every((href) => href.startsWith("/en/admin"))).toBe(true);
    });

    it("shows 0, —, 'Nothing in this range yet' and a flat chart for a fresh shop", async () => {
      answers[scenario.key] = scenario.empty();
      await open(scenario.key, locale);
      expect($('[data-slot="report-chart-empty"]')!.textContent).toBe(i18n().t("admin.reports.sales.noData"));
      const card = $(`[data-slot="${scenario.nothing}"]`);
      expect(card).not.toBeNull();
      if (!scenario.nothing.endsWith("-chart")) expect(card!.querySelector('[data-slot="report-nothing"]')!.textContent).toBe(i18n().t("admin.reports.nothing"));
      expect(document.querySelector('[data-slot="reports-error"]')).toBeNull();
    });

    it("shows Couldn't load this report with Retry, which loads it again", async () => {
      answers[scenario.key] = "fail";
      await open(scenario.key, locale);
      expect($('[data-slot="reports-error"]')!.textContent).toContain(i18n().t("admin.reports.states.error"));
      answers[scenario.key] = scenario.full();
      $<HTMLButtonElement>('[data-slot="reports-retry"]')!.click();
      await settle();
      expect(document.querySelectorAll('[data-slot="report-figure"]').length).toBe(4);
    });

    it("has no axe violations", async () => {
      answers[scenario.key] = scenario.full();
      await open(scenario.key, locale);
      expect(await axeViolations(document.body)).toEqual([]);
    });
  });
});

describe("Reports · permissions in the list", () => {
  it("lists only the reports the admin's keys open, and falls back to the first one for a forbidden ?report=", async () => {
    permissions = ["view-analytics", "view-orders", "view-products"];
    answers.products = CASES.find((scenario) => scenario.key === "products")!.full();
    await open("wallet", "en");
    const names = [...document.querySelectorAll('[data-slot="reports-side-list"] a')].map((link) => link.getAttribute("data-report"));
    expect(names).toEqual(["sales", "products", "orders", "payments"]);
    expect($('[data-slot="reports-title"]')!.textContent).toBe(i18n().t("admin.reports.names.sales"));
  });

  it("shows a perfume row as plain text without view-products", async () => {
    permissions = ["view-analytics", "view-orders"];
    answers.products = CASES.find((scenario) => scenario.key === "products")!.full();
    await open("products", "en");
    expect(document.querySelector('[data-slot="products-report-top"] [data-slot="report-row-link"]')).toBeNull();
    expect(document.querySelector('[data-slot="products-report-top"]')!.textContent).toContain("Perfume One");
  });
});
