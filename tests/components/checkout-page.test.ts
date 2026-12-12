import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusManager } from "@tanstack/vue-query";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, getQuery, readBody, setResponseStatus } from "h3";
import App from "~/app.vue";
import { useCartStore } from "~/stores/cart";
import type { CheckoutQuote, CheckoutQuoteRequest } from "~~/shared/schemas/checkout-quote";
import type { AddressResponse } from "~~/shared/schemas/address";
import type { CartLine } from "~~/shared/utils/cart";
import { discountAmount, priceOrder } from "~~/shared/utils/checkout-pricing";
import { axeViolations } from "./support/axe";

// The checkout page against a fake quote server (checkout spec "Checkout page"; matrix C3 and C4 as the page shows them).
const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateToMock);

const P1 = "0190a000-0000-7000-8000-0000000000a1";
const P2 = "0190a000-0000-7000-8000-0000000000a2";
const line = (perfumeId: string, sizeMl: number, quantity: number, unitPriceToman: number): CartLine => ({
  perfumeId,
  slug: `slug-${perfumeId.slice(-2)}`,
  name: { fa: `عطر ${perfumeId.slice(-2)}`, en: `Scent ${perfumeId.slice(-2)}` },
  image: { url: `https://m/${perfumeId.slice(-2)}.webp`, alt: { fa: "ع", en: "pic" }, width: 600, height: 800 },
  sizeMl,
  unitPriceToman,
  quantity,
});
const address = (id: string, overrides: Partial<AddressResponse> = {}): AddressResponse => ({
  id,
  label: null,
  province: "tehran",
  city: "Tehran",
  postalCode: "1234567890",
  addressText: `Street ${id.slice(-2)}`,
  recipientPhone: "+989350001122",
  isDefault: false,
  createdAt: "2026-10-20T10:00:00.000Z",
  ...overrides,
});
const A1 = "0190a000-0000-7000-8000-0000000000b1";
const A2 = "0190a000-0000-7000-8000-0000000000b2";

// --- the fake server -------------------------------------------------------------------------------
interface Server {
  prices: Record<string, number>;
  available: number;
  feeToman: number;
  thresholdToman: number;
  giftWrapFeeToman: number | null;
  gatewayLimits: { minToman: number; maxToman: number };
  codes: Record<string, { percentage: number; error?: { code: string; minSubtotalToman?: number } }>;
  /** The percentage of the Promotion that wins a line (`perfumeId:ml`), when one does. */
  promotions: Record<string, number>;
  failure: { status: number; code: string; current?: unknown; gatewayLimits?: { minToman: number; maxToman: number } } | null;
  failOnce: { status: number; code: string } | null;
  /** What `POST /api/v1/me/orders` answers: a refusal, or the order when null. */
  orderFailure: { status: number; code: string; current?: unknown } | null;
  /** The body of a successful placement; a paid order by default. */
  orderBody: Record<string, unknown> | null;
  orderDelayMs: number;
  addresses: AddressResponse[];
  account: { givenName: string | null; familyName: string | null; phone: string };
  loggedIn: boolean;
}
let server: Server;
let requests: CheckoutQuoteRequest[];
let orderRequests: (CheckoutQuoteRequest & { token: string })[];
let duringOrder: (() => void) | null;
const ORDER_ID = "0190a000-0000-7000-8000-0000000000dd";
let tokenCounter: number;

const fresh = (): Server => ({
  prices: { [`${P1}:50`]: 400_000, [`${P2}:30`]: 150_000 },
  available: 0,
  feeToman: 50_000,
  thresholdToman: 2_000_000,
  giftWrapFeeToman: 30_000,
  gatewayLimits: { minToman: 1_000, maxToman: 100_000_000 },
  promotions: {},
  codes: { HOUSE10: { percentage: 10 }, USEDUP: { percentage: 10, error: { code: "discount_used_up" } }, BIG: { percentage: 10, error: { code: "discount_below_minimum", minSubtotalToman: 9_000_000 } } },
  failure: null,
  failOnce: null,
  orderFailure: null,
  orderBody: null,
  orderDelayMs: 0,
  addresses: [address(A1, { isDefault: true, label: "Home" }), address(A2, { city: "Karaj" })],
  account: { givenName: "Sara", familyName: "Rad", phone: "+989121234567" },
  loggedIn: true,
});

function fakeQuote(body: CheckoutQuoteRequest): CheckoutQuote {
  const lines = body.lines.map((l) => {
    const list = server.prices[`${l.perfumeId}:${l.sizeMl}`]!;
    const percentage = server.promotions[`${l.perfumeId}:${l.sizeMl}`];
    const unit = percentage ? list - Math.floor((list * percentage) / 100) : list;
    return {
      perfumeId: l.perfumeId,
      sizeMl: l.sizeMl,
      quantity: l.quantity,
      unitPriceToman: unit,
      listUnitPriceToman: list,
      promotion: percentage ? { id: "0190a000-0000-7000-8000-0000000000c1", percentage, titleFa: "بهار", titleEn: "Spring" } : null,
      lineSubtotalToman: unit * l.quantity,
      priceChanged: unit !== l.lastSeenPriceToman,
      previousPriceToman: unit !== l.lastSeenPriceToman ? l.lastSeenPriceToman : null,
    };
  });
  const merchandise = lines.reduce((sum, l) => sum + l.lineSubtotalToman, 0);
  const listSubtotal = lines.reduce((sum, l) => sum + l.listUnitPriceToman * l.quantity, 0);
  // A code applies to the lines no Promotion priced.
  const eligible = lines.filter((l) => l.promotion === null);
  const qualifying = eligible.reduce((sum, l) => sum + l.lineSubtotalToman, 0);
  const rule = body.discountCode ? server.codes[body.discountCode.trim().toUpperCase()] : undefined;
  const discountError = body.discountCode ? (rule?.error ? { code: rule.error.code, ...(rule.error.minSubtotalToman ? { minSubtotalToman: rule.error.minSubtotalToman } : {}) } : !rule ? { code: "discount_invalid" } : eligible.length === 0 ? { code: "discount_no_eligible_items" } : null) : null;
  const discount = rule && !rule.error && eligible.length > 0
    ? { code: body.discountCode!.trim().toUpperCase(), percentage: rule.percentage, amountToman: discountAmount(qualifying, rule.percentage), qualifyingSubtotalToman: qualifying, appliedLineCount: eligible.length, lineCount: lines.length }
    : null;
  const priced = priceOrder(
    { merchandiseToman: merchandise, discountToman: discount?.amountToman ?? 0, deliveryFeeToman: server.feeToman, freeDeliveryThresholdToman: server.thresholdToman, giftWrapFeeToman: body.giftWrap ? server.giftWrapFeeToman : null, availableToman: server.available },
    server.gatewayLimits,
  );
  if (!priced.ok) throw createError({ statusCode: 422, statusMessage: "x", data: { code: priced.code, gatewayLimits: server.gatewayLimits } });
  const fieldErrors: Record<string, string[]> = {};
  if (!body.givenName.trim()) fieldErrors.givenName = ["required"];
  if (!body.familyName.trim()) fieldErrors.familyName = ["required"];
  if (!body.addressId) fieldErrors.addressId = ["required"];
  if (body.telephone && !/^[0-9۰-۹ ]+$/.test(body.telephone)) fieldErrors.telephone = ["invalid"];
  if (body.recipient && !body.recipient.givenName.trim()) fieldErrors["recipient.givenName"] = ["required"];
  const clean = Object.keys(fieldErrors).length === 0;
  tokenCounter += 1;
  return {
    lines,
    merchandiseToman: merchandise,
    listSubtotalToman: listSubtotal,
    promotionSavingsToman: listSubtotal - merchandise,
    discount,
    discountError: discountError as CheckoutQuote["discountError"],
    delivery: { feeToman: server.feeToman, thresholdToman: server.thresholdToman, chargeToman: priced.deliveryChargeToman, free: priced.freeDelivery },
    giftWrap: { feeToman: server.giftWrapFeeToman, selected: body.giftWrap },
    payableTotalToman: priced.payableTotalToman,
    walletContributionToman: priced.walletContributionToman,
    gatewayAmountToman: priced.gatewayAmountToman,
    gatewayLimits: server.gatewayLimits,
    token: clean ? `token-${tokenCounter}` : null,
    expiresAt: clean ? new Date(Date.now() + 300_000).toISOString() : null,
    fieldErrors,
  };
}

registerEndpoint("/api/v1/auth/session", () => (server.loggedIn ? { loggedIn: true, user: { givenName: "Sara", familyName: "Rad", isAdmin: false, permissions: [] } } : { loggedIn: false }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint("/api/v1/me/account", () => server.account);
registerEndpoint("/api/v1/me/addresses", () => ({ items: server.addresses }));
registerEndpoint("/api/v1/catalog/cart-check", (event) => ({
  lines: String(getQuery(event).lines)
    .split(",")
    .map((key) => {
      const [perfumeId, ml] = key.split(":") as [string, string];
      return { perfumeId, sizeMl: Number(ml), status: "ok", priceToman: server.prices[key] ?? 1 };
    }),
}));
registerEndpoint("/api/v1/me/checkout/quote", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as CheckoutQuoteRequest;
    requests.push(body);
    if (server.failOnce) {
      const failure = server.failOnce;
      server.failOnce = null;
      throw createError({ statusCode: failure.status, statusMessage: "x", data: { code: failure.code } });
    }
    if (server.failure) {
      throw createError({
        statusCode: server.failure.status,
        statusMessage: "x",
        data: {
          code: server.failure.code,
          ...(server.failure.current ? { current: server.failure.current } : {}),
          ...(server.failure.gatewayLimits ? { gatewayLimits: server.failure.gatewayLimits } : {}),
        },
      });
    }
    return fakeQuote(body);
  },
});

registerEndpoint("/api/v1/me/orders", {
  method: "POST",
  handler: async (event) => {
    orderRequests.push((await readBody(event)) as CheckoutQuoteRequest & { token: string });
    duringOrder?.();
    if (server.orderDelayMs) await new Promise((resolve) => setTimeout(resolve, server.orderDelayMs));
    if (server.orderFailure) throw createError({ statusCode: server.orderFailure.status, statusMessage: "x", data: { code: server.orderFailure.code, ...(server.orderFailure.current ? { current: server.orderFailure.current } : {}) } });
    setResponseStatus(event, 201);
    return server.orderBody ?? { orderId: ORDER_ID, orderNumber: 100001, status: "paid" };
  },
});

// --- helpers ---------------------------------------------------------------------------------------
let reducedMotion = false;
function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: (matches && query.includes("min-width: 1024px")) || (reducedMotion && query.includes("prefers-reduced-motion")), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async (ms = 80) => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openCheckout(lines: CartLine[] = [line(P1, 50, 2, 400_000)], locale: "fa" | "en" = "en") {
  setDesktop(true);
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const cart = useCartStore();
  cart.$reset();
  cart.lines = lines;
  cart.hydrated = true;
  const wrapper = await mountSuspended(App, { route: locale === "en" ? "/en/checkout" : "/checkout", attachTo: document.body });
  mounted.push(wrapper);
  await settle(120);
  return wrapper;
}
const $ = (selector: string) => document.body.querySelector<HTMLElement>(`[data-page='checkout'] ${selector}`);
const $$ = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(`[data-page='checkout'] ${selector}`)];
const text = (selector: string) => $(selector)?.textContent?.trim();
/** An animated amount's real value (its text rolls for 600 ms). */
const value = (selector: string) => $(selector)?.dataset.value;
const input = (selector: string) => $(selector) as HTMLInputElement;
async function type(selector: string, value: string) {
  const el = input(selector);
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await flushPromises();
}
const last = () => requests[requests.length - 1]!;

describe("checkout page", () => {
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    server = fresh();
    requests = [];
    orderRequests = [];
    duringOrder = null;
    tokenCounter = 0;
    navigateToMock.mockReset();
    reducedMotion = false;
  });
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("the cards", () => {
    it("prefills the names, shows the verified phone read-only and preselects the default address", async () => {
      await openCheckout();
      expect(input("#checkout-given-name").value).toBe("Sara");
      expect(input("#checkout-family-name").value).toBe("Rad");
      const phone = input("#checkout-phone");
      expect(phone.value).toBe("0912 123 4567");
      expect(phone.readOnly).toBe(true);
      expect($("[data-slot='checkout-details']")!.textContent).toContain("Order updates are texted to this number");
      expect($("[data-slot='checkout-details']")!.textContent).not.toMatch(/change/i);
      expect(input("#checkout-telephone").value).toBe("");
      const selected = $$("[data-slot='checkout-address']").map((row) => row.dataset.selected ?? null);
      expect(selected).toEqual(["true", null]);
      expect(text("[data-slot='checkout-address-title']")).toBe("Home");
      expect($("[data-slot='checkout-recipient']")).toBeNull();
    });

    it("nothing is preselected with several addresses and no default, and a choice is required", async () => {
      server.addresses = [address(A1), address(A2, { city: "Karaj" })];
      await openCheckout();
      expect($$("[data-slot='checkout-address'][data-selected]")).toHaveLength(0);
      expect(last().addressId).toBeNull();
      $("[data-slot='checkout-submit']")!.click();
      await settle();
      expect(text("[data-slot='checkout-address-error']")).toBe("Choose a delivery address.");
      expect(document.activeElement?.id).toBe("checkout-address-group");
    });

    it("selecting another address asks for a fresh quote at once", async () => {
      await openCheckout();
      const before = requests.length;
      ($$("[data-slot='checkout-address-radio']")[1] as HTMLInputElement).click();
      await settle(30);
      expect(requests.length).toBe(before + 1);
      expect(last().addressId).toBe(A2);
    });

    it("caps the saved addresses at 10 with the profile's message", async () => {
      server.addresses = Array.from({ length: 10 }, (_, n) => address(`0190a000-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`, { isDefault: n === 0 }));
      await openCheckout();
      expect($("[data-slot='checkout-address-add']")!.hasAttribute("disabled")).toBe(true);
      expect(text("[data-slot='checkout-address-limit']")).toBe("You can keep up to 10 saved addresses. Remove one to add another.");
    });

    it("Edit opens the shared address dialog; there is no Remove here", async () => {
      await openCheckout();
      expect($("[data-slot='checkout-address-remove']")).toBeNull();
      $("[data-slot='checkout-address-edit']")!.click();
      await settle();
      expect(document.body.querySelector("#address-form")).not.toBeNull();
    });

    it("sends to another person: the Recipient card appears with the address's phone, and the request carries the recipient", async () => {
      await openCheckout();
      expect(last().recipient).toBeNull();
      $("input[data-slot='checkout-send-other']")!.click();
      await settle();
      expect($("[data-slot='checkout-recipient']")).not.toBeNull();
      expect(input("#checkout-recipient-phone").value).toBe("0935 000 1122");
      await type("#checkout-recipient-given-name", "Mina");
      await type("#checkout-recipient-family-name", "Ahmadi");
      await settle(450);
      expect(last().recipient).toEqual({ givenName: "Mina", familyName: "Ahmadi", phone: "0935 000 1122" });
      $("input[data-slot='checkout-send-other']")!.click();
      await settle();
      expect($("[data-slot='checkout-recipient']")).toBeNull();
      expect(last().recipient).toBeNull();
    });

    it("shows delivery as a fee, or Free once merchandise reaches the threshold, with the hint", async () => {
      await openCheckout();
      expect(text("[data-slot='checkout-delivery-fee']")).toBe("50,000 Toman");
      expect(text("[data-slot='checkout-free-delivery-hint']")).toBe("Add 1,200,000 Toman more of merchandise for free delivery.");
      server.thresholdToman = 800_000;
      useNuxtApp().$queryClient.clear();
      mounted.splice(0).forEach((w) => w.unmount());
      document.body.innerHTML = "";
      await openCheckout();
      expect(text("[data-slot='checkout-delivery-fee']")).toBe("Free");
      expect(text("[data-slot='checkout-delivery-row']")).toBe("Free");
      expect(text("[data-slot='checkout-free-delivery-hint']")).toBe("Free delivery from 800,000 Toman.");
    });

    it("offers gift wrap with its fee only while the fee is set, and adds it to the quote when ticked", async () => {
      await openCheckout();
      expect(text("[data-slot='checkout-gift-wrap-fee']")).toBe("30,000 Toman");
      $("input[data-slot='checkout-gift-wrap']")!.click();
      await settle();
      expect(last().giftWrap).toBe(true);
      expect(text("[data-slot='checkout-giftwrap-row']")).toContain("30,000");
      expect(value("[data-slot='checkout-total']")).toBe("880000");
    });

    it("has no gift-wrap choice while its fee is unset", async () => {
      server.giftWrapFeeToman = null;
      await openCheckout();
      expect($("input[data-slot='checkout-gift-wrap']")).toBeNull();
    });
  });

  describe("the live quote", () => {
    it("asks for a quote with the cart's lines and the last price seen, and shows exactly its numbers", async () => {
      await openCheckout([line(P1, 50, 2, 400_000), line(P2, 30, 1, 150_000)]);
      expect(requests).toHaveLength(1);
      expect(last().lines).toEqual([
        { perfumeId: P1, sizeMl: 50, quantity: 2, lastSeenPriceToman: 400_000 },
        { perfumeId: P2, sizeMl: 30, quantity: 1, lastSeenPriceToman: 150_000 },
      ]);
      expect(last()).toMatchObject({ addressId: A1, givenName: "Sara", familyName: "Rad", telephone: null, recipient: null, discountCode: null, giftWrap: false, locale: "en" });
      expect(Object.keys(last())).not.toContain("totalToman");
      expect(text("[data-slot='checkout-merchandise']")).toBe("950,000");
      expect(text("[data-slot='checkout-delivery-row']")).toBe("50,000");
      expect(value("[data-slot='checkout-total']")).toBe("1000000");
      expect($$("[data-slot='checkout-line']").map((row) => row.textContent)).toEqual([expect.stringContaining("Scent a1"), expect.stringContaining("Scent a2")]);
      expect($$("[data-slot='checkout-line-subtotal']").map((el) => el.textContent)).toEqual(["800,000 Toman", "150,000 Toman"]);
    });

    it("re-quotes after a typing pause (debounced), not on every keystroke", async () => {
      await openCheckout();
      const before = requests.length;
      await type("#checkout-given-name", "S");
      await type("#checkout-given-name", "Sa");
      await type("#checkout-given-name", "Sam");
      expect(requests.length).toBe(before);
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(true);
      await settle(500);
      expect(requests.length).toBe(before + 1);
      expect(last().givenName).toBe("Sam");
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(false);
    });

    it("asks again when the window regains focus", async () => {
      await openCheckout();
      const before = requests.length;
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await settle(120);
      expect(requests.length).toBeGreaterThan(before);
    });

    it("lists lines whose price changed with old and new price, above the summary rows", async () => {
      server.prices[`${P1}:50`] = 450_000;
      await openCheckout([line(P1, 50, 1, 400_000)]);
      expect(text("[data-slot='checkout-price-changed']")).toContain("Prices changed since you added these items");
      expect(text("[data-slot='checkout-price-changed-row']")).toBe("Scent a1, 50 ml: 400,000 → 450,000 Toman");
      expect(text("[data-slot='checkout-merchandise']")).toBe("450,000");
      // The cart's stored price is not touched by looking.
      expect(useCartStore().lines[0]!.unitPriceToman).toBe(400_000);
    });

    it("never shows the list when no price changed", async () => {
      await openCheckout();
      expect($("[data-slot='checkout-price-changed']")).toBeNull();
    });
  });

  describe("field problems (C3)", () => {
    it("show under a field once it was left, from the quote's field errors, and not before", async () => {
      server.account = { givenName: null, familyName: null, phone: "+989121234567" };
      await openCheckout();
      expect($("[data-slot='text-field-error']")).toBeNull();
      input("#checkout-given-name").dispatchEvent(new Event("blur"));
      await settle(30);
      expect(text("#checkout-given-name ~ [data-slot='text-field-error'], [data-slot='text-field-error']")).toBe("Enter this field.");
      expect(input("#checkout-given-name").getAttribute("aria-invalid")).toBe("true");
      expect(document.getElementById("checkout-family-name")!.getAttribute("aria-invalid")).toBeNull();
    });

    it("Continue reveals every error and moves focus to the first invalid field", async () => {
      server.account = { givenName: null, familyName: null, phone: "+989121234567" };
      await openCheckout();
      $("[data-slot='checkout-submit']")!.click();
      await settle();
      expect($$("[data-slot='text-field-error']").length).toBe(2);
      expect(document.activeElement?.id).toBe("checkout-given-name");
    });
  });

  describe("the split and the limits (C4)", () => {
    it("shows what the wallet gives and what goes to the bank, and keeps Continue to payment", async () => {
      server.available = 300_000;
      await openCheckout();
      expect(text("[data-slot='checkout-wallet']")).toBe("−300,000");
      expect(value("[data-slot='checkout-bank']")).toBe("550000");
      expect(value("[data-slot='checkout-total']")).toBe("850000");
      expect(text("[data-slot='checkout-payment']")).toContain("Your wallet is used first.");
      expect(text("[data-slot='checkout-submit']")).toBe("Continue to payment");
    });

    it("says paid in full and offers Place order when the wallet covers everything", async () => {
      server.available = 5_000_000;
      await openCheckout();
      expect(text("[data-slot='checkout-paid-in-full']")).toBe("Paid in full from your wallet");
      expect($("[data-slot='checkout-bank']")).toBeNull();
      expect($("[data-slot='checkout-gateway-limits']")).toBeNull();
      expect(text("[data-slot='checkout-submit']")).toBe("Place order");
    });

    it("shows no wallet row without wallet funds and displays the active gateway limits", async () => {
      await openCheckout();
      expect($("[data-slot='checkout-wallet']")).toBeNull();
      expect(value("[data-slot='checkout-bank']")).toBe("850000");
      expect(text("[data-slot='checkout-gateway-limits']")).toBe("Bank payment limit: 1,000 to 100,000,000 Toman.");
    });

    it("shows the effective lowered ceiling in guidance and inline errors in both English LTR and Persian RTL", async () => {
      server.gatewayLimits = { minToman: 1_000, maxToman: 900_000 };
      await openCheckout([line(P1, 50, 2, 400_000)], "en");
      expect(text("[data-slot='checkout-gateway-limits']")).toBe("Bank payment limit: 1,000 to 900,000 Toman.");

      server.gatewayLimits = { minToman: 1_000, maxToman: 50_000 };
      await openCheckout([line(P1, 50, 2, 400_000)], "en");
      expect(text("[data-slot='checkout-too-large']")).toBe("Bank payments are limited to 50,000 Toman per order.");
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(true);

      server.gatewayLimits = { minToman: 1_000, maxToman: 900_000 };
      await openCheckout([line(P1, 50, 2, 400_000)], "fa");
      expect(text("[data-slot='checkout-gateway-limits']")).toBe("محدودهٔ پرداخت بانکی: از ۱٬۰۰۰ تا ۹۰۰٬۰۰۰ تومان.");

      server.gatewayLimits = { minToman: 1_000, maxToman: 50_000 };
      await openCheckout([line(P1, 50, 2, 400_000)], "fa");
      expect(text("[data-slot='checkout-too-large']")).toBe("پرداخت بانکی برای هر سفارش حداکثر ۵۰٬۰۰۰ تومان است.");
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(true);
    });

    it("shows the limit message and disables the button for a bank amount above 100,000,000", async () => {
      server.failure = { status: 422, code: "gateway_amount_too_large" };
      await openCheckout();
      expect(text("[data-slot='checkout-too-large']")).toBe("Bank payments are limited to 100,000,000 Toman per order.");
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(true);
    });

    it("says the order is too small with the minimum limit in English and Persian", async () => {
      server.failure = { status: 422, code: "order_amount_too_small", gatewayLimits: { minToman: 1_000, maxToman: 50_000 } };
      await openCheckout([line(P1, 50, 2, 400_000)], "en");
      expect(text("[data-slot='checkout-too-small']")).toBe("Bank payments require at least 1,000 Toman. Add more items.");
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(true);

      await openCheckout([line(P1, 50, 2, 400_000)], "fa");
      expect(text("[data-slot='checkout-too-small']")).toBe("پرداخت بانکی حداقل ۱٬۰۰۰ تومان است. کالای بیشتری اضافه کنید.");
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(true);
    });
  });

  describe("promotions", () => {
    const two = () => [line(P1, 50, 2, 400_000), line(P2, 30, 1, 150_000)];
    const onPromotion = () => {
      server.promotions = { [`${P1}:50`]: 25 };
    };

    it("shows the promoted-price row, the per-line label, the hint, and totals in order with Promotions and You saved", async () => {
      onPromotion();
      await openCheckout(two());
      const lines = $$("[data-slot='checkout-line']");
      expect(lines[0]!.querySelector("[data-slot='promoted-price']")).not.toBeNull();
      expect(lines[0]!.textContent).toContain("600,000 Toman");
      expect(lines[0]!.textContent).toContain("800,000 Toman");
      expect(lines[0]!.textContent).toContain("-25%");
      expect(text("[data-slot='checkout-line-promotion']")).toBe("Promotion applied · code not applicable");
      expect($$("[data-slot='checkout-line-promotion']")).toHaveLength(1);
      expect(lines[1]!.querySelector("[data-slot='promoted-price']")).toBeNull();
      expect(text("[data-slot='checkout-discount-hint']")).toBe("Items already on promotion are excluded from discount codes.");
      expect(text("[data-slot='checkout-merchandise']")).toBe("950,000");
      expect(text("[data-slot='checkout-promotions']")).toBe("−200,000");
      expect(text("[data-slot='checkout-saved']")).toBe("You saved 200,000 Toman");
      // Merchandise at list prices, Promotions, Delivery, then Total (no code or gift wrap here).
      const labels = $$("[data-slot='checkout-rows'] > div").slice(0, 4).map((row) => row.querySelector("span")?.textContent?.trim());
      expect(labels).toEqual(["Merchandise", "Promotions", "Delivery", "Total"]);
    });

    it("hides the hint, the label, the Promotions row and You saved when nothing is promoted", async () => {
      await openCheckout(two());
      expect($("[data-slot='checkout-discount-hint']")).toBeNull();
      expect($("[data-slot='checkout-line-promotion']")).toBeNull();
      expect($("[data-slot='checkout-promotions-row']")).toBeNull();
      expect($("[data-slot='checkout-saved']")).toBeNull();
    });

    it("counts lines, not bottles, and names the qualifying subtotal once a code applies to the non-promoted lines", async () => {
      onPromotion();
      await openCheckout(two());
      await type("#checkout-discount-input", "house10");
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle();
      expect(text("[data-slot='checkout-discount-percent']")).toBe("10% off");
      expect(text("[data-slot='checkout-discount-applied']")).toBe("Applied to 1 of 2 products · On a subtotal of 150,000 Toman");
      expect(text("[data-slot='checkout-discount-row']")).toContain("−15,000");
      expect(text("[data-slot='checkout-saved']")).toBe("You saved 215,000 Toman");
      // The hint stays while a line is promoted.
      expect($("[data-slot='checkout-discount-hint']")).not.toBeNull();
    });

    it("says why a code can't be used when every line is promoted", async () => {
      server.promotions = { [`${P1}:50`]: 25, [`${P2}:30`]: 10 };
      await openCheckout(two());
      await type("#checkout-discount-input", "house10");
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle();
      expect(text("[data-slot='checkout-discount-error']")).toBe("This code can't be used: every item in your cart is already on promotion.");
      expect($("[data-slot='checkout-discount-row']")).toBeNull();
    });

    it("lists a price change that a Promotion caused, in both directions", async () => {
      onPromotion();
      await openCheckout(two());
      expect(text("[data-slot='checkout-price-changed']")).toContain("Prices changed since you added these items");
      expect($$("[data-slot='checkout-price-changed-row']")).toHaveLength(1);
    });

    it("does not rewrite the cart's stored unit price from a quote", async () => {
      onPromotion();
      await openCheckout(two());
      expect(useCartStore().lines[0]!.unitPriceToman).toBe(400_000);
    });
  });

  describe("the discount code", () => {
    it("Apply asks at once; a valid code becomes a chip with Remove, a Discount row and the new total", async () => {
      await openCheckout();
      await type("#checkout-discount-input", "house10");
      expect(last().discountCode).toBeNull();
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle();
      expect(last().discountCode).toBe("house10");
      expect(text("[data-slot='checkout-discount-chip']")).toContain("HOUSE10");
      expect(text("[data-slot='checkout-discount-percent']")).toBe("10% off");
      expect(text("[data-slot='checkout-discount-applied']")).toContain("Applied to 1 of 1 products");
      expect(text("[data-slot='checkout-discount-row']")).toContain("−80,000");
      expect(value("[data-slot='checkout-total']")).toBe("770000");
      expect($("#checkout-discount-input")).toBeNull();
      expect(text("[data-slot='checkout-live']")).toBe("Discount applied. Your total is now 770,000 Toman.");
    });

    it("Remove (×) drops the discount and asks again without the code", async () => {
      await openCheckout();
      await type("#checkout-discount-input", "HOUSE10");
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle();
      $("[data-slot='checkout-discount-remove']")!.click();
      await settle();
      expect(last().discountCode).toBeNull();
      expect($("[data-slot='checkout-discount-row']")).toBeNull();
      expect(value("[data-slot='checkout-total']")).toBe("850000");
      expect(input("#checkout-discount-input").value).toBe("");
    });

    it.each([
      ["NOPE", "This code isn't valid."],
      ["USEDUP", "This code has been used up."],
      ["BIG", "This code needs at least 9,000,000 Toman of merchandise."],
    ])("a rejected code (%s) shows its reason inline, announces it and leaves the total unchanged", async (code, message) => {
      await openCheckout();
      await type("#checkout-discount-input", code);
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle();
      expect(text("[data-slot='checkout-discount-error']")).toBe(message);
      expect(input("#checkout-discount-input").getAttribute("aria-invalid")).toBe("true");
      expect(input("#checkout-discount-input").value).toBe(code);
      expect(value("[data-slot='checkout-total']")).toBe("850000");
      expect($("[data-slot='checkout-discount-row']")).toBeNull();
      expect(text("[data-slot='checkout-live']")).toBe(message);
    });

    it("editing a rejected code clears the reason and asks without it", async () => {
      await openCheckout();
      await type("#checkout-discount-input", "NOPE");
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle();
      await type("#checkout-discount-input", "NOP");
      await settle(30);
      expect($("[data-slot='checkout-discount-error']")).toBeNull();
      expect(last().discountCode).toBeNull();
    });

    it("Apply is unavailable for a blank code", async () => {
      await openCheckout();
      expect($("[data-slot='checkout-discount-apply']")!.hasAttribute("disabled")).toBe(true);
    });
  });

  describe("placing the order", () => {
    const press = async () => {
      $("[data-slot='checkout-summary'] [data-slot='checkout-submit']")!.click();
      await settle(60);
    };
    const withWallet = () => {
      server.available = 5_000_000;
    };

    it("sends the quote's token with the inputs it was asked for, and no price or total", async () => {
      withWallet();
      await openCheckout();
      const quoted = last();
      await press();
      expect(orderRequests).toHaveLength(1);
      expect(orderRequests[0]).toEqual({ ...quoted, token: "token-1" });
      expect(Object.keys(orderRequests[0]!)).not.toContain("payableTotalToman");
    });

    it("on success removes exactly the ordered lines, leaves later ones, and goes to the result page", async () => {
      withWallet();
      await openCheckout([line(P1, 50, 2, 400_000), line(P2, 30, 1, 150_000)]);
      const lateLine = line("0190a000-0000-7000-8000-0000000000a3", 10, 1, 90_000);
      duringOrder = () => {
        useCartStore().lines.push(lateLine);
      };
      await press();
      expect(useCartStore().lines.map((l) => l.perfumeId)).toEqual([lateLine.perfumeId]);
      expect(navigateToMock).toHaveBeenCalledWith(`/en/checkout/result/${ORDER_ID}`);
    });

    it("shows a busy button and ignores a second press while the order is being placed", async () => {
      withWallet();
      server.orderDelayMs = 150;
      await openCheckout();
      const button = $("[data-slot='checkout-summary'] [data-slot='checkout-submit']")!;
      button.click();
      await settle(20);
      expect(button.getAttribute("aria-busy")).toBe("true");
      expect(button.hasAttribute("disabled")).toBe(true);
      button.click();
      await settle(300);
      expect(orderRequests).toHaveLength(1);
    });

    it("does not call the server while a field still needs fixing", async () => {
      withWallet();
      server.account = { givenName: null, familyName: null, phone: "+989121234567" };
      await openCheckout();
      await press();
      expect(orderRequests).toHaveLength(0);
      expect(document.activeElement?.id).toBe("checkout-given-name");
    });

    describe("owing the bank", () => {
      it("sends the browser to the gateway's page, with the ordered lines already out of the cart", async () => {
        await openCheckout([line(P1, 50, 2, 400_000)]);
        server.orderBody = { orderId: ORDER_ID, orderNumber: 100001, status: "pending_payment", redirectUrl: "/dev/mock-gateway/MOCK-000001-abc" };
        await press();
        expect(navigateToMock).toHaveBeenCalledWith("/dev/mock-gateway/MOCK-000001-abc", { external: true });
        expect(useCartStore().lines).toHaveLength(0);
      });

      it("goes to the result page when the payment could not start, so the shopper can try again from there", async () => {
        await openCheckout();
        server.orderBody = { orderId: ORDER_ID, orderNumber: 100001, status: "pending_payment", paymentStartFailed: true };
        await press();
        expect(navigateToMock).toHaveBeenCalledWith(`/en/checkout/result/${ORDER_ID}`);
        expect(useCartStore().lines).toHaveLength(0);
      });

      it("goes to the result page for the replay of an order that is still waiting", async () => {
        await openCheckout();
        server.orderBody = { orderId: ORDER_ID, orderNumber: 100001, status: "pending_payment" };
        await press();
        expect(navigateToMock).toHaveBeenCalledWith(`/en/checkout/result/${ORDER_ID}`);
      });
    });

    describe("a refused press (C5, C6)", () => {
      const fresh = (overrides: Partial<CheckoutQuote> = {}): CheckoutQuote => ({ ...fakeQuote(requests.length ? last() : ({} as CheckoutQuoteRequest)), ...overrides });

      it("swaps in the fresh numbers with 'Your total changed', changes nothing in the cart and never resubmits", async () => {
        withWallet();
        await openCheckout([line(P1, 50, 2, 400_000)]);
        server.prices[`${P1}:50`] = 450_000;
        const freshQuote = fresh();
        server.orderFailure = { status: 409, code: "quote_stale", current: freshQuote };
        await press();
        expect(text("[data-slot='checkout-notice']")).toBe("Your total changed to 950,000 Toman. Check it and press again.");
        expect(value("[data-slot='checkout-total']")).toBe("950000");
        expect(text("[data-slot='checkout-submit']")).toBe("Place order");
        expect(useCartStore().lines).toHaveLength(1);
        expect(navigateToMock).not.toHaveBeenCalled();
        await settle(300);
        expect(orderRequests).toHaveLength(1);
        // The fresh token is the one the next press uses.
        server.orderFailure = null;
        await press();
        expect(orderRequests).toHaveLength(2);
        expect(orderRequests[1]!.token).toBe(freshQuote.token);
        expect(navigateToMock).toHaveBeenCalled();
      });

      it("says the price check timed out, with the unchanged total, for an expired token", async () => {
        withWallet();
        await openCheckout();
        server.orderFailure = { status: 409, code: "quote_expired", current: fresh() };
        await press();
        expect(text("[data-slot='checkout-notice']")).toBe("The price check timed out. Your total is still 850,000 Toman. Press again.");
        expect(value("[data-slot='checkout-total']")).toBe("850000");
      });

      it("says the wallet balance changed, with the new bank amount, when only the split moved", async () => {
        server.available = 850_000;
        await openCheckout();
        server.available = 500_000;
        server.orderFailure = { status: 409, code: "quote_stale", current: fresh() };
        await press();
        expect(text("[data-slot='checkout-notice']")).toBe("Your wallet balance changed, so the amount to pay at the bank is now 350,000 Toman. Check it and press again.");
        expect(value("[data-slot='checkout-bank']")).toBe("350000");
        expect(text("[data-slot='checkout-wallet']")).toBe("−500,000");
        expect(text("[data-slot='checkout-submit']")).toBe("Continue to payment");
      });

      it("clears the notice when the shopper changes an input", async () => {
        withWallet();
        await openCheckout();
        server.orderFailure = { status: 409, code: "quote_expired", current: fresh() };
        await press();
        expect($("[data-slot='checkout-notice']")).not.toBeNull();
        await type("#checkout-given-name", "Sam");
        await settle(450);
        expect($("[data-slot='checkout-notice']")).toBeNull();
      });
    });

    describe("other refusals leave the cart unchanged", () => {
      it.each([
        [409, "order_open_limit", "You already have 3 orders waiting for payment. Pay or cancel one first."],
        [429, "order_rate_limited", "You've placed too many orders in the last hour. Try again a little later."],
        [500, "internal_error", "We couldn't place your order. Nothing was charged. Press again to retry."],
      ])("%s %s shows its message", async (status, code, message) => {
        withWallet();
        await openCheckout();
        server.orderFailure = { status, code };
        await press();
        expect(text("[data-slot='checkout-submit-error']")).toBe(message);
        expect(useCartStore().lines).toHaveLength(1);
        expect(navigateToMock).not.toHaveBeenCalled();
        // The button works again.
        expect($("[data-slot='checkout-summary'] [data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(false);
      });

      it("sends the shopper to the cart when the order names an unpurchasable line", async () => {
        withWallet();
        await openCheckout();
        server.orderFailure = { status: 409, code: "cart_line_unavailable", current: { lines: [] } };
        await press();
        expect(navigateToMock).toHaveBeenCalledWith("/en/cart", { replace: true });
        expect(useCartStore().lines).toHaveLength(1);
      });
    });
  });

  describe("states", () => {
    it("shows the closed-checkout notice and a disabled submit", async () => {
      server.failure = { status: 409, code: "checkout_unavailable" };
      await openCheckout();
      expect(text("[data-slot='checkout-closed']")).toBe("Ordering is temporarily unavailable. Your cart is saved.");
      expect($("[data-slot='checkout-submit']")!.hasAttribute("disabled")).toBe(true);
    });

    it("shows an inline error with Retry for a server failure, and Retry asks again", async () => {
      server.failOnce = { status: 500, code: "internal_error" };
      await openCheckout();
      expect(text("[data-slot='checkout-error']")).toContain("We couldn't update your total.");
      const before = requests.length;
      $("[data-slot='checkout-retry']")!.click();
      await settle();
      expect(requests.length).toBeGreaterThan(before);
      expect($("[data-slot='checkout-error']")).toBeNull();
      expect(value("[data-slot='checkout-total']")).toBe("850000");
    });

    it("sends an empty cart to the cart page", async () => {
      await openCheckout([]);
      expect(navigateToMock).toHaveBeenCalledWith("/en/cart", { replace: true });
      expect(requests).toHaveLength(0);
    });

    it("sends the shopper to the cart when the server names an unpurchasable line", async () => {
      server.failure = { status: 409, code: "cart_line_unavailable", current: { lines: [{ perfumeId: P1, sizeMl: 50, status: "archived" }] } };
      await openCheckout();
      expect(navigateToMock).toHaveBeenCalledWith("/en/cart", { replace: true });
    });

    it("has a Cart back link, a sticky bar with the total and the same submit rules, and no active header item", async () => {
      await openCheckout();
      expect($("[data-slot='checkout-back']")!.getAttribute("href")).toBe("/en/cart");
      expect(text("[data-slot='checkout-bar-total']")).toBe("850,000 Toman");
      expect($("[data-slot='checkout-sticky-bar'] [data-slot='checkout-submit']")).not.toBeNull();
      expect(document.body.querySelector("header [aria-current='page']")).toBeNull();
    });
  });

  describe("motion", () => {
    it("pops the chip in on a valid code, and shakes the field on a rejected one", async () => {
      await openCheckout();
      await type("#checkout-discount-input", "NOPE");
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle(30);
      expect($("[data-slot='checkout-discount-field']")!.dataset.shaking).toBe("true");
      await type("#checkout-discount-input", "HOUSE10");
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle(30);
      expect($("[data-slot='checkout-discount-chip']")!.dataset.popped).toBe("true");
      expect($("[data-slot='checkout-total-row']")!.dataset.flash).toBe("true");
    });

    it("uses colour rings instead of movement under reduced motion", async () => {
      reducedMotion = true;
      await openCheckout();
      await type("#checkout-discount-input", "HOUSE10");
      $("[data-slot='checkout-discount-apply']")!.click();
      await settle(30);
      const chip = $("[data-slot='checkout-discount-chip']")!;
      expect(chip.dataset.popped).toBeUndefined();
      expect(chip.className).toContain("ring-2");
      expect($("[data-slot='checkout-total-row']")!.dataset.flash).toBeUndefined();
      expect($("[data-slot='checkout-total-row']")!.className).toContain("ring-2");
      expect(value("[data-slot='checkout-total']")).toBe("770000");
    });
  });

  describe("persian", () => {
    it("renders Persian digits and Toman, and the read-only phone in local form", async () => {
      await openCheckout([line(P1, 50, 2, 400_000)], "fa");
      expect(text("[data-slot='checkout-total']")).toBe("۸۵۰٬۰۰۰");
      expect(text("[data-slot='checkout-line-subtotal']")).toBe("۸۰۰٬۰۰۰ تومان");
      expect(input("#checkout-phone").value).toBe("۰۹۱۲ ۱۲۳ ۴۵۶۷");
      expect(text("[data-slot='checkout-submit']")).toBe("ادامه و پرداخت");
      expect(last().locale).toBe("fa");
    });
  });

  describe("accessibility", () => {
    for (const locale of ["en", "fa"] as const) {
      it(`has no axe violations (${locale}), with the recipient card and a rejected code showing`, async () => {
        await openCheckout([line(P1, 50, 2, 400_000)], locale);
        $("input[data-slot='checkout-send-other']")!.click();
        await type("#checkout-discount-input", "NOPE");
        $("[data-slot='checkout-discount-apply']")!.click();
        await settle();
        expect(await axeViolations(document.body)).toEqual([]);
      });
    }
  });
});
