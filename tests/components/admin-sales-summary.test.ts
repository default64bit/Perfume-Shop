import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createError, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DashboardPage from "~/pages/admin/index.vue";
import type { DashboardPreferences, SalesSummary } from "~~/shared/schemas/admin-dashboard";
import { axeViolations } from "./support/axe";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("vue-sonner", () => ({ toast: { success: vi.fn(), error: toastError } }));

// The Sales summary module and its range menu (admin-dashboard spec "Modules", "Range menu"), in Persian and English.
let preferences: DashboardPreferences;
const summaries: Record<string, SalesSummary> = {};
const requested: string[] = [];
const saved: Array<{ moduleKey: string; range: string }> = [];
let saveFails = false;

const window = { from: "2026-11-01T20:30:00.000Z", to: "2026-11-02T10:30:00.000Z" };
const summary = (range: SalesSummary["range"], net: [number, number], paid: [number, number], average: [number | null, number | null]): SalesSummary => ({
  range,
  window,
  previous: window,
  includesToday: true,
  netSales: { current: net[0], previous: net[1] },
  paidOrders: { current: paid[0], previous: paid[1] },
  averageOrderValue: { current: average[0], previous: average[1] },
});
const PREFERENCES: DashboardPreferences = {
  modules: [{ key: "sales-summary", width: "third", fill: false }],
  isDefault: true,
  ranges: { "sales-summary": "today" },
  chartStyle: "soft",
  arrangementUpdatedAt: null,
  pickerModules: ["needs-attention", "sales-summary"],
};

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-orders"] } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => preferences);
registerEndpoint("/api/v1/admin/analytics/modules/sales-summary", (event) => {
  const range = String(new URL(event.node.req.url ?? "", "http://x").searchParams.get("range"));
  requested.push(range);
  if (!summaries[range]) throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
  return summaries[range];
});
registerEndpoint("/api/v1/admin/account/dashboard/ranges/sales-summary", { method: "PUT", handler: async (event) => {
  const body = (await readBody(event)) as { range: string };
  saved.push({ moduleKey: "sales-summary", range: body.range });
  if (saveFails) throw createError({ statusCode: 500, data: { code: "internal_error" } });
  return { range: body.range };
} });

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
const figure = (index: number) => document.querySelectorAll<HTMLElement>('[data-slot="sales-summary-figure"]')[index]!;
const valueOf = (index: number) => figure(index).querySelector('[data-slot="sales-summary-value"]')!.textContent!;
const changeOf = (index: number) => figure(index).querySelector<HTMLElement>('[data-slot="sales-summary-change"]')!;
const i18n = () => useNuxtApp().$i18n;
const openMenu = async () => {
  document.querySelector<HTMLButtonElement>('[data-slot="dashboard-range-trigger"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settle();
};

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  preferences = PREFERENCES;
  for (const key of Object.keys(summaries)) Reflect.deleteProperty(summaries, key);
  summaries.today = summary("today", [2_400_000, 2_000_000], [4, 5], [600_000, 400_000]);
  summaries.yesterday = summary("yesterday", [-500_000, 0], [0, 0], [null, null]);
  summaries["last-7-days"] = summary("last-7-days", [100, 0], [1, 0], [100, null]);
  requested.length = 0;
  saved.length = 0;
  saveFails = false;
  toastError.mockClear();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Dashboard · Sales summary (%s)", (locale) => {
  const digits = (text: string) => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : text);

  it("shows Net sales, Paid orders and Average order value in the locale's digits, each with its change", async () => {
    await openDashboard(locale);
    await new Promise((resolve) => setTimeout(resolve, 900)); // the count-up plays once
    const labels = [...document.querySelectorAll('[data-slot="sales-summary-figure"] dt')].map((el) => el.textContent);
    expect(labels).toEqual(locale === "en" ? ["Net sales", "Paid orders", "Average order value"] : ["فروش خالص", "سفارش‌های پرداخت‌شده", "میانگین ارزش سفارش"]);
    const group = (n: number) => digits(String(n).replace(/\B(?=(\d{3})+(?!\d))/g, locale === "fa" ? "٬" : ","));
    expect(valueOf(0)).toContain(group(2_400_000));
    expect(valueOf(1)).toBe(digits("4"));
    expect(valueOf(2)).toContain(group(600_000));
    expect(changeOf(0).dataset.change).toBe("up");
    expect(changeOf(0).textContent).toContain(digits("20"));
    expect(changeOf(1).dataset.change).toBe("down");
    expect(changeOf(1).textContent).toContain("−");
    expect(changeOf(2).textContent).toContain(digits("50"));
  });

  it("shows a negative day with a minus sign, 0 with a dash for the change, and a dash when no order was paid", async () => {
    preferences = { ...PREFERENCES, ranges: { "sales-summary": "yesterday" } };
    await openDashboard(locale);
    expect(valueOf(0).startsWith("−")).toBe(true);
    expect(changeOf(0).dataset.change).toBe("new"); // previous 0, current non-zero
    expect(changeOf(0).textContent).toContain(i18n().t("admin.dashboard.salesSummary.new"));
    expect(valueOf(1)).toBe(digits("0"));
    expect(changeOf(1).dataset.change).toBe("none");
    expect(changeOf(1).textContent).toContain("—");
    expect(valueOf(2)).toBe("—");
  });

  it("lists the six ranges with the current one ticked", async () => {
    await openDashboard(locale);
    await openMenu();
    const items = [...document.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-radio-item"]')];
    expect(items.map((item) => item.dataset.range)).toEqual(["today", "yesterday", "last-7-days", "last-30-days", "this-month", "last-month"]);
    expect(items.map((item) => item.getAttribute("aria-checked"))).toEqual(["true", "false", "false", "false", "false", "false"]);
    expect(items[0]!.textContent).toBe(locale === "en" ? "Today" : "امروز");
  });

  it("saves a chosen range at once, applies it optimistically and refetches the module", async () => {
    await openDashboard(locale);
    await openMenu();
    document.querySelector<HTMLElement>('[data-range="yesterday"]')!.click();
    await settle();
    expect(saved).toEqual([{ moduleKey: "sales-summary", range: "yesterday" }]);
    expect(requested).toContain("yesterday");
    expect(document.querySelector('[data-slot="dashboard-range-current"]')!.textContent).toBe(locale === "en" ? "Yesterday" : "دیروز");
    expect(valueOf(0).startsWith("−")).toBe(true);
  });

  it("rolls the range back and shows an error toast when the save fails", async () => {
    saveFails = true;
    await openDashboard(locale);
    await openMenu();
    document.querySelector<HTMLElement>('[data-range="last-7-days"]')!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith(i18n().t("admin.dashboard.range.saveFailed"));
    expect(document.querySelector('[data-slot="dashboard-range-current"]')!.textContent).toBe(locale === "en" ? "Today" : "امروز");
  });

  it("shows Couldn't load with Retry for this module when the data fails, and Retry loads it", async () => {
    Reflect.deleteProperty(summaries, "today");
    await openDashboard(locale);
    const failure = document.querySelector('[data-slot="dashboard-module-error"]')!;
    expect(failure.textContent).toContain(i18n().t("admin.dashboard.module.error"));
    summaries.today = summary("today", [1, 0], [1, 0], [1, null]);
    failure.querySelector<HTMLButtonElement>("button")!.click();
    await settle();
    expect(document.querySelector('[data-slot="dashboard-module-error"]')).toBeNull();
    expect(figure(0)).toBeTruthy();
  });

  it("spans a third of the row and has no axe violations", async () => {
    await openDashboard(locale);
    expect(document.querySelector<HTMLElement>('[data-slot="dashboard-grid"] > li')!.className).toContain("lg:col-span-2");
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
