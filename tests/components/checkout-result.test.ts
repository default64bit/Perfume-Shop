import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import App from "~/app.vue";
import type { PaymentOutcomeResponse } from "~~/shared/schemas/payment-outcome";
import { axeViolations } from "./support/axe";

// The result page's status card (checkout spec "Callback, settlement and the result page"; "Pop + draw").
const ID = "0190a000-0000-7000-8000-0000000000dd";
let outcome: PaymentOutcomeResponse;
let failure: { status: number; code: string } | null;
let reads: number;

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: "Rad", isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint(`/api/v1/me/orders/${ID}/payment-outcome`, () => {
  reads += 1;
  if (failure) throw createError({ statusCode: failure.status, statusMessage: "x", data: { code: failure.code } });
  return outcome;
});

const paid = (overrides: Partial<PaymentOutcomeResponse> = {}): PaymentOutcomeResponse => ({
  outcome: "paid",
  orderNumber: 100007,
  deadlineAt: null,
  canContinue: false,
  canCancel: false,
  payableTotalToman: 850_000,
  walletToman: 850_000,
  items: [
    { perfumeNameFa: "عنبر", perfumeNameEn: "Amber", sizeMl: 50, quantity: 2, lineSubtotalToman: 800_000 },
    { perfumeNameFa: "ماه", perfumeNameEn: "Moon", sizeMl: 30, quantity: 1, lineSubtotalToman: 50_000 },
  ],
  ...overrides,
});

let reducedMotion = false;
function stubMedia() {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: (query.includes("min-width: 1024px")) || (reducedMotion && query.includes("prefers-reduced-motion")), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async (ms = 80) => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openResult(locale: "fa" | "en" = "en") {
  stubMedia();
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(App, { route: `${locale === "en" ? "/en" : ""}/checkout/result/${ID}`, attachTo: document.body });
  mounted.push(wrapper);
  await settle(120);
}
const $ = (selector: string) => document.body.querySelector<HTMLElement>(`[data-page='checkout-result'] ${selector}`);
const text = (selector: string) => $(selector)?.textContent?.trim();

describe("checkout result page", () => {
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    outcome = paid();
    failure = null;
    reads = 0;
    reducedMotion = false;
  });
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the paid card: icon, order tag, title, how it was paid, View order and Continue shopping", async () => {
    await openResult();
    expect($("[data-slot='checkout-result']")!.dataset.outcome).toBe("paid");
    expect(text("[data-slot='result-tag']")).toBe("Order 100007");
    expect(text("h1")).toBe("Order placed");
    expect(text("[data-slot='result-body']")).toBe("Paid in full from your wallet.");
    expect($("[data-slot='result-view-order']")!.getAttribute("href")).toBe(`/en/profile/orders/${ID}`);
    expect($("[data-slot='result-continue']")!.getAttribute("href")).toBe("/en/shop");
    expect(document.head.innerHTML).toContain("noindex");
    expect(reads).toBe(1);
  });

  it("folds the items and the total into an 'Items · total' disclosure", async () => {
    await openResult();
    expect(text("[data-slot='result-items'] summary")).toBe("Items · 850,000 Toman");
    expect(($("[data-slot='result-items']") as HTMLDetailsElement).open).toBe(false);
    expect(document.body.querySelectorAll("[data-slot='result-item']")).toHaveLength(2);
    expect(text("[data-slot='result-item']")).toContain("Amber, 50 ml × 2");
    expect(text("[data-slot='result-item']")).toContain("800,000 Toman");
  });

  it("says what was paid where when the bank paid part", async () => {
    outcome = paid({ walletToman: 300_000 });
    await openResult();
    expect(text("[data-slot='result-body']")).toBe("Paid 300,000 Toman from your wallet and 550,000 Toman at the bank.");
  });

  it("pops the circle and draws the tick, announcing 'Order placed' politely", async () => {
    await openResult();
    expect($("[data-slot='result-icon']")!.dataset.animate).toBe("true");
    expect($("[data-slot='result-tick']")!.dataset.draw).toBe("true");
    expect(text("[data-slot='result-live']")).toBe("Order placed");
    expect($("[data-slot='result-live']")!.getAttribute("aria-live")).toBe("polite");
  });

  it("under reduced motion the tick appears drawn, with no animation, and 'Order placed' is still announced", async () => {
    reducedMotion = true;
    await openResult();
    expect($("[data-slot='result-icon']")!.dataset.animate).toBeUndefined();
    expect($("[data-slot='result-tick']")!.dataset.draw).toBeUndefined();
    expect(text("[data-slot='result-live']")).toBe("Order placed");
  });

  it("a waiting order shows the checking card with Refresh, which reads again; nothing polls", async () => {
    outcome = paid({ outcome: "pending" });
    await openResult();
    expect(text("h1")).toBe("Checking your payment...");
    expect($("[data-slot='result-tick']")).toBeNull();
    $("[data-slot='result-refresh']")!.click();
    await settle();
    expect(reads).toBe(2);
    await settle(400);
    expect(reads).toBe(2);
  });

  it("an order that ended shows that it is no longer payable, without the tick", async () => {
    outcome = paid({ outcome: "ended" });
    await openResult();
    expect(text("h1")).toBe("This order is no longer payable");
    expect($("[data-slot='result-tick']")).toBeNull();
    expect($("[data-slot='result-continue']")).not.toBeNull();
  });

  it("another shopper's or an unknown order is 'Order not found'", async () => {
    failure = { status: 404, code: "order_not_found" };
    await openResult();
    expect(text("[data-slot='result-not-found'] h1")).toBe("Order not found");
    expect($("[data-slot='checkout-result']")).toBeNull();
  });

  it("a failed read shows a Retry that reads again", async () => {
    failure = { status: 500, code: "internal_error" };
    await openResult();
    expect($("[data-slot='profile-error']")).not.toBeNull();
    failure = null;
    $("[data-slot='profile-retry']")!.click();
    await settle();
    expect($("[data-slot='checkout-result']")).not.toBeNull();
  });

  it("renders Persian digits and copy in fa", async () => {
    await openResult("fa");
    expect(text("[data-slot='result-tag']")).toBe("سفارش ۱۰۰۰۰۷");
    expect(text("h1")).toBe("سفارش ثبت شد");
    expect(text("[data-slot='result-items'] summary")).toBe("کالاها · ۸۵۰٬۰۰۰ تومان");
    expect($("[data-slot='result-view-order']")!.getAttribute("href")).toBe(`/profile/orders/${ID}`);
  });

  for (const locale of ["en", "fa"] as const) {
    it(`has no axe violations (${locale})`, async () => {
      await openResult(locale);
      ($("[data-slot='result-items']") as HTMLDetailsElement).open = true;
      expect(await axeViolations(document.body)).toEqual([]);
    });
  }
});
