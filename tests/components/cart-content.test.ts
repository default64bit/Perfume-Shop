import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import CartContent from "~/components/shop/CartContent.vue";
import CartTab from "~/components/shop/CartTab.vue";
import { useCartStore } from "~/stores/cart";
import type { CartLine } from "~~/shared/utils/cart";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

const line = (id: string, sizeMl: number, quantity: number, unitPriceToman = 100_000): CartLine => ({
  perfumeId: id,
  slug: `slug-${id}`,
  name: { fa: `عطر ${id}`, en: `Scent ${id}` },
  image: { url: `https://m/${id}.webp`, alt: { fa: "ع", en: "pic" }, width: 600, height: 800 },
  sizeMl,
  unitPriceToman,
  quantity,
});

let statuses: Record<string, { status: string; priceToman: number | null; listPriceToman?: number | null; promotionPercentage?: number | null }> = {};
let checkRequests: string[] = [];
let checkFails = false;
registerEndpoint("/api/v1/catalog/cart-check", (event) => {
  const lines = String(getQuery(event).lines);
  checkRequests.push(lines);
  if (checkFails) {
    event.node.res.statusCode = 500;
    return { code: "internal_error" };
  }
  return {
    lines: lines.split(",").map((key) => {
      const [perfumeId, ml] = key.split(":") as [string, string];
      return { perfumeId, sizeMl: Number(ml), ...(statuses[key] ?? { status: "ok", priceToman: 100_000 }) };
    }),
  };
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(lines: CartLine[], route = "/en") {
  const cart = useCartStore();
  cart.$reset();
  cart.lines = lines;
  cart.hydrated = true;
  const wrapper = await mountSuspended(CartContent, { route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return { wrapper, cart };
}
const rows = (w: { findAll: (s: string) => unknown[] }) => w.findAll("[data-slot='cart-line']") as { text: () => string; find: (s: string) => { exists: () => boolean; text: () => string; attributes: (n: string) => string | undefined; trigger: (e: string) => Promise<void> }; attributes: (n: string) => string | undefined }[];

describe("cart content", () => {
  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    statuses = {};
    checkRequests = [];
    checkFails = false;
    toastError.mockClear();
    await useNuxtApp().$i18n.setLocale("en");
  });
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the bottle count, a row per line with size and unit price, and the estimated subtotal", async () => {
    const { wrapper } = await mount([line("a", 10, 2, 180_000), line("b", 30, 1, 450_000)]);
    expect(wrapper.get("[data-slot='cart-count']").text()).toBe("3 bottles");
    const [first, second] = rows(wrapper);
    expect(first!.text()).toContain("Scent a");
    expect(first!.text()).toContain("10 ml");
    expect(first!.find("[data-slot='cart-line-price']").text()).toBe("100,000 Toman");
    expect(second!.text()).toContain("30 ml");
    expect(wrapper.get("[data-slot='cart-subtotal']").text()).toBe("300,000 Toman");
    expect(wrapper.text()).toContain("Estimated subtotal");
  });

  it("makes one availability request, with the cart's lines, and no discount, delivery, total or checkout control", async () => {
    const { wrapper } = await mount([line("a", 10, 1), line("b", 30, 1)]);
    expect(checkRequests).toEqual(["a:10,b:30"]);
    expect(wrapper.text()).not.toMatch(/discount|delivery|checkout|total$/i);
    expect(wrapper.find("[data-slot='cart-footer']").exists()).toBe(false);
  });

  it("renders the reserved footer slot", async () => {
    const cart = useCartStore();
    cart.$reset();
    cart.lines = [line("a", 10, 1)];
    cart.hydrated = true;
    const wrapper = await mountSuspended(CartContent, { slots: { footer: () => "FOOT" }, route: "/en", attachTo: document.body });
    mounted.push(wrapper);
    await settle();
    expect(wrapper.get("[data-slot='cart-footer']").text()).toBe("FOOT");
  });

  describe("quantity controls", () => {
    it("shows a trash at quantity 1 that removes the line", async () => {
      const { wrapper, cart } = await mount([line("a", 10, 1), line("b", 10, 2)]);
      const decrement = rows(wrapper)[0]!.find("[data-slot='cart-decrement']");
      expect(decrement.attributes("aria-label")).toBe("Remove Scent a");
      await decrement.trigger("click");
      expect(cart.lines.map((l) => l.perfumeId)).toEqual(["b"]);
    });

    it("decrements from 2 to 1 and increments up to 5, disabling plus with a 'Maximum 5' hint", async () => {
      const { wrapper, cart } = await mount([line("a", 10, 2)]);
      const row = () => rows(wrapper)[0]!;
      expect(row().find("[data-slot='cart-decrement']").attributes("aria-label")).toBe("Decrease quantity of Scent a");
      await row().find("[data-slot='cart-decrement']").trigger("click");
      expect(cart.lines[0]!.quantity).toBe(1);
      for (let i = 0; i < 4; i += 1) await row().find("[data-slot='cart-increment']").trigger("click");
      expect(cart.lines[0]!.quantity).toBe(5);
      await flushPromises();
      expect(row().find("[data-slot='cart-increment']").attributes("disabled")).toBeDefined();
      expect(row().find("[data-slot='cart-max-hint']").text()).toBe("Maximum 5");
    });
  });

  describe("lines that can no longer be bought", () => {
    it.each([
      ["unavailable", "Unavailable"],
      ["archived", "No longer available"],
      ["size_disabled", "Size unavailable"],
    ])("dims a %s line with its reason and a trash only, and leaves it out of the subtotal", async (status, reason) => {
      statuses["b:30"] = { status, priceToman: 450_000 };
      const { wrapper, cart } = await mount([line("a", 10, 1, 100_000), line("b", 30, 2, 450_000)]);
      const dimmed = rows(wrapper)[1]!;
      expect(dimmed.attributes("data-purchasable")).toBe("false");
      expect(dimmed.find("[data-slot='cart-line-reason']").text()).toBe(reason);
      expect(dimmed.find("[data-slot='cart-increment']").exists()).toBe(false);
      expect(dimmed.find("[data-slot='cart-decrement']").exists()).toBe(false);
      expect(wrapper.get("[data-slot='cart-subtotal']").text()).toBe("100,000 Toman");
      // The bottle count still includes the line.
      expect(wrapper.get("[data-slot='cart-count']").text()).toBe("3 bottles");
      await dimmed.find("[data-slot='cart-remove']").trigger("click");
      expect(cart.lines.map((l) => l.perfumeId)).toEqual(["a"]);
    });
  });

  describe("price changed", () => {
    it("shows the current price with a note and leaves the stored price unchanged", async () => {
      statuses["a:30"] = { status: "ok", priceToman: 330_000 };
      const { wrapper, cart } = await mount([line("a", 30, 2, 310_000)]);
      const row = rows(wrapper)[0]!;
      expect(row.find("[data-slot='cart-line-price']").text()).toBe("330,000 Toman");
      expect(row.find("[data-slot='cart-price-changed']").text()).toBe("Price changed");
      expect(wrapper.get("[data-slot='cart-subtotal']").text()).toBe("660,000 Toman");
      expect(cart.lines[0]!.unitPriceToman).toBe(310_000);
    });

    it("shows no note when the price is unchanged", async () => {
      const { wrapper } = await mount([line("a", 10, 1, 100_000)]);
      expect(rows(wrapper)[0]!.find("[data-slot='cart-price-changed']").exists()).toBe(false);
    });

    it("shows the promoted price row for the price the line is already showing", async () => {
      statuses["a:10"] = { status: "ok", priceToman: 140_000, listPriceToman: 200_000, promotionPercentage: 30 };
      const { wrapper } = await mount([line("a", 10, 1, 140_000)], "/en");
      const row = rows(wrapper)[0]!;
      expect(row.find("[data-slot='cart-line-price']").text()).toContain("140,000 Toman");
      expect(row.find("[data-slot='list-price']").text()).toContain("200,000");
      expect(row.find("[data-slot='promotion-pill']").attributes("dir")).toBe("ltr");
      expect(row.find("[data-slot='promotion-pill']").text()).toBe("-30%");
      expect(row.find("[data-slot='cart-price-changed']").exists()).toBe(false);
    });
  });

  describe("a Promotion after the line was added", () => {
    it("shows the promoted-price row instead of a note for a drop a Promotion caused, and keeps the stored price", async () => {
      statuses["a:10"] = { status: "ok", priceToman: 140_000, listPriceToman: 200_000, promotionPercentage: 30 };
      const { wrapper, cart } = await mount([line("a", 10, 1, 200_000)], "/en");
      const row = rows(wrapper)[0]!;
      expect(row.find("[data-slot='promoted-price']").exists()).toBe(true);
      expect(row.find("[data-slot='cart-line-price']").text()).toContain("140,000 Toman");
      expect(row.find("[data-slot='list-price']").text()).toContain("200,000");
      expect(row.find("[data-slot='cart-price-changed']").exists()).toBe(false);
      expect(wrapper.get("[data-slot='cart-subtotal']").text()).toBe("140,000 Toman");
      // A quote never rewrites the stored price: it changes only when the line is added again.
      expect(cart.lines[0]!.unitPriceToman).toBe(200_000);
    });

    it("still shows the note for a later increase, even with a Promotion on the line", async () => {
      statuses["a:10"] = { status: "ok", priceToman: 160_000, listPriceToman: 200_000, promotionPercentage: 20 };
      const { wrapper } = await mount([line("a", 10, 1, 140_000)], "/en");
      expect(rows(wrapper)[0]!.find("[data-slot='cart-price-changed']").text()).toBe("Price changed");
    });

    it("shows the note for a drop that no Promotion caused", async () => {
      statuses["a:10"] = { status: "ok", priceToman: 90_000 };
      const { wrapper } = await mount([line("a", 10, 1, 100_000)], "/en");
      expect(rows(wrapper)[0]!.find("[data-slot='cart-price-changed']").text()).toBe("Price changed");
    });
  });

  describe("check failure", () => {
    it("keeps the stored data with a quiet note and no error page", async () => {
      checkFails = true;
      const { wrapper } = await mount([line("a", 10, 2, 180_000)]);
      expect(wrapper.get("[data-slot='cart-check-failed']").text()).toContain("Couldn't check availability.");
      expect(rows(wrapper)[0]!.find("[data-slot='cart-line-price']").text()).toBe("180,000 Toman");
      expect(wrapper.get("[data-slot='cart-subtotal']").text()).toBe("360,000 Toman");
      expect(toastError).not.toHaveBeenCalled();
    });
  });

  it("uses Persian digits and the Persian name in the Persian locale", async () => {
    await useNuxtApp().$i18n.setLocale("fa");
    const { wrapper } = await mount([line("a", 10, 2, 180_000)], "/");
    expect(wrapper.text()).toContain("عطر a");
    expect(wrapper.get("[data-slot='cart-count']").text()).toBe("۲ بطری");
    expect(wrapper.get("[data-slot='cart-subtotal']").text()).toBe("۲۰۰٬۰۰۰ تومان");
  });

  it("scrolls the line list inside a bounded height", async () => {
    const { wrapper } = await mount([line("a", 10, 1)]);
    expect(wrapper.get("[data-slot='cart-lines']").classes().join(" ")).toMatch(/overflow-y-auto/);
    expect(wrapper.get("[data-slot='cart-lines']").classes().join(" ")).toMatch(/max-h-/);
  });
});

describe("phone Cart tab", () => {
  afterEach(async () => {
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });
  const $ = (s: string) => document.body.querySelector<HTMLElement>(s);

  it("links to the cart page, with the badge on the tab and no drawer", async () => {
    await useNuxtApp().$i18n.setLocale("en");
    const cart = useCartStore();
    cart.$reset();
    cart.lines = [line("a", 10, 2)];
    cart.hydrated = true;
    const wrapper = await mountSuspended(CartTab, { props: { tabClass: "tab", active: false }, route: "/en/shop", attachTo: document.body });
    await settle();
    const tab = $("[data-slot='cart-tab']")!;
    expect(tab.tagName).toBe("A");
    expect(tab.getAttribute("href")).toBe("/en/cart");
    expect(tab.querySelector("[data-slot='cart-badge']")?.textContent?.trim()).toBe("2");
    expect($("[data-slot='cart-drawer']")).toBeNull();
    wrapper.unmount();
  });

  it("marks the tab as the current page on the cart page and shows no badge for an empty cart", async () => {
    await useNuxtApp().$i18n.setLocale("en");
    const cart = useCartStore();
    cart.$reset();
    cart.hydrated = true;
    const wrapper = await mountSuspended(CartTab, { props: { tabClass: "tab", active: true }, route: "/en/cart", attachTo: document.body });
    await settle();
    expect($("[data-slot='cart-tab']")!.getAttribute("aria-current")).toBe("page");
    expect($("[data-slot='cart-tab'] [data-slot='cart-badge']")).toBeNull();
    wrapper.unmount();
  });
});
