import { afterEach, describe, expect, it } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import ShopProductCard from "~/components/shop/ShopProductCard.vue";
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";

const card = (over: Partial<ShopPerfumeCard> = {}): ShopPerfumeCard => ({
  id: "id-1",
  slug: "bergamot-hour",
  name: { fa: "ساعت برگاموت", en: "Bergamot Hour" },
  image: { url: "https://media.test/bergamot.webp", alt: { fa: "بطری برگاموت", en: "Bergamot bottle" }, width: 600, height: 800 },
  fromPriceToman: 180_000,
  unavailable: false,
  brand: { fa: "شانل", en: "Chanel" },
  notes: { fa: ["برگاموت", "لیمو"], en: ["Bergamot", "lemon"] },
  sizeMl: null,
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

  it("shows brand, name, notes and the From price in Persian with Persian digits", async () => {
    const wrapper = await mount(card());
    const text = wrapper.text();
    expect(text).toContain("شانل");
    expect(text).toContain("ساعت برگاموت");
    expect(text).toContain("برگاموت");
    expect(text).toContain("لیمو");
    expect(text).toContain("از ۱۸۰٬۰۰۰ تومان");
  });

  it("shows the same card in English with Western digits and a comma-joined notes line", async () => {
    const wrapper = await mount(card(), {}, "/en");
    expect(wrapper.text()).toContain("Chanel");
    expect(wrapper.text()).toContain("Bergamot, lemon");
    expect(wrapper.text()).toContain("From 180,000 Toman");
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
    expect(sized.text()).toContain("30 ml · 250,000 Toman");
    expect(sized.text()).not.toContain("From");
    const persian = await mount(card({ sizeMl: 30, fromPriceToman: 250_000 }));
    expect(persian.text()).toContain("۳۰ میلی‌لیتر · ۲۵۰٬۰۰۰ تومان");
  });

  it("marks an unavailable perfume with a destructive label in place of the price and dims the photo and name", async () => {
    const wrapper = await mount(card({ unavailable: true }), {}, "/en");
    expect(wrapper.text()).toContain("Unavailable");
    expect(wrapper.text()).not.toContain("From");
    expect(wrapper.get("[data-slot='shop-product']").attributes("data-unavailable")).toBe("true");
    expect(wrapper.get("[data-slot='shop-product-price']").classes()).toContain("text-shop-destructive");
    expect(wrapper.get("img").classes()).toContain("opacity-50");
  });

  it("omits the notes line when the perfume has no notes for the locale", async () => {
    const wrapper = await mount(card({ notes: { fa: [], en: [] } }));
    expect(wrapper.find("[data-slot='shop-product-notes']").exists()).toBe(false);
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
});
