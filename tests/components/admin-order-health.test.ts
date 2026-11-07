import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DashboardPage from "~/pages/admin/index.vue";
import type { DashboardPreferences, OrderPipeline, PaymentHealth } from "~~/shared/schemas/admin-dashboard";
import { ORDER_STATES } from "~~/shared/constants/database-enums";
import { axeViolations } from "./support/axe";

// The Order pipeline and Payment health modules (admin-dashboard spec "Modules", "Module states"), in Persian and English.
let pipeline: OrderPipeline | "fail";
let health: PaymentHealth | "fail";

const window = { from: "2026-10-03T20:30:00.000Z", to: "2026-11-02T10:30:00.000Z" };
const common = { range: "last-30-days" as const, window, previous: window, includesToday: true };
const statuses = (counts: Partial<Record<(typeof ORDER_STATES)[number], number>>) => ORDER_STATES.map((state) => ({ state, count: counts[state] ?? 0 }));
const PIPELINE: OrderPipeline = {
  ...common,
  statuses: statuses({ paid: 3, processing: 2, shipped: 10 }),
  oldestPaidAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  medianHoursToShip: { current: 18.5, previous: 37 },
};
const HEALTH: PaymentHealth = { ...common, range: "last-7-days", completionRate: { current: 72.5, previous: 69 }, gatewaySuccessRate: { current: 90, previous: 95.5 } };
const PREFERENCES: DashboardPreferences = {
  modules: [
    { key: "order-pipeline", width: "third", fill: false },
    { key: "payment-health", width: "third", fill: false },
  ],
  isDefault: true,
  ranges: { "order-pipeline": "last-30-days", "payment-health": "last-7-days" },
  chartStyle: "soft",
  arrangementUpdatedAt: null,
  pickerModules: ["order-pipeline", "payment-health"],
};

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-orders"] } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => PREFERENCES);
registerEndpoint("/api/v1/admin/analytics/modules/order-pipeline", () => {
  if (pipeline === "fail") throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
  return pipeline;
});
registerEndpoint("/api/v1/admin/analytics/modules/payment-health", () => {
  if (health === "fail") throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
  return health;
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
  await new Promise((resolve) => setTimeout(resolve, 900)); // the count-up plays once
  return wrapper;
}
const card = (key: string) => document.querySelector<HTMLElement>(`[data-dashboard-module="${key}"]`)!;
const i18n = () => useNuxtApp().$i18n;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  pipeline = PIPELINE;
  health = HEALTH;
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Dashboard · Order pipeline (%s)", (locale) => {
  const digits = (text: string) => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : text);
  const rows = () => [...card("order-pipeline").querySelectorAll<HTMLElement>('[data-slot="order-pipeline-status"]')];

  it("lists the eight states with their counts; only a state with orders links to Orders on that state", async () => {
    await openDashboard(locale);
    expect(rows()).toHaveLength(8);
    const paid = rows()[1]!;
    expect(paid.textContent).toContain(i18n().t("admin.orders.states.paid"));
    expect(paid.textContent).toContain(digits("3"));
    const href = paid.querySelector("a")!.getAttribute("href")!;
    expect(href).toContain("state=paid");
    expect(href).toContain("tab=all");
    expect(href.startsWith(locale === "en" ? "/en/admin/orders" : "/admin/orders")).toBe(true);
    const delivered = rows()[4]!;
    expect(delivered.dataset.count).toBe("0");
    expect(delivered.querySelector("a")).toBeNull();
  });

  it("shows the oldest paid order's age as a link to Orders, paid and oldest first, and the median hours with its change", async () => {
    await openDashboard(locale);
    const oldest = card("order-pipeline").querySelector<HTMLAnchorElement>('[data-slot="order-pipeline-oldest-link"]')!;
    expect(oldest.textContent).toBe(i18n().t("admin.dashboard.needsAttention.age.days", { n: digits("3") }));
    expect(oldest.getAttribute("href")).toContain("sort=oldest");
    expect(oldest.getAttribute("href")).toContain("state=paid");
    const median = card("order-pipeline").querySelector('[data-slot="sales-summary-figure"]')!;
    expect(median.querySelector('[data-slot="sales-summary-value"]')!.textContent).toContain(locale === "fa" ? "۱۸٫۵" : "18.5");
    expect(median.querySelector<HTMLElement>('[data-slot="sales-summary-change"]')!.dataset.change).toBe("down");
    expect(median.querySelector('[data-slot="sales-summary-change"]')!.textContent).toContain(digits("50"));
  });

  it("shows dashes and 'no paid orders waiting' when nothing is waiting and nothing shipped", async () => {
    pipeline = { ...PIPELINE, statuses: statuses({}), oldestPaidAt: null, medianHoursToShip: { current: null, previous: null } };
    await openDashboard(locale);
    expect(card("order-pipeline").querySelector('[data-slot="order-pipeline-oldest-link"]')).toBeNull();
    expect(card("order-pipeline").querySelector('[data-slot="order-pipeline-oldest-empty"]')!.textContent).toBe("—");
    expect(card("order-pipeline").textContent).toContain(i18n().t("admin.dashboard.orderPipeline.noneWaiting"));
    expect(card("order-pipeline").querySelector('[data-slot="sales-summary-value"]')!.textContent).toBe("—");
    expect(card("order-pipeline").querySelector('[data-slot="sales-summary-change"]')!.textContent).toContain("—");
    expect(rows().every((row) => row.dataset.count === "0")).toBe(true);
  });

  it("shows Couldn't load with Retry for this module only", async () => {
    pipeline = "fail";
    await openDashboard(locale);
    expect(card("order-pipeline").querySelector('[data-slot="dashboard-module-error"]')).not.toBeNull();
    expect(card("payment-health").querySelector('[data-slot="dashboard-module-error"]')).toBeNull();
    pipeline = PIPELINE;
    card("order-pipeline").querySelector<HTMLButtonElement>('[data-slot="dashboard-module-retry"]')!.click();
    await settle();
    expect(rows()).toHaveLength(8);
  });

  it("has no axe violations", async () => {
    await openDashboard(locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe.each(["en", "fa"] as const)("Dashboard · Payment health (%s)", (locale) => {
  const digits = (text: string) => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : text);
  const rate = (index: number) => card("payment-health").querySelectorAll<HTMLElement>('[data-slot="payment-rate"]')[index]!;
  const valueOf = (index: number) => rate(index).querySelector('[data-slot="payment-rate-value"]')!.textContent!;
  const changeOf = (index: number) => rate(index).querySelector<HTMLElement>('[data-slot="payment-rate-change"]')!;

  it("shows both rates with one decimal and the change in percentage points", async () => {
    await openDashboard(locale);
    const labels = [...card("payment-health").querySelectorAll('[data-slot="payment-rate"] dt')].map((el) => el.textContent);
    expect(labels).toEqual([i18n().t("admin.dashboard.paymentHealth.completion"), i18n().t("admin.dashboard.paymentHealth.gatewaySuccess")]);
    expect(valueOf(0)).toBe(locale === "fa" ? "۷۲٫۵٪" : "72.5%");
    expect(valueOf(1)).toBe(digits("90") + (locale === "fa" ? "٪" : "%"));
    expect(changeOf(0).dataset.change).toBe("up");
    expect(changeOf(0).textContent).toContain(digits("3.5").replace(".", locale === "fa" ? "٫" : "."));
    expect(changeOf(1).dataset.change).toBe("down");
    expect(changeOf(1).textContent).toContain("−");
    expect(changeOf(1).textContent).toContain(digits("5.5").replace(".", locale === "fa" ? "٫" : "."));
  });

  it("shows — and 'No payments yet' for a rate with no denominator, never 0%", async () => {
    health = { ...HEALTH, completionRate: { current: null, previous: 40 }, gatewaySuccessRate: { current: 0, previous: null } };
    await openDashboard(locale);
    expect(valueOf(0)).toBe("—");
    expect(rate(0).querySelector('[data-slot="payment-rate-empty"]')!.textContent).toBe(i18n().t("admin.dashboard.paymentHealth.noPayments"));
    expect(changeOf(0).textContent).toContain("—");
    expect(valueOf(1)).toBe(locale === "fa" ? "۰٪" : "0%"); // a real 0% is a rate
    expect(rate(1).querySelector('[data-slot="payment-rate-empty"]')).toBeNull();
    expect(changeOf(1).textContent).toContain("—");
  });

  it("shows a flat change when the rate did not move", async () => {
    health = { ...HEALTH, completionRate: { current: 50, previous: 50 }, gatewaySuccessRate: { current: 50, previous: 50 } };
    await openDashboard(locale);
    expect(changeOf(0).dataset.change).toBe("flat");
  });

  it("shows Couldn't load with Retry for this module only", async () => {
    health = "fail";
    await openDashboard(locale);
    expect(card("payment-health").querySelector('[data-slot="dashboard-module-error"]')).not.toBeNull();
    expect(card("order-pipeline").querySelector('[data-slot="dashboard-module-error"]')).toBeNull();
  });

  it("has no axe violations", async () => {
    await openDashboard(locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
