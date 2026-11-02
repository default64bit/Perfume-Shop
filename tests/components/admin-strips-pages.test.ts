import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import type { StripKey } from "~~/shared/constants/analytics";
import type { Strip } from "~~/shared/schemas/admin-analytics";
import { axeViolations } from "./support/axe";

// The figures of the strips of the other nine pages (admin-analytics spec "Analytics strips on admin pages"), in English and Persian:
// the figure kinds (queue with its oldest age, rate, reason, average ranking, since-created / since-started windows), the record id
// sent with the request, Open report (none for Reviews), the clickable queue figures and axe.
let permissions: string[];
let requests: string[] = [];
let strips: Record<string, Strip>;

const STRIPS: Record<string, Strip> = {
  "cancellation-requests": {
    strip: "cancellation-requests",
    figures: [
      { key: "pending", kind: "count", window: "now", value: 3, previous: null, oldestAt: new Date(Date.now() - 3 * 86_400_000).toISOString() },
      { key: "requests", kind: "count", window: "last-30-days", value: 8, previous: 4 },
      { key: "topReason", kind: "reason", window: "last-30-days", value: null, previous: null, text: "changed_mind" },
      { key: "cancelledAfterPayment", kind: "percent", window: "last-30-days", value: 12.5, previous: 10 },
    ],
  },
  reviews: {
    strip: "reviews",
    figures: [
      { key: "pending", kind: "count", window: "now", value: 2, previous: null, oldestAt: null },
      { key: "averageRanking", kind: "ranking", window: "all-time", value: 3.5, previous: null, count: 2 },
      { key: "lowRankings", kind: "count", window: "last-30-days", value: 0, previous: 0 },
    ],
  },
  discount: {
    strip: "discount",
    figures: [
      { key: "redemptions", kind: "count", window: "since-created", value: 4, previous: null },
      { key: "sales", kind: "money", window: "since-created", value: 3_600_000, previous: null },
      { key: "discountGiven", kind: "money", window: "since-created", value: 400_000, previous: null },
    ],
  },
  wallets: {
    strip: "wallets",
    figures: [
      { key: "totalBalance", kind: "money", window: "now", value: 1_000_000, previous: null },
      { key: "totalOnHold", kind: "money", window: "now", value: 150_000, previous: null },
    ],
  },
  discounts: {
    strip: "discounts",
    figures: [
      { key: "discountGiven", kind: "money", window: "last-30-days", value: 100, previous: 0 },
      { key: "ordersWithCode", kind: "percent", window: "last-30-days", value: null, previous: null },
      { key: "promotionSavings", kind: "money", window: "last-30-days", value: 0, previous: 0 },
    ],
  },
};

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
for (const key of Object.keys(STRIPS)) {
  registerEndpoint(`/api/v1/admin/analytics/strips/${key}`, (event) => {
    requests.push(`${key}${event.node.req.url?.includes("id=") ? "?id" : ""}`);
    return strips[key];
  });
}

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 80));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function open(stripKey: StripKey, locale: "fa" | "en", props: Record<string, unknown> = {}) {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(AdminAnalyticsStrip, { attachTo: document.body, props: { stripKey, ...props }, route: locale === "en" ? "/en/admin" : "/admin" });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const figure = (key: string) => document.querySelector<HTMLElement>(`[data-slot="strip-figure"][data-figure="${key}"]`)!;
const text = (key: string) => figure(key).textContent!.replace(/\s+/g, " ");

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  strips = STRIPS;
  permissions = ["review-cancellation-requests", "moderate-reviews", "manage-discounts", "view-wallets"];
  requests = [];
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
});

describe("strip figures in English", () => {
  it("Cancellation requests: pending with the oldest age, requests with a change, the top reason in words and the rate", async () => {
    await open("cancellation-requests", "en", { selectable: ["pending"] });
    expect(text("pending")).toContain("Pending");
    expect(text("pending")).toContain("oldest 3 d");
    expect(text("pending")).toContain("Now");
    expect(text("requests")).toContain("+100%");
    expect(text("topReason")).toContain("Changed my mind");
    expect(text("cancelledAfterPayment")).toContain("12.5%");
    expect(document.querySelectorAll('[data-slot="strip-figure-select"]')).toHaveLength(1);
  });

  it("Reviews: shows the average ranking with its count, and no Open report even with view-analytics", async () => {
    permissions = [...permissions, "view-analytics"];
    await open("reviews", "en");
    expect(text("averageRanking")).toContain("3.5");
    expect(text("averageRanking")).toContain("from 2 reviews");
    expect(text("averageRanking")).toContain("All time");
    expect(text("pending")).not.toContain("oldest");
    expect(document.querySelector('[data-slot="analytics-strip-report-link"]')).toBeNull();
  });

  it("a figure over 'since the code was created' shows its value without a change", async () => {
    await open("discount", "en", { id: "d1" });
    expect(text("redemptions")).toContain("Since the code was created");
    expect(text("redemptions")).not.toMatch(/New|%/);
    expect(text("sales")).toContain("3,600,000");
    expect(requests).toContain("discount?id");
  });

  it("a rate with no denominator shows '—'", async () => {
    await open("discounts", "en");
    expect(figure("ordersWithCode").querySelector('[data-slot="strip-now-value"]')!.textContent).toBe("—");
  });

  it("offers Open report to the matching report with view-analytics and its key", async () => {
    permissions = ["view-wallets", "view-analytics", "view-wallet-transactions"];
    await open("wallets", "en");
    expect(document.querySelector<HTMLAnchorElement>('[data-slot="analytics-strip-report-link"]')!.getAttribute("href")).toContain("report=wallet");
  });

  it("passes axe", async () => {
    await open("cancellation-requests", "en", { selectable: ["pending"] });
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("strip figures in Persian", () => {
  it("shows Persian digits, the Persian reason and the oldest age", async () => {
    await open("cancellation-requests", "fa");
    expect(text("pending")).toContain("۳");
    expect(text("pending")).toContain("قدیمی‌ترین");
    expect(text("topReason")).not.toContain("changed_mind");
    expect(text("cancelledAfterPayment")).toContain("۱۲٫۵");
    expect(document.documentElement.dir).toBe("rtl");
  });

  it("shows the review count and passes axe", async () => {
    await open("reviews", "fa");
    expect(text("averageRanking")).toContain("۲ نظر");
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
