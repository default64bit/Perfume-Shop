import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DashboardPage from "~/pages/admin/index.vue";
import type { Cancellations, DashboardPreferences, NewAccounts, OrderPipeline, PaymentHealth, TopPerfumes } from "~~/shared/schemas/admin-dashboard";
import { ORDER_STATES } from "~~/shared/constants/database-enums";
import { axeViolations } from "./support/axe";

// The Pro Chart style on the chart-like parts of the Dashboard modules (admin-analytics spec "Chart styles"): ticker
// lines beside a change, thin rings for a rate, micro bars in tables and a thin sparkline, in Persian and English.
// The Sales trend canvas is covered by the Pro visual test page.
let chartStyle: DashboardPreferences["chartStyle"];
const window = { from: "2026-10-03T20:30:00.000Z", to: "2026-11-02T10:30:00.000Z" };
const common = { range: "last-30-days" as const, window, previous: window, includesToday: true };
const KEYS = ["order-pipeline", "payment-health", "top-perfumes", "cancellations", "new-accounts"] as const;

const DATA = {
  "order-pipeline": { ...common, statuses: ORDER_STATES.map((state, i) => ({ state, count: i === 1 ? 10 : i === 2 ? 5 : 0 })), oldestPaidAt: null, medianHoursToShip: { current: 18.5, previous: 37 } } satisfies OrderPipeline,
  "payment-health": { ...common, completionRate: { current: 72.5, previous: 69 }, gatewaySuccessRate: { current: null, previous: 95.5 } } satisfies PaymentHealth,
  "top-perfumes": {
    ...common,
    perfumes: [
      { perfumeId: "p1", name: { fa: "عطر یک", en: "Perfume One" }, archived: false, bottles: 12, netSalesToman: 4_800_000 },
      { perfumeId: "p2", name: { fa: "عطر دو", en: "Perfume Two" }, archived: false, bottles: 6, netSalesToman: 2_100_000 },
    ],
  } satisfies TopPerfumes,
  cancellations: { ...common, requests: { current: 6, previous: 3 }, topReason: { reason: "changed_mind", count: 4 }, cancelledAfterPaymentRate: { current: 5.5, previous: 2 } } satisfies Cancellations,
  "new-accounts": { ...common, newAccounts: { current: 5, previous: 5 }, totalAccounts: 1234, sparkline: [0, 1, 0, 2, 0, 1, 1].map((count, i) => ({ day: `2026-10-${27 + i}`, count })) } satisfies NewAccounts,
};
const preferences = (): DashboardPreferences => ({
  modules: KEYS.map((key) => ({ key, width: "half" as const, fill: false })),
  isDefault: false,
  ranges: Object.fromEntries(KEYS.map((key) => [key, "last-30-days"])),
  chartStyle,
  arrangementUpdatedAt: null,
  pickerModules: [...KEYS],
});

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["view-orders", "view-users", "review-cancellation-requests", "view-products"] } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => preferences());
for (const key of KEYS) registerEndpoint(`/api/v1/admin/analytics/modules/${key}`, () => DATA[key]);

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
  await new Promise((resolve) => setTimeout(resolve, 900));
  return wrapper;
}
const card = (key: string) => document.querySelector<HTMLElement>(`[data-dashboard-module="${key}"]`)!;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  chartStyle = "pro";
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Dashboard · Pro style (%s)", (locale) => {
  it("tells every card its style and draws a ticker line beside a change, green for the good way and red for the bad way", async () => {
    await openDashboard(locale);
    expect(document.querySelector<HTMLElement>('[data-slot="dashboard-grid"]')!.dataset.chartStyle).toBe("pro");
    // Median hours to ship fell (down); completion rose (up).
    const median = card("order-pipeline").querySelector('[data-slot="sales-summary-figure"]')!;
    expect(median.querySelector('[data-slot="ticker-line"]')!.getAttribute("data-direction")).toBe("down");
    expect(card("payment-health").querySelector('[data-slot="payment-rate"] [data-slot="ticker-line"]')!.getAttribute("data-direction")).toBe("up");
    // Cancellations rose, which is the bad way: the line is red (the negative bar token), not green.
    const rising = card("cancellations").querySelector('[data-slot="sales-summary-figure"] [data-slot="ticker-line"]')!;
    expect(rising.getAttribute("data-direction")).toBe("up");
    expect(rising.getAttribute("class")).toContain("--chart-pro-bar-negative");
    expect(card("payment-health").querySelector('[data-slot="payment-rate"] [data-slot="ticker-line"]')!.getAttribute("class")).toContain("--chart-pro-bar)");
  });

  it("draws a thin ring for a rate that has a value, and none for a rate with no denominator", async () => {
    await openDashboard(locale);
    const rates = card("payment-health").querySelectorAll('[data-slot="payment-rate"]');
    expect(rates[0]!.querySelector('[data-slot="rate-ring"]')).not.toBeNull();
    expect(rates[1]!.querySelector('[data-slot="rate-ring"]')).toBeNull();
    expect(rates[1]!.querySelector('[data-slot="ticker-line"]')).toBeNull(); // nothing to compare
  });

  it("draws micro bars in the Top perfumes and Order pipeline tables, scaled to the largest row", async () => {
    await openDashboard(locale);
    const top = [...card("top-perfumes").querySelectorAll<SVGElement>('[data-slot="micro-bar"]')].map((bar) => bar.dataset.share);
    expect(top).toEqual(["100", "50"]);
    const pipeline = [...card("order-pipeline").querySelectorAll<SVGElement>('[data-slot="micro-bar"]')].map((bar) => bar.dataset.share);
    expect(pipeline).toHaveLength(8);
    expect(pipeline.filter((share) => share === "100")).toHaveLength(1);
    expect(pipeline).toContain("50");
    expect(pipeline.filter((share) => share === "0")).toHaveLength(6);
  });

  it("draws the sparkline as a thin line in Pro ink", async () => {
    await openDashboard(locale);
    const spark = card("new-accounts").querySelector('[data-slot="accounts-sparkline"]')!;
    expect(spark.getAttribute("data-chart-style")).toBe("pro");
    expect(spark.querySelector("polyline")!.getAttribute("stroke-width")).toBe("1.25");
  });

  it("has no axe violations", async () => {
    await openDashboard(locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("draws none of the Pro marks in Soft", async () => {
    chartStyle = "soft";
    await openDashboard(locale);
    for (const slot of ["ticker-line", "rate-ring", "micro-bar"]) expect(document.querySelector(`[data-slot="${slot}"]`), slot).toBeNull();
  });
});
