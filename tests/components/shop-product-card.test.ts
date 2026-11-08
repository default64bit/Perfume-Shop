import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { usePerfumeDialogStore } from "~/stores/perfume-dialog";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import ShopProductCard from "~/components/shop/ShopProductCard.vue";
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";

const card = (over: Partial<ShopPerfumeCard> = {}): ShopPerfumeCard => ({
  id: "id-1",
  slug: "bergamot-hour",
  name: { fa: "ساعت برگاموت", en: "Bergamot Hour" },
  image: { url: "https://media.test/bergamot.webp", alt: { fa: "بطری برگاموت", en: "Bergamot bottle" }, width: 600, height: 800 },
  fromPriceToman: 180_000,
  listFromPriceToman: 180_000,
  promotionPercentage: null,
  unavailable: false,
  brand: { fa: "شانل", en: "Chanel" },
  notes: { fa: ["برگاموت", "لیمو"], en: ["Bergamot", "lemon"] },
  sizeMl: null,
  rating: { average: null, count: 0 },
  ...over,
});

const mounted: { unmount: () => void }[] = [];
async function mount(perfume: ShopPerfumeCard, props: Record<string, unknown> = {}, route = "/") {
  const wrapper = await mountSuspended(ShopProductCard, { props: { perfume, ...props }, route, attachTo: document.body });
  mounted.push(wrapper);
  return wrapper;
}

describe("ShopProductCard", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  const priceText = (wrapper: Awaited<ReturnType<typeof mount>>) =>
    wrapper
      .get("[data-slot='shop-product-price']")
      .findAll("p")
      .map((line) => line.text())
      .join(" ")
      .trim();

  it("shows brand, name, note chips and the From price in Persian with Persian digits", async () => {
    const wrapper = await mount(card());
    expect(wrapper.get("[data-slot='shop-product-brand']").text()).toBe("شانل");
    expect(wrapper.get("[data-slot='shop-product-name']").text()).toBe("ساعت برگاموت");
    expect(wrapper.findAll("[data-slot='shop-product-note']").map((chip) => chip.text())).toEqual(["برگاموت", "لیمو"]);
    expect(priceText(wrapper)).toBe("از ۱۸۰٬۰۰۰ تومان");
  });

  it("shows the same card in English with Western digits and one chip per note", async () => {
    const wrapper = await mount(card(), {}, "/en");
    expect(wrapper.text()).toContain("Chanel");
    expect(wrapper.findAll("[data-slot='shop-product-note']").map((chip) => chip.text())).toEqual(["Bergamot", "lemon"]);
    expect(priceText(wrapper)).toBe("From 180,000 Toman");
  });

  it("clamps the name to two lines and reserves both lines so every card has the same height", async () => {
    const name = (await mount(card())).get("[data-slot='shop-product-name']");
    expect(name.classes()).toEqual(expect.arrayContaining(["line-clamp-2", "min-h-10", "lg:min-h-12"]));
    expect(name.get("a").attributes("title")).toBe("ساعت برگاموت");
  });

  it("links to the perfume page through the shared route helper, per locale, from the name", async () => {
    const fa = await mount(card());
    expect(fa.get("h2 a").attributes("href")).toBe("/perfume/bergamot-hour");
    expect(fa.get("h2 a").text()).toBe("ساعت برگاموت");
    const en = await mount(card(), {}, "/en");
    expect(en.get("h2 a").attributes("href")).toBe("/en/perfume/bergamot-hour");
  });

  it("shows the selected size's price with its ml instead of 'From' when a size was requested", async () => {
    const sized = await mount(card({ sizeMl: 30, fromPriceToman: 250_000 }), {}, "/en");
    expect(priceText(sized)).toBe("30 ml 250,000 Toman");
    expect(sized.text()).not.toContain("From");
    const persian = await mount(card({ sizeMl: 30, fromPriceToman: 250_000 }));
    expect(priceText(persian)).toBe("۳۰ میلی‌لیتر ۲۵۰٬۰۰۰ تومان");
  });

  it("shows Unavailable and no price when a Promotion matches an unavailable perfume", async () => {
    const wrapper = await mount(card({ unavailable: true, fromPriceToman: 140_000, listFromPriceToman: 200_000, promotionPercentage: 30 }), {}, "/en");
    expect(wrapper.text()).toContain("Unavailable");
    expect(wrapper.text()).not.toContain("140,000");
    expect(wrapper.text()).not.toContain("200,000");
    expect(wrapper.find("[data-slot='promotion-pill']").exists()).toBe(false);
  });

  it("shows the promoted price, the struck list price and a left-to-right percentage", async () => {
    const english = await mount(card({ fromPriceToman: 140_000, listFromPriceToman: 200_000, promotionPercentage: 30 }), {}, "/en");
    expect(priceText(english)).toContain("From");
    expect(priceText(english)).toContain("140,000 Toman");
    expect(english.get("[data-slot='list-price']").text()).toBe("200,000");
    expect(english.get("[data-slot='list-price']").classes()).toContain("line-through");
    const pill = english.get("[data-slot='promotion-pill']");
    expect(pill.attributes("dir")).toBe("ltr");
    expect(pill.text()).toBe("-30%");
    const persian = await mount(card({ fromPriceToman: 140_000, listFromPriceToman: 200_000, promotionPercentage: 30 }));
    expect(priceText(persian)).toContain("از");
    expect(priceText(persian)).toContain("۱۴۰٬۰۰۰ تومان");
    expect(persian.get("[data-slot='promotion-pill']").text()).toBe("-۳۰%");
  });

  it("marks an unavailable perfume with a destructive label in place of the price and dims the photo and name", async () => {
    const wrapper = await mount(card({ unavailable: true }), {}, "/en");
    expect(wrapper.text()).toContain("Unavailable");
    expect(wrapper.text()).not.toContain("From");
    expect(wrapper.get("[data-slot='shop-product']").attributes("data-unavailable")).toBe("true");
    expect(wrapper.get("[data-slot='shop-product-price']").classes()).toContain("text-shop-destructive");
    expect(wrapper.get("img").classes()).toContain("opacity-50");
  });

  it("omits the note chips when the perfume has no notes for the locale", async () => {
    const wrapper = await mount(card({ notes: { fa: [], en: [] } }));
    expect(wrapper.find("[data-slot='shop-product-notes']").exists()).toBe(false);
  });

  it("shows the one-decimal verified average and count, in the locale's digits, with an accessible label", async () => {
    const english = await mount(card({ rating: { average: 4.25, count: 12 } }), {}, "/en");
    const rating = english.get("[data-slot='shop-product-rating']");
    expect(rating.text()).toContain("4.3");
    expect(rating.text()).toContain("(12)");
    expect(rating.get(".sr-only").text()).toBe("4.3 out of 5 stars, 12 verified");
    const persian = await mount(card({ rating: { average: 4, count: 3 } }));
    expect(persian.get("[data-slot='shop-product-rating']").text()).toContain("۴٫۰");
    expect(persian.get("[data-slot='shop-product-rating']").text()).toContain("(۳)");
  });

  it("shows 'No ratings yet' when the perfume has no verified review", async () => {
    const wrapper = await mount(card(), {}, "/en");
    expect(wrapper.get("[data-slot='shop-product-rating']").text()).toBe("No ratings yet");
  });

  it("draws the open chip as decoration only, so the whole card stays one link", async () => {
    const wrapper = await mount(card());
    const chip = wrapper.get("[data-slot='shop-product-open']");
    expect(chip.element.tagName).toBe("SPAN");
    expect(chip.attributes("aria-hidden")).toBe("true");
    expect(wrapper.findAll("a")).toHaveLength(1);
    expect(wrapper.findAll("button").map((button) => button.attributes("data-slot"))).toEqual(["favorite"]);
  });

  it("renders the image with the locale alt text, falling back to the name, and its real dimensions", async () => {
    const withAlt = await mount(card());
    const img = withAlt.get("img");
    expect(img.attributes("alt")).toBe("بطری برگاموت");
    expect(img.attributes("width")).toBe("600");
    expect(img.attributes("height")).toBe("800");
    const noAlt = await mount(card({ image: { url: "https://media.test/x.webp", alt: { fa: "", en: "" }, width: 10, height: 10 } }));
    expect(noAlt.get("img").attributes("alt")).toBe("ساعت برگاموت");
  });

  it("loads images lazily except a priority card, whose image is eager", async () => {
    expect((await mount(card())).get("img").attributes("loading")).toBe("lazy");
    expect((await mount(card(), { priority: true })).get("img").attributes("loading")).toBe("eager");
  });

  describe("opening the perfume", () => {
    const wide = (matches: boolean) =>
      vi.stubGlobal("matchMedia", (query: string) => ({ matches, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }));
    const click = async (wrapper: Awaited<ReturnType<typeof mount>>, init: MouseEventInit = {}) => {
      const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
      wrapper.get("h2 a").element.dispatchEvent(event);
      await flushPromises();
      await new Promise((resolve) => setTimeout(resolve, 20));
      return event;
    };
    afterEach(() => vi.unstubAllGlobals());

    it("is a real link carrying the opener id", async () => {
      const link = (await mount(card())).get("h2 a");
      expect(link.attributes("href")).toBe("/perfume/bergamot-hour");
      expect(link.attributes("data-perfume-opener")).toBe("bergamot-hour");
    });

    it("a plain primary click opens the dialog from lg: the address changes and the shop stays the background", async () => {
      wide(true);
      const wrapper = await mount(card(), {}, "/shop?gender=women");
      const event = await click(wrapper);
      expect(event.defaultPrevented).toBe(true);
      // The first navigation to the perfume route loads its page component.
      await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe("/perfume/bergamot-hour"));
      expect(usePerfumeDialogStore().isOpen).toBe(true);
      expect(usePerfumeDialogStore().backgroundPath).toBe("/shop?gender=women");
      expect(usePerfumeDialogStore().opener).toBe("bergamot-hour");
    });

    it("a modified or non-primary click is left to the browser", async () => {
      wide(true);
      const wrapper = await mount(card(), {}, "/shop");
      for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
        const event = await click(wrapper, init);
        expect(event.defaultPrevented, JSON.stringify(init)).toBe(false);
      }
      expect(useRouter().currentRoute.value.fullPath).toBe("/shop");
      expect(usePerfumeDialogStore().isOpen).toBe(false);
    });

    it("below lg a tap navigates to the dedicated page and opens no dialog", async () => {
      wide(false);
      const wrapper = await mount(card(), {}, "/shop");
      const event = await click(wrapper);
      expect(event.defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe("/perfume/bergamot-hour"));
      expect(usePerfumeDialogStore().isOpen).toBe(false);
    });

    it("uses the English address in English", async () => {
      wide(true);
      const wrapper = await mount(card(), {}, "/en/shop");
      await useNuxtApp().$i18n.setLocale("en");
      const wrapperEn = await mount(card(), {}, "/en/shop");
      await click(wrapperEn);
      await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe("/en/perfume/bergamot-hour"));
      expect(usePerfumeDialogStore().backgroundPath).toBe("/en/shop");
      wrapper.unmount();
    });
  });
});
