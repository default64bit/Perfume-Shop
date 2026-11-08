import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createError, getQuery } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import ReportsPage from "~/pages/admin/reports.vue";
import type { SalesReport } from "~~/shared/schemas/admin-analytics";
import { axeViolations } from "./support/axe";

// The Reports page and the Sales report (admin-analytics spec "Reports page layout", "Report contents", "Reports
// permissions"), in Persian and English.
let report: SalesReport | "fail";
let permissions: string[];
let lastQuery: Record<string, unknown> = {};

const compared = (current: number, previous: number) => ({ current, previous });
const bucket = (day: number, netSales: number, paidOrders: number, partial = false) => ({ from: `2026-10-${String(day).padStart(2, "0")}`, to: `2026-10-${String(day).padStart(2, "0")}`, partial, netSales, paidOrders });
const SPLIT = { merchandise: 0, delivery: 0, giftWrap: 0, total: 0 };
const EMPTY: SalesReport = {
  report: "sales",
  range: "last-30-days",
  period: { from: "2026-10-04", to: "2026-11-02" },
  previousPeriod: { from: "2026-09-04", to: "2026-10-03" },
  includesToday: true,
  bucketSize: "day",
  figures: { netSales: compared(0, 0), paidOrders: compared(0, 0), averageOrderValue: { current: null, previous: null }, reversedOrders: compared(0, 0) },
  buckets: [bucket(1, 0, 0), bucket(2, 0, 0, true)],
  previousBuckets: [bucket(1, 0, 0), bucket(2, 0, 0)],
  split: { paid: SPLIT, reversals: SPLIT, net: SPLIT },
  sizes: [],
  brands: [],
  provinces: { sold: [], noSales: ["alborz", "ilam"] },
};
const FULL: SalesReport = {
  ...EMPTY,
  figures: { netSales: compared(1_250_000, 1_000_000), paidOrders: compared(5, 4), averageOrderValue: { current: 300_000, previous: 250_000 }, reversedOrders: compared(1, 0) },
  buckets: [bucket(1, 800_000, 3), bucket(2, 450_000, 2, true)],
  previousBuckets: [bucket(1, 500_000, 2), bucket(2, 500_000, 2)],
  split: {
    paid: { merchandise: 1_400_000, delivery: 100_000, giftWrap: 50_000, total: 1_550_000 },
    reversals: { merchandise: 250_000, delivery: 50_000, giftWrap: 0, total: 300_000 },
    net: { merchandise: 1_150_000, delivery: 50_000, giftWrap: 50_000, total: 1_250_000 },
  },
  sizes: [{ sizeMl: 50, netSales: 900_000, bottles: 4 }, { sizeMl: 100, netSales: 350_000, bottles: 1 }],
  brands: [{ brandId: "b1", nameEn: "Maison", nameFa: "میزون", netSales: 1_250_000, bottles: 5 }],
  provinces: { sold: [{ key: "tehran", netSales: 1_250_000, paidOrders: 5 }], noSales: ["alborz", "ilam"] },
};

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => ({ modules: [], isDefault: true, ranges: {}, chartStyle: "soft", arrangementUpdatedAt: null, pickerModules: [] }));
registerEndpoint("/api/v1/admin/analytics/reports/sales", (event) => {
  lastQuery = getQuery(event);
  if (report === "fail") throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
  return report;
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 80));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openReports(locale: "fa" | "en", search = "") {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(ReportsPage, { attachTo: document.body, route: `${locale === "en" ? "/en" : ""}/admin/reports${search}` });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const i18n = () => useNuxtApp().$i18n;
const $ = <T extends HTMLElement>(slot: string) => document.querySelector<T>(`[data-slot="${slot}"]`);

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  report = FULL;
  permissions = ["view-analytics", "view-orders"];
  lastQuery = {};
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Reports · Sales (%s)", (locale) => {
  const digits = (text: string) => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : text);

  it("shows the four headline figures with their change, even with comparison off", async () => {
    await openReports(locale, "?compare=0");
    const figures = [...document.querySelectorAll('[data-slot="sales-report-figures"] [data-slot="sales-summary-figure"]')];
    expect(figures).toHaveLength(4);
    expect(figures.map((figure) => figure.querySelector("dt")!.textContent)).toEqual([
      i18n().t("admin.reports.sales.netSales"),
      i18n().t("admin.reports.sales.paidOrders"),
      i18n().t("admin.reports.sales.averageOrderValue"),
      i18n().t("admin.reports.sales.reversedOrders"),
    ]);
    expect(figures[0]!.querySelector<HTMLElement>('[data-slot="sales-summary-change"]')!.dataset.change).toBe("up");
    expect(figures[3]!.querySelector<HTMLElement>('[data-slot="sales-summary-change"]')!.dataset.change).toBe("new");
  });

  it("lists paid → reversals → net with the split, and the Reversals line links to cancelled orders", async () => {
    await openReports(locale);
    const rows = [...document.querySelectorAll<HTMLElement>('[data-slot="sales-report-flow"] tbody tr')];
    expect(rows.map((row) => row.dataset.flow)).toEqual(["paid", "reversals", "net"]);
    expect(rows[0]!.textContent).toContain(digits("1,400,000").replace(/,/g, locale === "fa" ? "٬" : ","));
    const href = $<HTMLAnchorElement>("sales-report-reversals-link")!.getAttribute("href")!;
    expect(href).toContain("state=cancelled");
    expect(href).toContain("tab=all");
    expect(href.startsWith(locale === "en" ? "/en/admin/orders" : "/admin/orders")).toBe(true);
  });

  it("breaks sales down by size and brand (with its footnote) and by province, ending with the provinces with no sales", async () => {
    await openReports(locale);
    expect(document.querySelectorAll('[data-slot="sales-report-size"]')).toHaveLength(2);
    expect($("sales-report-brand")!.textContent).toContain(locale === "fa" ? "میزون" : "Maison");
    expect($("sales-report-brand-footnote")!.textContent).toBe(i18n().t("admin.reports.sales.byBrand.footnote"));
    expect($("sales-report-province")!.textContent).toContain(locale === "fa" ? "تهران" : "Tehran");
    expect($("sales-report-no-sales")!.textContent).toContain(digits("2"));
    expect(document.querySelector('[data-slot="sales-report-no-sales"] ul')).toBeNull();
    $<HTMLButtonElement>("sales-report-no-sales")!.querySelector("button")!.click();
    await settle();
    expect($("sales-report-no-sales")!.querySelectorAll("li")).toHaveLength(2);
  });

  it("says 'No data in this range yet' and 'Nothing in this range yet' for a fresh shop, with figures at 0 and changes '—'", async () => {
    report = EMPTY;
    await openReports(locale);
    expect($("sales-report-empty")!.textContent).toBe(i18n().t("admin.reports.sales.noData"));
    expect(document.querySelectorAll('[data-slot="sales-report-nothing"]').length).toBeGreaterThanOrEqual(2);
    const change = document.querySelector('[data-slot="sales-report-figures"] [data-slot="sales-summary-change"]')!;
    expect(change.textContent).toContain("—");
    expect($("sales-report-reversed-link")).toBeNull();
  });

  it("shows 'Couldn't load this report' with Retry, and the toolbar stays usable", async () => {
    report = "fail";
    await openReports(locale);
    expect($("reports-error")!.textContent).toContain(i18n().t("admin.reports.states.error"));
    expect($("reports-toolbar")).not.toBeNull();
    report = FULL;
    $<HTMLButtonElement>("reports-retry")!.click();
    await settle();
    expect($("sales-report")).not.toBeNull();
  });

  it("asks the API for the range and bucket in the URL, and marks the current report", async () => {
    await openReports(locale, "?report=sales&range=last-90-days&by=week");
    expect(lastQuery).toMatchObject({ range: "last-90-days", by: "week" });
    const current = document.querySelector('[data-slot="reports-nav-link"][aria-current="page"]')!;
    expect(current.getAttribute("href")).toContain("range=last-90-days");
    expect(current.getAttribute("href")).toContain("by=week");
    expect(current.getAttribute("href")).toContain("report=sales");
    expect(document.querySelector('[data-slot="reports-tabs"] [aria-current="page"]')).not.toBeNull();
  });

  it("falls back to the first allowed report for an unknown or forbidden ?report=", async () => {
    await openReports(locale, "?report=wallet");
    expect($("sales-report")).not.toBeNull();
    expect($("reports-title")!.textContent).toBe(i18n().t("admin.reports.names.sales"));
  });

  it("says the role can't open any report when it holds view-analytics without a source key", async () => {
    permissions = ["view-analytics"];
    await openReports(locale);
    expect($("reports-none")!.textContent).toBe(i18n().t("admin.reports.noneAllowed"));
    expect($("reports-toolbar")).toBeNull();
    expect(lastQuery).toEqual({});
  });

  it("has no axe violations", async () => {
    await openReports(locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
