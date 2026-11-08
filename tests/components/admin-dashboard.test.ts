import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DashboardPage from "~/pages/admin/index.vue";
import { ADMIN_NAV_COUNTS_KEY } from "~/composables/admin/useAdminNavCounts";
import type { DashboardPreferences, NeedsAttentionModule } from "~~/shared/schemas/admin-dashboard";
import { axeViolations } from "./support/axe";

// The Dashboard page with the Needs attention module (admin-dashboard spec), in Persian and English.
let preferences: DashboardPreferences;
let module: NeedsAttentionModule;
let moduleFailure = false;
let moduleCalls = 0;
const ATTENTION_ONLY: DashboardPreferences = {
  modules: [{ key: "needs-attention", width: "full", fill: false }],
  isDefault: true,
  ranges: {},
  chartStyle: "soft",
  arrangementUpdatedAt: null,
  pickerModules: ["needs-attention"],
};
const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-orders"] } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => preferences);
registerEndpoint("/api/v1/admin/analytics/modules/needs-attention", () => {
  moduleCalls += 1;
  if (moduleFailure) throw createError({ statusCode: 500, data: { code: "internal_error" } });
  return module;
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openDashboard(locale: "fa" | "en") {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(DashboardPage, { attachTo: document.body, route: locale === "en" ? "/en/admin" : "/admin" });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="needs-attention-row"]')];
const row = (key: string) => document.querySelector<HTMLElement>(`[data-row="${key}"]`)!;
const countOf = (key: string) => row(key).querySelector('[data-slot="needs-attention-count"]')!.textContent;
const i18n = () => useNuxtApp().$i18n;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  preferences = ATTENTION_ONLY;
  module = {
    rows: [
      { key: "refunds-awaiting-completion", count: 2, oldestAt: hoursAgo(50), waitingForBankDetails: 1 },
      { key: "paid-orders-awaiting-processing", count: 3, oldestAt: hoursAgo(19) },
      { key: "reviews-awaiting-moderation", count: 0, oldestAt: null },
    ],
  };
  moduleFailure = false;
  moduleCalls = 0;
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Dashboard · Needs attention (%s)", (locale) => {
  const digits = (n: number) => (locale === "fa" ? String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : String(n));

  it("shows every row the admin may see, with counts in the locale's digits and the age of the oldest item", async () => {
    await openDashboard(locale);
    await new Promise((resolve) => setTimeout(resolve, 900)); // the count-up plays once
    expect(rows().map((el) => el.dataset.row)).toEqual(["refunds-awaiting-completion", "paid-orders-awaiting-processing", "reviews-awaiting-moderation"]);
    expect(rows().map((el) => el.querySelector("span span")!.textContent)).toEqual(
      locale === "en" ? ["Refunds awaiting completion", "Paid orders awaiting processing", "Reviews awaiting moderation"] : ["بازپرداخت‌های در انتظار تکمیل", "سفارش‌های پرداخت‌شده در انتظار پردازش", "نظرهای در انتظار بررسی"],
    );
    expect(countOf("refunds-awaiting-completion")).toBe(digits(2));
    expect(countOf("paid-orders-awaiting-processing")).toBe(digits(3));
    expect(row("paid-orders-awaiting-processing").textContent).toContain(i18n().t("admin.dashboard.needsAttention.oldest", { age: i18n().t("admin.dashboard.needsAttention.age.hours", { n: digits(19) }) }));
    expect(row("refunds-awaiting-completion").textContent).toContain(i18n().t("admin.dashboard.needsAttention.oldest", { age: i18n().t("admin.dashboard.needsAttention.age.days", { n: digits(2) }) }));
    expect(row("refunds-awaiting-completion").querySelector('[data-slot="needs-attention-bank-details"]')!.textContent).toBe(i18n().t("admin.dashboard.needsAttention.bankDetails", { count: digits(1) }));
    expect(document.querySelector('[data-slot="needs-attention-caught-up"]')).toBeNull();
  });

  it("shows the final counts at once under reduced motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("prefers-reduced-motion"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
    try {
      await openDashboard(locale);
      expect(countOf("paid-orders-awaiting-processing")).toBe(digits(3));
      expect(countOf("refunds-awaiting-completion")).toBe(digits(2));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("links a row to the queue it counts, on the tab or filter that shows the waiting items; a zero row is muted with no link", async () => {
    await openDashboard(locale);
    const prefix = locale === "en" ? "/en" : "";
    expect(row("refunds-awaiting-completion").querySelector("a")!.getAttribute("href")).toBe(`${prefix}/admin/orders?flag=refund-pending`);
    expect(row("paid-orders-awaiting-processing").querySelector("a")!.getAttribute("href")).toBe(`${prefix}/admin/orders?tab=all&state=paid`);
    const zero = row("reviews-awaiting-moderation");
    expect(zero.dataset.zero).toBeDefined();
    expect(zero.querySelector("a")).toBeNull();
    expect(zero.firstElementChild!.className).toContain("text-muted-foreground");
    expect(countOf("reviews-awaiting-moderation")).toBe(digits(0));
    expect(zero.querySelector('[data-slot="needs-attention-age"]')).toBeNull();
  });

  it("says All caught up above muted zero rows when every visible queue is empty", async () => {
    module = { rows: [{ key: "reviews-awaiting-moderation", count: 0, oldestAt: null }, { key: "contact-messages", count: 0, oldestAt: null }] };
    await openDashboard(locale);
    expect(document.querySelector('[data-slot="needs-attention-caught-up"]')!.textContent).toBe(i18n().t("admin.dashboard.needsAttention.caughtUp"));
    expect(rows()).toHaveLength(2);
    expect(rows().every((el) => el.querySelector("a") === null && el.dataset.zero !== undefined)).toBe(true);
  });

  it("has the module card's title, Updated time and Refresh, which refetches the module", async () => {
    await openDashboard(locale);
    const card = document.querySelector<HTMLElement>('[data-slot="dashboard-module"]')!;
    expect(card.dataset.dashboardModule).toBe("needs-attention");
    expect(card.querySelector("h2")!.textContent).toBe(locale === "en" ? "Needs attention" : "نیازمند توجه");
    expect(card.querySelector('[data-slot="dashboard-module-updated"]')!.textContent).toMatch(locale === "fa" ? /^به‌روزرسانی [۰-۹]{1,2}:[۰-۹]{2}$/ : /^Updated \d{1,2}:\d{2}/);
    const before = moduleCalls;
    card.querySelector<HTMLButtonElement>('[data-slot="dashboard-module-refresh"]')!.click();
    await settle();
    expect(moduleCalls).toBe(before + 1);
  });

  it("refetches the module when a queue mutation invalidates the nav counts, so the two never disagree", async () => {
    await openDashboard(locale);
    module = { rows: [{ key: "paid-orders-awaiting-processing", count: 2, oldestAt: hoursAgo(19) }] };
    const before = moduleCalls;
    await useNuxtApp().$queryClient.invalidateQueries({ queryKey: ADMIN_NAV_COUNTS_KEY });
    await settle();
    expect(moduleCalls).toBeGreaterThan(before);
    expect(countOf("paid-orders-awaiting-processing")).toBe(digits(2));
  });

  it("shows Couldn't load with Retry for this module only, and Retry loads it", async () => {
    moduleFailure = true;
    await openDashboard(locale);
    const failure = document.querySelector('[data-slot="dashboard-module-error"]')!;
    expect(failure.textContent).toContain(i18n().t("admin.dashboard.module.error"));
    expect(document.querySelector('[data-slot="dashboard-grid"]')).not.toBeNull();
    moduleFailure = false;
    failure.querySelector<HTMLButtonElement>("button")!.click();
    await settle();
    expect(document.querySelector('[data-slot="dashboard-module-error"]')).toBeNull();
    expect(rows()).toHaveLength(3);
  });

  it("spans the grid with classes only: full width is 6 columns at lg and 2 on tablets, with no style attribute", async () => {
    await openDashboard(locale);
    const item = document.querySelector<HTMLElement>('[data-slot="dashboard-grid"] > li')!;
    expect(item.className).toContain("lg:col-span-6");
    expect(item.className).toContain("md:col-span-2");
    expect(document.querySelector('[data-slot="dashboard-grid"]')!.className).toContain("grid-cols-1");
    expect(document.querySelector('[data-slot="dashboard-grid"]')!.className).toContain("md:grid-cols-2");
    expect(document.querySelector('[data-slot="dashboard-grid"]')!.className).toContain("lg:grid-cols-6");
    expect(document.querySelectorAll('[data-slot="dashboard-grid"] [style]')).toHaveLength(0);
  });

  it("tells an admin whose role has no Dashboard modules where their pages are", async () => {
    preferences = { ...ATTENTION_ONLY, modules: [], pickerModules: [] };
    await openDashboard(locale);
    expect(document.querySelector('[data-slot="dashboard-no-modules"]')!.textContent).toBe(i18n().t("admin.dashboard.empty"));
    expect(document.querySelector('[data-slot="dashboard-no-modules"]')!.textContent).toBe(locale === "en" ? "Your role has no Dashboard modules. Your pages are in the menu." : i18n().t("admin.dashboard.empty"));
    expect(document.querySelector('[data-slot="dashboard-grid"]')).toBeNull();
    expect(moduleCalls).toBe(0);
  });

  it("has no axe violations", async () => {
    await openDashboard(locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
