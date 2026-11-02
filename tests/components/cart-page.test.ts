import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import App from "~/app.vue";
import CartDropdownFooter from "~/components/shop/CartDropdownFooter.vue";
import { useCartStore } from "~/stores/cart";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import type { CartLine } from "~~/shared/utils/cart";
import { axeViolations } from "./support/axe";

const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateToMock);

// The cart page (checkout spec "Cart page"; matrix C1, C2) and the header dropdown footer, in LTR and RTL.
let loggedIn = true;
let settings: { checkoutAvailable: boolean; deliveryFeeToman: number | null; freeDeliveryThresholdToman: number | null; giftWrapFeeToman: number | null };
let statuses: Record<string, { status: string; priceToman: number | null }> = {};
let settingsFail = false;

registerEndpoint("/api/v1/auth/session", () => (loggedIn ? { loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } } : { loggedIn: false }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint("/api/v1/public/checkout-settings", (event) => {
  if (settingsFail) {
    event.node.res.statusCode = 500;
    return { code: "internal_error" };
  }
  return settings;
});
registerEndpoint("/api/v1/catalog/cart-check", (event) => ({
  lines: String(getQuery(event).lines)
    .split(",")
    .map((key) => {
      const [perfumeId, ml] = key.split(":") as [string, string];
      return { perfumeId, sizeMl: Number(ml), ...(statuses[key] ?? { status: "ok", priceToman: 100_000 }) };
    }),
}));

const line = (id: string, sizeMl: number, quantity: number, unitPriceToman = 100_000): CartLine => ({
  perfumeId: id,
  slug: `slug-${id}`,
  name: { fa: `عطر ${id}`, en: `Scent ${id}` },
  image: { url: `https://m/${id}.webp`, alt: { fa: "ع", en: "pic" }, width: 600, height: 800 },
  sizeMl,
  unitPriceToman,
  quantity,
});
function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches && query.includes("min-width: 1024px"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 80));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openCart(lines: CartLine[], locale: "fa" | "en" = "en") {
  setDesktop(true);
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const cart = useCartStore();
  cart.$reset();
  cart.lines = lines;
  cart.hydrated = true;
  const wrapper = await mountSuspended(App, { route: locale === "en" ? "/en/cart" : "/cart", attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const $ = (selector: string) => document.body.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(selector)];
const page = (selector: string) => $(`[data-page='cart'] ${selector}`);

describe("cart page", () => {
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    loggedIn = true;
    settings = { checkoutAvailable: true, deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 2_000_000, giftWrapFeeToman: null };
    statuses = {};
    settingsFail = false;
    useSignInDialogStore().$reset();
    navigateToMock.mockReset();
  });
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the Cart card with line rows and subtotals, and the Summary card with the estimate, the note and Checkout", async () => {
    await openCart([line("a", 10, 2, 180_000), line("b", 30, 1, 450_000)]);
    const rows = $$("[data-page='cart'] [data-slot='cart-card'] [data-slot='cart-line']");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Scent a");
    expect(rows[0]!.querySelector("[data-slot='cart-line-price']")!.textContent).toBe("100,000 Toman");
    expect(rows[0]!.querySelector("[data-slot='cart-line-subtotal']")!.textContent).toBe("200,000 Toman");
    expect(page("[data-slot='cart-summary'] [data-slot='cart-subtotal']")!.textContent).toBe("300,000 Toman");
    expect(page("[data-slot='cart-calculated-note']")!.textContent).toBe("Delivery and discounts are calculated at checkout");
    expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout']")!.hasAttribute("disabled")).toBe(false);
    expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout-reason']")).toBeNull();
    expect(document.head.innerHTML).toContain("noindex");
  });

  it("quantity controls change the cart: trash at 1, plus disabled at 5", async () => {
    await openCart([line("a", 10, 1)]);
    const cart = useCartStore();
    page("[data-slot='cart-increment']")!.click();
    await settle();
    expect(cart.lines[0]!.quantity).toBe(2);
    cart.commit([{ ...cart.lines[0]!, quantity: 5 }]);
    await settle();
    expect(page("[data-slot='cart-increment']")!.hasAttribute("disabled")).toBe(true);
    cart.commit([{ ...cart.lines[0]!, quantity: 1 }]);
    await settle();
    page("[data-slot='cart-decrement']")!.click();
    await settle();
    expect(cart.lines).toHaveLength(0);
    expect(page("[data-slot='cart-page-empty']")!.textContent).toContain("Browse the shop");
    expect($("[data-slot='cart-browse']")!.getAttribute("href")).toBe("/en/shop");
  });

  describe("unpurchasable lines (C1)", () => {
    it("dims archived, unavailable and disabled-size lines with their reason and Remove, leaves them out of the subtotal and blocks Checkout", async () => {
      statuses = { "arch:10": { status: "archived", priceToman: 100_000 }, "off:10": { status: "unavailable", priceToman: 100_000 }, "sz:10": { status: "size_disabled", priceToman: null } };
      await openCart([line("ok", 10, 1), line("arch", 10, 1), line("off", 10, 1), line("sz", 10, 1)]);
      const rows = $$("[data-page='cart'] [data-slot='cart-line']");
      expect(rows.map((r) => r.querySelector("[data-slot='cart-line-reason']")?.textContent ?? null)).toEqual([null, "No longer available", "Unavailable", "Size unavailable"]);
      expect(rows.slice(1).every((r) => r.getAttribute("data-purchasable") === "false" && r.querySelector("[data-slot='cart-remove']"))).toBe(true);
      expect(page("[data-slot='cart-summary'] [data-slot='cart-subtotal']")!.textContent).toBe("100,000 Toman");
      const checkout = page("[data-slot='cart-summary'] [data-slot='cart-checkout']")!;
      expect(checkout.hasAttribute("disabled")).toBe(true);
      expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout-reason']")!.textContent).toBe("Remove the unavailable items to continue");
      expect(checkout.getAttribute("aria-describedby")).toBe(page("[data-slot='cart-summary'] [data-slot='cart-checkout-reason']")!.id);
    });

    it("re-enables Checkout once every unpurchasable line is removed", async () => {
      statuses = { "arch:10": { status: "archived", priceToman: 100_000 } };
      await openCart([line("ok", 10, 1), line("arch", 10, 1)]);
      page("[data-slot='cart-remove']")!.click();
      await settle();
      expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout']")!.hasAttribute("disabled")).toBe(false);
    });

    it("shows 'Price changed' and the current price without rewriting the stored price", async () => {
      statuses = { "a:10": { status: "ok", priceToman: 150_000 } };
      await openCart([line("a", 10, 1, 120_000)]);
      expect(page("[data-slot='cart-price-changed']")!.textContent).toBe("Price changed");
      expect(page("[data-slot='cart-line-price']")!.textContent).toBe("150,000 Toman");
      expect(useCartStore().lines[0]!.unitPriceToman).toBe(120_000);
    });
  });

  describe("free-delivery hint", () => {
    it("says how much more to add below the threshold", async () => {
      await openCart([line("a", 10, 1, 100_000)]);
      expect(page("[data-slot='cart-free-delivery']")!.textContent!.trim()).toBe("Add 1,900,000 Toman more for free delivery");
    });

    it("states the threshold once the estimate reaches it", async () => {
      settings = { ...settings, freeDeliveryThresholdToman: 500_000 };
      await openCart([line("a", 10, 5, 100_000)]);
      expect(page("[data-slot='cart-free-delivery']")!.textContent!.trim()).toBe("Free delivery from 500,000 Toman");
    });
  });

  describe("delivery unconfigured (C2)", () => {
    it("blocks Checkout in the page and the dropdown, with no hint, and keeps the cart", async () => {
      settings = { checkoutAvailable: false, deliveryFeeToman: null, freeDeliveryThresholdToman: null, giftWrapFeeToman: null };
      await openCart([line("a", 10, 1)]);
      expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout']")!.hasAttribute("disabled")).toBe(true);
      expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout-reason']")!.textContent).toBe("Ordering is temporarily unavailable. Your cart is saved.");
      expect(page("[data-slot='cart-free-delivery']")).toBeNull();
      expect(useCartStore().lines).toHaveLength(1);
    });

    it("does not claim ordering is closed when the settings cannot be read", async () => {
      settingsFail = true;
      await openCart([line("a", 10, 1)]);
      expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout']")!.hasAttribute("disabled")).toBe(false);
      expect(page("[data-slot='cart-summary'] [data-slot='cart-checkout-reason']")).toBeNull();
      expect(page("[data-slot='cart-free-delivery']")).toBeNull();
    });
  });

  describe("pressing Checkout", () => {
    it("sends a signed-in shopper to /checkout with the cart untouched", async () => {
      await openCart([line("a", 10, 2)]);
      page("[data-slot='cart-summary'] [data-slot='cart-checkout']")!.click();
      await settle();
      expect(navigateToMock).toHaveBeenCalledWith("/en/checkout");
      expect(useSignInDialogStore().isOpen).toBe(false);
      expect(useCartStore().lines).toHaveLength(1);
    });

    it("opens the sign-in dialog with the checkout intent for a guest, without leaving or changing the cart", async () => {
      loggedIn = false;
      await openCart([line("a", 10, 2)]);
      page("[data-slot='cart-summary'] [data-slot='cart-checkout']")!.click();
      await settle();
      const dialog = useSignInDialogStore();
      expect(dialog.isOpen).toBe(true);
      expect(dialog.intent).toMatchObject({ kind: "checkout", returnPath: "/en/cart" });
      expect(navigateToMock).not.toHaveBeenCalled();
      expect(useCartStore().lines).toHaveLength(1);
    });
  });

  describe("states", () => {
    it("shows the Figma empty state with Browse the shop and no summary for an empty cart", async () => {
      await openCart([]);
      expect(page("[data-slot='cart-page-empty']")!.textContent).toContain("The cart is empty");
      expect(page("[data-slot='cart-summary']")).toBeNull();
      expect(page("[data-slot='cart-sticky-bar']")).toBeNull();
    });

    it("has a sticky bar with the subtotal and Checkout that follow the same gate", async () => {
      statuses = { "arch:10": { status: "archived", priceToman: 100_000 } };
      await openCart([line("ok", 10, 1), line("arch", 10, 1)]);
      expect(page("[data-slot='cart-bar-subtotal']")!.textContent).toBe("100,000 Toman");
      expect(page("[data-slot='cart-sticky-bar'] [data-slot='cart-checkout']")!.hasAttribute("disabled")).toBe(true);
      expect(page("[data-slot='cart-sticky-bar'] [data-slot='cart-checkout-reason']")!.textContent).toBe("Remove the unavailable items to continue");
    });
  });

  describe("accessibility", () => {
    for (const locale of ["en", "fa"] as const) {
      it(`has no axe violations (${locale})`, async () => {
        statuses = { "arch:10": { status: "archived", priceToman: 100_000 } };
        await openCart([line("ok", 10, 2), line("arch", 10, 1)], locale);
        expect(await axeViolations(document.body)).toEqual([]);
      });
    }
    it("renders Persian digits and Toman in fa", async () => {
      statuses = { "a:10": { status: "ok", priceToman: 180_000 } };
      await openCart([line("a", 10, 2, 180_000)], "fa");
      expect(page("[data-slot='cart-summary'] [data-slot='cart-subtotal']")!.textContent).toBe("۳۶۰٬۰۰۰ تومان");
      expect(page("[data-slot='cart-checkout']")!.textContent).toBe("ادامه و پرداخت");
    });
  });
});

describe("header dropdown footer", () => {
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    loggedIn = true;
    settings = { checkoutAvailable: true, deliveryFeeToman: 50_000, freeDeliveryThresholdToman: 2_000_000, giftWrapFeeToman: null };
    statuses = {};
    settingsFail = false;
    useSignInDialogStore().$reset();
    navigateToMock.mockReset();
    await useNuxtApp().$i18n.setLocale("en");
  });
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });
  async function mountFooter(lines: CartLine[]) {
    const cart = useCartStore();
    cart.$reset();
    cart.lines = lines;
    cart.hydrated = true;
    const wrapper = await mountSuspended(CartDropdownFooter, { route: "/en", attachTo: document.body });
    mounted.push(wrapper);
    await settle();
  }

  it("offers View cart (a link to the cart page) and Checkout, and Checkout opens /checkout", async () => {
    await mountFooter([line("a", 10, 1)]);
    expect($("[data-slot='cart-view']")!.getAttribute("href")).toBe("/en/cart");
    expect($("[data-slot='cart-checkout']")!.textContent).toBe("Checkout");
    $("[data-slot='cart-checkout']")!.click();
    await settle();
    expect(navigateToMock).toHaveBeenCalledWith("/en/checkout");
  });

  it("blocks Checkout with the closed-ordering reason, as the page does (C2)", async () => {
    settings = { checkoutAvailable: false, deliveryFeeToman: null, freeDeliveryThresholdToman: null, giftWrapFeeToman: null };
    await mountFooter([line("a", 10, 1)]);
    expect($("[data-slot='cart-checkout']")!.hasAttribute("disabled")).toBe(true);
    expect($("[data-slot='cart-checkout-reason']")!.textContent).toBe("Ordering is temporarily unavailable. Your cart is saved.");
    expect($("[data-slot='cart-view']")).not.toBeNull();
  });

  it("blocks Checkout while a line is unpurchasable (C1)", async () => {
    statuses = { "arch:10": { status: "archived", priceToman: 100_000 } };
    await mountFooter([line("a", 10, 1), line("arch", 10, 1)]);
    expect($("[data-slot='cart-checkout']")!.hasAttribute("disabled")).toBe(true);
    expect($("[data-slot='cart-checkout-reason']")!.textContent).toBe("Remove the unavailable items to continue");
  });

  it("gives a guest the sign-in dialog with the checkout intent and leaves the cart alone", async () => {
    loggedIn = false;
    await mountFooter([line("a", 10, 1)]);
    $("[data-slot='cart-checkout']")!.click();
    await settle();
    expect(useSignInDialogStore().isOpen).toBe(true);
    expect(useSignInDialogStore().intent).toMatchObject({ kind: "checkout" });
    expect(navigateToMock).not.toHaveBeenCalled();
    expect(useCartStore().lines).toHaveLength(1);
  });
});
