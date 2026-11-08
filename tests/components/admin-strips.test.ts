import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import OrdersPage from "~/pages/admin/orders/index.vue";
import UsersPage from "~/pages/admin/users/index.vue";
import type { Strip } from "~~/shared/schemas/admin-analytics";
import { axeViolations } from "./support/axe";

// The analytics strip on the Orders and Users pages (admin-analytics spec "Analytics strips on admin pages", admin-orders and
// admin-users specs "Analytics strip"), in Persian and English: the figures, their windows and changes, the clickable ones, the
// phone fold, the hidden empty state and the module states.
let strip: Strip | "fail";
let permissions: string[];
let ordersTotal: number;
let usersTotal: number;
let stripRequests: string[] = [];

const ORDERS: Strip = {
  strip: "orders",
  figures: [
    { key: "netSales", kind: "money", window: "today", value: 1_500_000, previous: 1_000_000 },
    { key: "paidOrders", kind: "count", window: "today", value: 3, previous: 3 },
    { key: "awaitingProcessing", kind: "count", window: "now", value: 7, previous: null },
    { key: "medianHoursToShip", kind: "hours", window: "last-30-days", value: 20.5, previous: 25 },
  ],
};
const USERS: Strip = {
  strip: "users",
  figures: [
    { key: "newAccounts", kind: "count", window: "last-30-days", value: 6, previous: 3, sparkline: [0, 1, 0, 2, 3] },
    { key: "totalAccounts", kind: "count", window: "now", value: 120, previous: null },
    { key: "disabledAccounts", kind: "count", window: "now", value: 4, previous: null },
    { key: "admins", kind: "count", window: "now", value: 2, previous: null },
  ],
};

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => ({ modules: [], isDefault: true, ranges: {}, chartStyle: "soft", arrangementUpdatedAt: null, pickerModules: [] }));
registerEndpoint("/api/v1/admin/shop-settings/status", () => ({ deliveryConfigured: true }));
registerEndpoint("/api/v1/admin/options/roles", () => ({ items: [] }));
registerEndpoint("/api/v1/admin/orders", () => ({ items: [], total: ordersTotal, page: 1, pageSize: 20, needsActionCount: 0 }));
registerEndpoint("/api/v1/admin/users", () => ({ items: [], total: usersTotal, page: 1, pageSize: 20 }));
registerEndpoint("/api/v1/admin/analytics/strips/orders", () => serve(ORDERS));
registerEndpoint("/api/v1/admin/analytics/strips/users", () => serve(USERS));
function serve(fallback: Strip) {
  stripRequests.push(fallback.strip);
  if (strip === "fail") throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
  return strip.strip === fallback.strip ? strip : fallback;
}

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 80));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function open(page: "orders" | "users", locale: "fa" | "en", search = "") {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(page === "orders" ? OrdersPage : UsersPage, { attachTo: document.body, route: `${locale === "en" ? "/en" : ""}/admin/${page}${search}` });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const i18n = () => useNuxtApp().$i18n;
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const figure = (key: string) => document.querySelector<HTMLElement>(`[data-slot="strip-figure"][data-figure="${key}"]`)!;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  strip = ORDERS;
  permissions = ["view-orders", "view-users"];
  ordersTotal = 5;
  usersTotal = 5;
  stripRequests = [];
  try {
    localStorage.removeItem("admin-insights-open");
  } catch {
    /* not available */
  }
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Orders strip (%s)", (locale) => {
  const label = (key: string) => i18n().t(`admin.strips.orders.${key}`);

  it("shows the four figures in order with their windows; today's two have a change, the 'now' one has none", async () => {
    await open("orders", locale);
    const figures = [...document.querySelectorAll<HTMLElement>('[data-slot="analytics-strip-figures"] [data-slot="strip-figure"]')];
    expect(figures.map((item) => item.dataset.figure)).toEqual(["netSales", "paidOrders", "awaitingProcessing", "medianHoursToShip"]);
    expect(figures.map((item) => item.querySelector("dt")!.textContent)).toEqual(["netSales", "paidOrders", "awaitingProcessing", "medianHoursToShip"].map(label));
    expect(figures.map((item) => item.querySelector('[data-slot="strip-window"]')!.textContent)).toEqual(
      ["today", "today", "now", "last30Days"].map((window) => i18n().t(`admin.strips.windows.${window}`)),
    );
    expect(figure("netSales").querySelector('[data-slot="sales-summary-change"]')!.getAttribute("data-change")).toBe("up");
    expect(figure("awaitingProcessing").querySelector('[data-slot="sales-summary-change"]')).toBeNull();
    expect(figure("awaitingProcessing").querySelector('[data-slot="strip-now-value"]')!.textContent).toBe(locale === "fa" ? "۷" : "7");
    expect(figure("medianHoursToShip").querySelector('[data-slot="sales-summary-value"]')!.textContent).toContain(locale === "fa" ? "۲۰٫۵" : "20.5");
  });

  it("makes only Awaiting processing clickable, and a click applies the All tab with state Paid", async () => {
    await open("orders", locale, "?tab=needs-action&q=0912&flag=refund-pending");
    expect(document.querySelectorAll('[data-slot="strip-figure-select"]')).toHaveLength(1);
    expect(figure("awaitingProcessing").querySelector('[data-slot="strip-figure-select"]')).not.toBeNull();
    figure("awaitingProcessing").querySelector<HTMLButtonElement>('[data-slot="strip-figure-select"]')!.click();
    await settle();
    const query = useRoute().query;
    expect(query.state).toBe("paid");
    expect(query.q).toBeUndefined();
    expect(query.flag).toBeUndefined();
  });

  it("does not request the strip with the table's search or filters", async () => {
    await open("orders", locale, "?tab=all&state=shipped&q=09125550000");
    expect(stripRequests).toEqual(["orders"]);
    expect(figure("netSales")).not.toBeNull();
  });

  it("is hidden on the empty state ('No orders yet') but not while a filter is set", async () => {
    ordersTotal = 0;
    await open("orders", locale, "?tab=all");
    expect($('[data-slot="analytics-strip"]')).toBeNull();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    useNuxtApp().$queryClient.clear();
    await open("orders", locale, "?tab=all&q=nothing");
    expect($('[data-slot="analytics-strip"]')).not.toBeNull();
  });

  it("offers Open report to the Orders report only with view-analytics", async () => {
    await open("orders", locale);
    expect($('[data-slot="analytics-strip-report-link"]')).toBeNull();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    permissions = ["view-orders", "view-analytics"];
    useNuxtApp().$queryClient.clear();
    await open("orders", locale);
    const link = $<HTMLAnchorElement>('[data-slot="analytics-strip-report-link"]')!;
    expect(link.textContent).toBe(i18n().t("admin.reports.openReport"));
    expect(link.getAttribute("href")).toContain("report=orders");
  });

  it("shows Updated and Refresh, and Refresh asks again", async () => {
    await open("orders", locale);
    expect($('[data-slot="analytics-strip-updated"]')!.textContent).toMatch(/\d|[۰-۹]/);
    $<HTMLButtonElement>('[data-slot="analytics-strip-refresh"]')!.click();
    await settle();
    expect(stripRequests).toHaveLength(2);
  });

  it("says 'Couldn't load' with Retry for the strip only, and the list stays", async () => {
    strip = "fail";
    await open("orders", locale);
    expect($('[data-slot="analytics-strip-error"]')!.textContent).toContain(i18n().t("admin.dashboard.module.error"));
    expect($('[data-slot="list-loading"]')).toBeNull();
    strip = ORDERS;
    $<HTMLButtonElement>('[data-slot="analytics-strip-retry"]')!.click();
    await settle();
    expect(figure("netSales")).not.toBeNull();
  });

  it("shows 0 with '—' for the changes of a fresh shop and '—' for a median nobody measured", async () => {
    strip = {
      strip: "orders",
      figures: [
        { key: "netSales", kind: "money", window: "today", value: 0, previous: 0 },
        { key: "paidOrders", kind: "count", window: "today", value: 0, previous: 0 },
        { key: "awaitingProcessing", kind: "count", window: "now", value: 0, previous: null },
        { key: "medianHoursToShip", kind: "hours", window: "last-30-days", value: null, previous: null },
      ],
    };
    await open("orders", locale);
    expect(figure("netSales").querySelector('[data-slot="sales-summary-change"]')!.textContent).toContain("—");
    expect(figure("medianHoursToShip").querySelector('[data-slot="sales-summary-value"]')!.textContent).toBe("—");
  });

  it("has no axe violations", async () => {
    await open("orders", locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe.each(["en", "fa"] as const)("Users strip (%s)", (locale) => {
  beforeEach(() => {
    strip = USERS;
  });

  it("shows new accounts with a sparkline and change, then total, disabled and admins now", async () => {
    await open("users", locale);
    const figures = [...document.querySelectorAll<HTMLElement>('[data-slot="analytics-strip-figures"] [data-slot="strip-figure"]')];
    expect(figures.map((item) => item.dataset.figure)).toEqual(["newAccounts", "totalAccounts", "disabledAccounts", "admins"]);
    expect(figure("newAccounts").querySelector('[data-slot="accounts-sparkline"]')).not.toBeNull();
    expect(figure("newAccounts").querySelector('[data-slot="sales-summary-change"]')!.getAttribute("data-change")).toBe("up");
    expect(figure("totalAccounts").querySelector('[data-slot="strip-window"]')!.textContent).toBe(i18n().t("admin.strips.windows.now"));
    expect(figure("admins").querySelector('[data-slot="sales-summary-change"]')).toBeNull();
  });

  it("makes Disabled apply the disabled filter alone", async () => {
    await open("users", locale, "?q=sara&type=admin");
    expect(document.querySelectorAll('[data-slot="strip-figure-select"]')).toHaveLength(1);
    figure("disabledAccounts").querySelector<HTMLButtonElement>('[data-slot="strip-figure-select"]')!.click();
    await settle();
    const query = useRoute().query;
    expect(query.status).toBe("disabled");
    expect(query.q).toBeUndefined();
    expect(query.type).toBeUndefined();
  });

  it("keeps the strip above the search toolbar, and hides it on the empty state", async () => {
    await open("users", locale);
    const strip$ = $('[data-slot="analytics-strip"]')!;
    const toolbar = $('[role="search"]')!;
    expect(strip$.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    usersTotal = 0;
    useNuxtApp().$queryClient.clear();
    await open("users", locale);
    expect($('[data-slot="analytics-strip"]')).toBeNull();
  });

  it("offers Open report to the Customers report only with view-analytics", async () => {
    permissions = ["view-users", "view-analytics"];
    await open("users", locale);
    expect($<HTMLAnchorElement>('[data-slot="analytics-strip-report-link"]')!.getAttribute("href")).toContain("report=customers");
  });

  it("has no axe violations", async () => {
    await open("users", locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("the Insights fold on a phone", () => {
  it("is a closed disclosure whose state is remembered in this browser", async () => {
    await open("orders", "en");
    const toggle = $<HTMLButtonElement>('[data-slot="analytics-strip-toggle"]')!;
    expect(toggle.textContent).toContain("Insights");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect($('[data-slot="analytics-strip-body"]')!.className).toContain("max-md:hidden");
    toggle.click();
    await settle();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect($('[data-slot="analytics-strip-body"]')!.className).not.toContain("max-md:hidden");
    expect(toggle.getAttribute("aria-controls")).toBe($('[data-slot="analytics-strip-body"]')!.id);
    expect(localStorage.getItem("admin-insights-open")).toBe("1");
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    await open("orders", "en");
    expect($('[data-slot="analytics-strip-toggle"]')!.getAttribute("aria-expanded")).toBe("true");
  });
});
