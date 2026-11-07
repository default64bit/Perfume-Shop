import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DashboardPage from "~/pages/admin/index.vue";
import type { DashboardPreferences, SalesTrend } from "~~/shared/schemas/admin-dashboard";
import { axeViolations } from "./support/axe";

// A canvas cannot be drawn here, so the library's bar component is a stub; the chart is tested for real in the
// Playwright spec. What is checked here is everything around it: the module's states, the table, the spoken
// summary, the lazy creation and our own tooltip with its keyboard.
vi.mock("vue-chartjs", () => ({ Bar: { name: "Bar", props: ["data", "options"], template: '<canvas data-slot="stub-bar"></canvas>' } }));
vi.mock("chart.js", () => ({ BarController: {}, BarElement: {}, CategoryScale: {}, LinearScale: {}, Chart: { register: vi.fn() } }));

let trend: SalesTrend | "fail";
const day = (n: number, net: number, orders: number, partial = false) => ({ from: `2026-10-${String(n).padStart(2, "0")}`, to: `2026-10-${String(n).padStart(2, "0")}`, partial, netSales: net, paidOrders: orders });
const TREND: SalesTrend = {
  range: "last-7-days",
  includesToday: true,
  bucketSize: "day",
  buckets: [day(26, 1_000_000, 2), day(27, -250_000, 0), day(28, 3_500_000, 5), day(29, 0, 0, true)],
  totalNetSales: 4_250_000,
};
const PREFERENCES: DashboardPreferences = {
  modules: [{ key: "sales-trend", width: "full", fill: false }],
  isDefault: true,
  ranges: { "sales-trend": "last-7-days" },
  chartStyle: "soft",
  arrangementUpdatedAt: null,
  pickerModules: ["sales-trend"],
};
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-orders"] } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => PREFERENCES);
registerEndpoint("/api/v1/admin/analytics/modules/sales-trend", () => {
  if (trend === "fail") throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
  return trend;
});

let intersecting = true;
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 80));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openDashboard(locale: "fa" | "en") {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(DashboardPage, { attachTo: document.body, route: locale === "en" ? "/en/admin" : "/admin" });
  mounted.push(wrapper);
  await settle();
  // A fixed wait is not enough for the first mount on a slow CI runner: the data and the chart's lazy chunk can both
  // take longer, so wait until the module shows the chart or its error state.
  if (intersecting)
    await vi.waitFor(() => {
      if (!card()?.querySelector('[data-slot="sales-trend-chart"], [data-slot="dashboard-module-error"]')) throw new Error("the module has not settled yet");
    }, { timeout: 8000 });
  return wrapper;
}
const card = () => document.querySelector<HTMLElement>('[data-dashboard-module="sales-trend"]')!;
const chart = () => card().querySelector<HTMLElement>('[data-slot="sales-trend-chart"]');
const tooltip = () => card().querySelector<HTMLElement>('[data-slot="sales-trend-tooltip"]');
const press = async (key: string) => {
  chart()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  await settle();
};
const i18n = () => useNuxtApp().$i18n;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  trend = TREND;
  intersecting = true;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        if (intersecting) this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as never);
      }
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
  vi.unstubAllGlobals();
});

describe.each(["en", "fa"] as const)("Dashboard · Sales trend (%s)", (locale) => {
  it("creates the chart once the module is in view, with a spoken summary naming the total and the highest bucket", async () => {
    await openDashboard(locale);
    expect(chart()).not.toBeNull();
    expect(chart()!.getAttribute("tabindex")).toBe("0");
    const label = chart()!.getAttribute("aria-label")!;
    expect(label).toContain(i18n().t("admin.dashboard.range.last7Days"));
    expect(label).toContain(locale === "fa" ? "۴٬۲۵۰٬۰۰۰" : "4,250,000");
    expect(label).toContain(locale === "fa" ? "۶ آبان" : "28 Oct"); // the highest bucket, 28 Oct = 6 Aban
  });

  it("does not create the chart before the module scrolls into view", async () => {
    intersecting = false;
    await openDashboard(locale);
    expect(card().querySelector('[data-slot="dashboard-module-loading"]')).toBeNull();
    expect(chart()).toBeNull();
  });

  it("steps the tooltip with Left and Right in visual direction, and Escape hides it", async () => {
    await openDashboard(locale);
    expect(tooltip()).toBeNull();
    // From nothing the first step lands on the visually-leftmost bucket when going right: the oldest in en, the newest in fa.
    await press("ArrowRight");
    expect(tooltip()!.textContent).toContain(locale === "fa" ? "۷ آبان" : "26 Oct");
    await press("Escape");
    expect(tooltip()).toBeNull();
  });

  it("walks bucket by bucket in visual direction, shows the paid orders, negative days with a minus, and 'so far' for the unfinished bucket", async () => {
    await openDashboard(locale);
    const forward = locale === "en" ? "ArrowRight" : "ArrowLeft"; // toward newer buckets
    const back = locale === "en" ? "ArrowLeft" : "ArrowRight";
    await press(back); // from nothing, the first step toward older starts at the newest bucket
    expect(tooltip()!.dataset.partial).toBe("true");
    expect(tooltip()!.querySelector('[data-slot="sales-trend-so-far"]')!.textContent).toBe(i18n().t("admin.dashboard.salesTrend.soFar"));
    await press(back);
    expect(tooltip()!.textContent).toContain(locale === "fa" ? "۳٬۵۰۰٬۰۰۰" : "3,500,000");
    expect(tooltip()!.textContent).toContain(locale === "fa" ? "۵" : "5");
    await press(back);
    expect(tooltip()!.textContent).toContain("−");
    await press(forward);
    expect(tooltip()!.textContent).toContain(locale === "fa" ? "۳٬۵۰۰٬۰۰۰" : "3,500,000");
    expect(card().querySelector('[data-slot="sales-trend-announcement"]')!.textContent).toContain(locale === "fa" ? "۳٬۵۰۰٬۰۰۰" : "3,500,000");
  });

  it("shows the same data as a table, with the unfinished bucket marked, and back to the chart", async () => {
    await openDashboard(locale);
    card().querySelector<HTMLButtonElement>('[data-slot="sales-trend-view-toggle"]')!.click();
    await settle();
    const rows = [...card().querySelectorAll('[data-slot="sales-trend-row"]')];
    expect(rows).toHaveLength(4);
    expect(chart()).toBeNull();
    expect(rows[1]!.textContent).toContain("−");
    expect(rows[3]!.textContent).toContain(i18n().t("admin.dashboard.salesTrend.soFar"));
    expect(rows[2]!.textContent).toContain(locale === "fa" ? "۳٬۵۰۰٬۰۰۰" : "3,500,000");
    card().querySelector<HTMLButtonElement>('[data-slot="sales-trend-view-toggle"]')!.click();
    await settle();
    expect(chart()).not.toBeNull();
  });

  it("says there are no sales when every bucket is zero, and still draws the axes", async () => {
    trend = { ...TREND, buckets: TREND.buckets.map((bucket) => ({ ...bucket, netSales: 0, paidOrders: 0 })), totalNetSales: 0 };
    await openDashboard(locale);
    expect(card().querySelector('[data-slot="sales-trend-empty"]')!.textContent).toBe(i18n().t("admin.dashboard.salesTrend.empty"));
    expect(chart()).not.toBeNull();
    expect(chart()!.getAttribute("aria-label")).toBe(i18n().t("admin.dashboard.salesTrend.summaryEmpty", { range: i18n().t("admin.dashboard.range.last7Days") }));
  });

  it("shows Couldn't load with Retry for this module, and Retry loads it", async () => {
    trend = "fail";
    await openDashboard(locale);
    expect(card().querySelector('[data-slot="dashboard-module-error"]')).not.toBeNull();
    trend = TREND;
    card().querySelector<HTMLButtonElement>('[data-slot="dashboard-module-retry"]')!.click();
    await settle();
    expect(chart()).not.toBeNull();
  });

  it("offers four ranges without Today or Yesterday, spans the full row by default, and has no axe violations", async () => {
    await openDashboard(locale);
    card().querySelector<HTMLButtonElement>('[data-slot="dashboard-range-trigger"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settle();
    expect([...document.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-radio-item"]')].map((item) => item.dataset.range)).toEqual(["last-7-days", "last-30-days", "this-month", "last-month"]);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(document.querySelector<HTMLElement>('[data-slot="dashboard-grid"] > li')!.className).toContain("lg:col-span-6");
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
