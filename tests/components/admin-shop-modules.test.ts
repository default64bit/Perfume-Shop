import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DashboardPage from "~/pages/admin/index.vue";
import type { Cancellations, Customers, DashboardPreferences, DiscountsPromotions, NewAccounts, ReviewsModule, TopPerfumes, WalletModule } from "~~/shared/schemas/admin-dashboard";
import { axeViolations } from "./support/axe";

// Top perfumes, Customers, New accounts, Cancellations, Wallet, Discounts & promotions and Reviews (admin-dashboard
// spec "Modules", "Module states"), in Persian and English.
type Fixture<T> = T | "fail";
const window = { from: "2026-10-03T20:30:00.000Z", to: "2026-11-02T10:30:00.000Z" };
const common = { range: "last-30-days" as const, window, previous: window, includesToday: true };
const KEYS = ["top-perfumes", "customers", "new-accounts", "cancellations", "wallet", "discounts-promotions", "reviews"] as const;

const DATA = {
  "top-perfumes": {
    ...common,
    perfumes: [
      { perfumeId: "p1", name: { fa: "عطر یک", en: "Perfume One" }, archived: false, bottles: 12, netSalesToman: 4_800_000 },
      { perfumeId: "p2", name: { fa: null, en: "Only English" }, archived: true, bottles: 7, netSalesToman: 2_100_000 },
    ],
  } satisfies TopPerfumes,
  customers: { ...common, newCustomers: { current: 8, previous: 4 }, returningRate: { current: 37.5, previous: 40 } } satisfies Customers,
  "new-accounts": {
    ...common,
    newAccounts: { current: 5, previous: 5 },
    totalAccounts: 1234,
    sparkline: [0, 1, 0, 2, 0, 1, 1].map((count, i) => ({ day: `2026-10-${27 + i}`, count })),
  } satisfies NewAccounts,
  cancellations: { ...common, requests: { current: 6, previous: 3 }, topReason: { reason: "changed_mind", count: 4 }, cancelledAfterPaymentRate: { current: 5.5, previous: 2 } } satisfies Cancellations,
  wallet: { ...common, owedToman: 9_000_000, heldToman: 1_500_000, topUps: { current: 3_000_000, previous: 2_000_000 }, spent: { current: 800_000, previous: 800_000 } } satisfies WalletModule,
  "discounts-promotions": {
    ...common,
    discountGiven: { current: 450_000, previous: 600_000 },
    promotionSavings: { current: 120_000, previous: 0 },
    topCodes: [
      { code: "SPRING", redemptions: 9 },
      { code: "EID", redemptions: 1 },
    ],
  } satisfies DiscountsPromotions,
  reviews: {
    ...common,
    average: 4.3,
    count: 12,
    lowRankings: [
      { id: "11111111-1111-4111-8111-111111111111", ranking: 1, perfumeId: "p1", perfumeName: { fa: "عطر یک", en: "Perfume One" }, verifiedAt: "2026-10-30T09:00:00.000Z" },
      { id: "22222222-2222-4222-8222-222222222222", ranking: 2, perfumeId: "p2", perfumeName: { fa: null, en: "Only English" }, verifiedAt: "2026-10-29T09:00:00.000Z" },
    ],
  } satisfies ReviewsModule,
};
let current: { [K in keyof typeof DATA]: Fixture<(typeof DATA)[K]> };
let permissions: string[];
const ALL = ["view-orders", "view-users", "review-cancellation-requests", "view-wallet-transactions", "view-wallets", "manage-discounts", "moderate-reviews", "view-products"];

const PREFERENCES: DashboardPreferences = {
  modules: KEYS.map((key) => ({ key, width: "half" as const, fill: false })),
  isDefault: false,
  ranges: Object.fromEntries(KEYS.map((key) => [key, "last-30-days"])),
  chartStyle: "soft",
  arrangementUpdatedAt: null,
  pickerModules: [...KEYS],
};

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint("/api/v1/admin/nav-counts", () => ({ inboxUnread: 0, newest: null }));
registerEndpoint("/api/v1/admin/account/dashboard", () => PREFERENCES);
for (const key of KEYS) {
  registerEndpoint(`/api/v1/admin/analytics/modules/${key}`, () => {
    const value = current[key];
    if (value === "fail") throw createError({ statusCode: 503, data: { code: "analytics_timeout" } });
    return value;
  });
}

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
const slot = (key: string, name: string) => card(key).querySelector<HTMLElement>(`[data-slot="${name}"]`);
const i18n = () => useNuxtApp().$i18n;

beforeEach(async () => {
  useNuxtApp().$queryClient.clear();
  permissions = ALL;
  current = { ...DATA };
  await refreshNuxtData();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe.each(["en", "fa"] as const)("Dashboard · shop modules (%s)", (locale) => {
  const digits = (text: string) => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : text);
  const path = (to: string) => (locale === "en" ? `/en${to}` : to);

  describe("Top perfumes", () => {
    it("ranks the perfumes with bottles and Toman, under the locale's name, and marks an archived one", async () => {
      await openDashboard(locale);
      const rows = [...card("top-perfumes").querySelectorAll<HTMLElement>('[data-slot="top-perfumes-row"]')];
      expect(rows).toHaveLength(2);
      expect(rows[0]!.textContent).toContain(locale === "en" ? "Perfume One" : "عطر یک");
      expect(rows[0]!.textContent).toContain(digits("12"));
      expect(rows[0]!.textContent).toContain(i18n().t("admin.orders.amount", { amount: locale === "fa" ? "۴٬۸۰۰٬۰۰۰" : "4,800,000" }));
      expect(rows[0]!.querySelector('[data-slot="top-perfumes-archived"]')).toBeNull();
      expect(rows[1]!.textContent).toContain("Only English"); // no Persian name: falls back to the other
      expect(rows[1]!.querySelector('[data-slot="top-perfumes-archived"]')!.textContent).toBe(i18n().t("admin.dashboard.topPerfumes.archived"));
    });

    it("links a row to the product only with view-products", async () => {
      await openDashboard(locale);
      expect(slot("top-perfumes", "top-perfumes-link")!.getAttribute("href")).toBe(path("/admin/products/p1"));
      mounted.splice(0).forEach((wrapper) => wrapper.unmount());
      document.body.innerHTML = "";
      permissions = ALL.filter((key) => key !== "view-products");
      useNuxtApp().$queryClient.clear();
      await refreshNuxtData();
      await openDashboard(locale);
      expect(slot("top-perfumes", "top-perfumes-link")).toBeNull();
      expect(card("top-perfumes").querySelectorAll('[data-slot="top-perfumes-row"]')).toHaveLength(2);
    });

    it("shows one line when nothing was sold", async () => {
      current = { ...DATA, "top-perfumes": { ...DATA["top-perfumes"], perfumes: [] } };
      await openDashboard(locale);
      expect(slot("top-perfumes", "top-perfumes-empty")!.textContent).toBe(i18n().t("admin.dashboard.topPerfumes.empty"));
      expect(card("top-perfumes").querySelector('[data-slot="top-perfumes-row"]')).toBeNull();
    });
  });

  describe("Customers", () => {
    it("shows new customers with their change and the returning rate in points", async () => {
      await openDashboard(locale);
      const figures = card("customers").querySelector('[data-slot="sales-summary-figure"]')!;
      expect(figures.querySelector('[data-slot="sales-summary-value"]')!.textContent).toBe(digits("8"));
      expect(figures.querySelector<HTMLElement>('[data-slot="sales-summary-change"]')!.dataset.change).toBe("up");
      expect(card("customers").querySelector('[data-slot="payment-rate-value"]')!.textContent).toBe(locale === "fa" ? "۳۷٫۵٪" : "37.5%");
      expect(card("customers").querySelector<HTMLElement>('[data-slot="payment-rate-change"]')!.dataset.change).toBe("down");
    });

    it("shows — and 'No buyers yet' without buyers, and 0 with — for the change without new customers", async () => {
      current = { ...DATA, customers: { ...DATA.customers, newCustomers: { current: 0, previous: 0 }, returningRate: { current: null, previous: null } } };
      await openDashboard(locale);
      expect(card("customers").querySelector('[data-slot="sales-summary-value"]')!.textContent).toBe(digits("0"));
      expect(card("customers").querySelector('[data-slot="sales-summary-change"]')!.textContent).toContain("—");
      expect(card("customers").querySelector('[data-slot="payment-rate-value"]')!.textContent).toBe("—");
      expect(slot("customers", "payment-rate-empty")!.textContent).toBe(i18n().t("admin.dashboard.customers.noBuyers"));
    });
  });

  describe("New accounts", () => {
    it("shows the count, a sparkline described in words and the total now", async () => {
      await openDashboard(locale);
      expect(card("new-accounts").querySelector('[data-slot="sales-summary-value"]')!.textContent).toBe(digits("5"));
      const spark = slot("new-accounts", "accounts-sparkline")!;
      expect(spark.getAttribute("role")).toBe("img");
      expect(spark.getAttribute("aria-label")).toBe(i18n().t("admin.dashboard.newAccounts.sparkline", { days: digits("7"), total: digits("5") }));
      expect(spark.querySelector("polyline")!.getAttribute("points")!.split(" ")).toHaveLength(7);
      expect(slot("new-accounts", "new-accounts-total")!.textContent).toContain(locale === "fa" ? "۱۲۳۴" : "1234");
      expect(slot("new-accounts", "new-accounts-link")!.getAttribute("href")).toBe(path("/admin/users"));
    });

    it("draws a flat line and shows 0 when no account was created", async () => {
      current = { ...DATA, "new-accounts": { ...DATA["new-accounts"], newAccounts: { current: 0, previous: 0 }, sparkline: DATA["new-accounts"].sparkline.map((entry) => ({ ...entry, count: 0 })) } };
      await openDashboard(locale);
      expect(card("new-accounts").querySelector('[data-slot="sales-summary-value"]')!.textContent).toBe(digits("0"));
      expect(slot("new-accounts", "accounts-sparkline")).not.toBeNull();
    });
  });

  describe("Cancellations", () => {
    it("shows the requests, the top reason by its label and the rate, where a rise is the worse way", async () => {
      await openDashboard(locale);
      expect(card("cancellations").querySelector('[data-slot="sales-summary-value"]')!.textContent).toBe(digits("6"));
      expect(card("cancellations").querySelector('[data-slot="sales-summary-change"]')!.className).toContain("text-destructive");
      expect(slot("cancellations", "cancellations-top-reason")!.textContent).toContain(i18n().t("profile.orders.dialog.cancellationForm.reasons.changedMind"));
      expect(card("cancellations").querySelector('[data-slot="payment-rate-value"]')!.textContent).toBe(locale === "fa" ? "۵٫۵٪" : "5.5%");
      expect(card("cancellations").querySelector('[data-slot="payment-rate-change"]')!.className).toContain("text-destructive");
      expect(slot("cancellations", "cancellations-link")!.getAttribute("href")).toBe(path("/admin/cancellation-requests"));
    });

    it("shows dashes and the no-data lines when there is nothing yet, never 0%", async () => {
      current = { ...DATA, cancellations: { ...DATA.cancellations, requests: { current: 0, previous: 0 }, topReason: null, cancelledAfterPaymentRate: { current: null, previous: null } } };
      await openDashboard(locale);
      expect(slot("cancellations", "cancellations-top-reason")!.textContent).toContain(i18n().t("admin.dashboard.cancellations.noRequests"));
      expect(card("cancellations").querySelector('[data-slot="payment-rate-value"]')!.textContent).toBe("—");
      expect(slot("cancellations", "payment-rate-empty")!.textContent).toBe(i18n().t("admin.dashboard.cancellations.noPaidOrders"));
    });
  });

  describe("Wallet", () => {
    it("shows money owed with the held part separately from the top-ups and spending", async () => {
      await openDashboard(locale);
      expect(slot("wallet", "wallet-owed")!.textContent).toContain(locale === "fa" ? "۹٬۰۰۰٬۰۰۰" : "9,000,000");
      expect(slot("wallet", "wallet-held")!.textContent).toContain(locale === "fa" ? "۱٬۵۰۰٬۰۰۰" : "1,500,000");
      const flows = [...card("wallet").querySelectorAll('[data-slot="wallet-flows"] [data-slot="sales-summary-figure"]')];
      expect(flows.map((flow) => flow.querySelector("dt")!.textContent)).toEqual([i18n().t("admin.dashboard.wallet.topUps"), i18n().t("admin.dashboard.wallet.spent")]);
      expect(flows[0]!.querySelector('[data-slot="sales-summary-value"]')!.textContent).toContain(locale === "fa" ? "۳٬۰۰۰٬۰۰۰" : "3,000,000");
    });

    it("links to Wallets only with view-wallets", async () => {
      await openDashboard(locale);
      expect(slot("wallet", "wallet-link")!.getAttribute("href")).toBe(path("/admin/wallets"));
      mounted.splice(0).forEach((wrapper) => wrapper.unmount());
      document.body.innerHTML = "";
      permissions = ALL.filter((key) => key !== "view-wallets");
      useNuxtApp().$queryClient.clear();
      await refreshNuxtData();
      await openDashboard(locale);
      expect(slot("wallet", "wallet-link")).toBeNull();
    });
  });

  describe("Discounts & promotions", () => {
    it("shows discount given, promotion savings and the top codes with their redemptions", async () => {
      await openDashboard(locale);
      const values = [...card("discounts-promotions").querySelectorAll('[data-slot="sales-summary-value"]')].map((el) => el.textContent);
      expect(values[0]).toContain(locale === "fa" ? "۴۵۰٬۰۰۰" : "450,000");
      expect(values[1]).toContain(locale === "fa" ? "۱۲۰٬۰۰۰" : "120,000");
      const codes = [...card("discounts-promotions").querySelectorAll('[data-slot="discounts-code"]')];
      expect(codes).toHaveLength(2);
      expect(codes[0]!.textContent).toContain("SPRING");
      expect(codes[0]!.textContent).toContain(digits("9"));
    });

    it("shows 0 and one line when no code was used", async () => {
      current = { ...DATA, "discounts-promotions": { ...DATA["discounts-promotions"], discountGiven: { current: 0, previous: 0 }, promotionSavings: { current: 0, previous: 0 }, topCodes: [] } };
      await openDashboard(locale);
      expect(slot("discounts-promotions", "discounts-empty")!.textContent).toBe(i18n().t("admin.dashboard.discounts.noCodes"));
      expect(card("discounts-promotions").querySelector('[data-slot="sales-summary-change"]')!.textContent).toContain("—");
    });
  });

  describe("Reviews", () => {
    it("shows the average with its count and the low rankings, each opening that review", async () => {
      await openDashboard(locale);
      expect(slot("reviews", "reviews-average-value")!.textContent).toBe(locale === "fa" ? "۴٫۳" : "4.3");
      expect(slot("reviews", "reviews-count")!.textContent).toContain(digits("12"));
      const rows = [...card("reviews").querySelectorAll<HTMLElement>('[data-slot="reviews-low"]')];
      expect(rows).toHaveLength(2);
      const href = rows[0]!.querySelector("a")!.getAttribute("href")!;
      expect(href).toContain("review=11111111-1111-4111-8111-111111111111");
      expect(href.startsWith(path("/admin/reviews"))).toBe(true);
    });

    it("shows — with 'No reviews yet' and 'No low rankings' without reviews", async () => {
      current = { ...DATA, reviews: { ...DATA.reviews, average: null, count: 0, lowRankings: [] } };
      await openDashboard(locale);
      expect(slot("reviews", "reviews-average-value")!.textContent).toBe("—");
      expect(slot("reviews", "reviews-count")!.textContent).toBe(i18n().t("admin.dashboard.reviews.noReviews"));
      expect(slot("reviews", "reviews-empty")!.textContent).toBe(i18n().t("admin.dashboard.reviews.noLow"));
    });
  });

  it("shows Couldn't load with Retry for the failing module only", async () => {
    current = { ...DATA, wallet: "fail" };
    await openDashboard(locale);
    expect(card("wallet").querySelector('[data-slot="dashboard-module-error"]')).not.toBeNull();
    expect(card("reviews").querySelector('[data-slot="dashboard-module-error"]')).toBeNull();
    current = { ...DATA };
    card("wallet").querySelector<HTMLButtonElement>('[data-slot="dashboard-module-retry"]')!.click();
    await settle();
    expect(slot("wallet", "wallet-owed")).not.toBeNull();
  });

  it("has no axe violations", async () => {
    await openDashboard(locale);
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
