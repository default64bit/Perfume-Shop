import { afterEach, describe, expect, it } from "vitest";
import { h } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import PerfumePageView from "~/components/shop/PerfumePageView.vue";
import { useCartStore } from "~/stores/cart";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";

const image = (n: number) => ({ url: `https://media.test/${n}.webp`, alt: { fa: `عکس ${n}`, en: `Photo ${n}` }, width: 600, height: 800 });
const detail = (over: Partial<PerfumeDetail> = {}): PerfumeDetail => ({
  id: "p1",
  slug: "royal-oud",
  name: { fa: "رویال عود", en: "Royal Oud" },
  description: { fa: "خط اول\nخط دوم", en: "Line one\nLine two" },
  brand: { fa: "شانل", en: "Chanel" },
  gender: "both",
  temperature: "warm",
  notes: [{ id: "n1", name: { fa: "عود", en: "Oud" } }, { id: "n2", name: { fa: "گل رز", en: "Rose" } }],
  occasions: [{ id: "o1", name: { fa: "روزانه", en: "Daily" } }],
  detailRows: [],
  images: [image(1)],
  sizes: [
    { ml: 10, priceToman: 180_000, listPriceToman: 180_000 },
    { ml: 30, priceToman: 450_000, listPriceToman: 450_000 },
  ],
  promotion: null,
  unavailable: false,
  rating: { average: null, count: 0 },
  ...over,
});

const mounted: { unmount: () => void }[] = [];
async function mountView(d: PerfumeDetail, slots: Record<string, () => unknown> = {}) {
  await useNuxtApp().$i18n.setLocale("en");
  const wrapper = await mountSuspended(PerfumePageView, { props: { detail: d }, slots, route: "/en/perfume/royal-oud", attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

describe("PerfumePageView", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    useCartStore().lines = [];
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the price of the smallest size first and the price of the chosen size after a pick", async () => {
    const wrapper = await mountView(detail());
    expect(wrapper.get("[data-slot='perfume-price']").text()).toContain("180,000");
    await wrapper.findAll("[data-slot='perfume-size'] input")[1]!.setValue(true);
    expect(wrapper.get("[data-slot='perfume-price']").text()).toContain("450,000");
  });

  it("places the price below the description and the size pills, just above the quantity and Add to cart", async () => {
    const wrapper = await mountView(detail());
    const order = [...wrapper.element.querySelectorAll("[data-slot]")]
      .map((node) => node.getAttribute("data-slot"))
      .filter((slot) => ["perfume-description", "perfume-sizes", "perfume-price", "perfume-actions"].includes(slot!));
    expect(order).toEqual(["perfume-description", "perfume-sizes", "perfume-price", "perfume-actions"]);
  });

  it("puts the promotion tag above the struck list price, in a column beside the price, rotated 12 degrees", async () => {
    const promoted = detail({
      promotion: { id: "pr1", percentage: 20 },
      sizes: [{ ml: 10, priceToman: 144_000, listPriceToman: 180_000 }],
    });
    const wrapper = await mountView(promoted);
    const price = wrapper.get("[data-slot='perfume-price']");
    expect(price.get("[data-slot='list-price']").text()).toContain("180,000");
    const pill = price.get("[data-slot='promotion-pill']");
    expect(pill.text()).toBe("-20%");
    expect(pill.classes()).toContain("rotate-12");
  });

  it("shows the unit price times the quantity above the total, and multiplies the struck list price too", async () => {
    const promoted = detail({
      promotion: { id: "pr1", percentage: 20 },
      sizes: [{ ml: 10, priceToman: 144_000, listPriceToman: 180_000 }],
    });
    const wrapper = await mountView(promoted);
    const price = () => wrapper.get("[data-slot='perfume-price']");
    expect(price().get("[data-slot='perfume-unit-price']").text()).toBe("144,000 Toman × 1");
    expect(price().get("[data-slot='perfume-total']").text()).toBe("144,000 Toman");

    const plus = wrapper.get("[data-slot='perfume-quantity']").findAll("button")[1]!;
    await plus.trigger("click");
    await plus.trigger("click");
    expect(price().get("[data-slot='perfume-unit-price']").text()).toBe("144,000 Toman × 3");
    expect(price().get("[data-slot='perfume-total']").text()).toBe("432,000 Toman");
    expect(price().get("[data-slot='list-price']").text()).toBe("540,000 Toman");
  });

  it("shows no promotion tag when no promotion applies", async () => {
    const wrapper = await mountView(detail());
    expect(wrapper.find("[data-slot='promotion-pill']").exists()).toBe(false);
  });

  it("adds as many bottles as the quantity says, between one and five, then goes back to one", async () => {
    const wrapper = await mountView(detail());
    const [minus, plus] = wrapper.get("[data-slot='perfume-quantity']").findAll("button");
    expect(minus!.attributes("disabled")).toBeDefined();
    for (let i = 0; i < 6; i++) await plus!.trigger("click");
    expect(wrapper.get("[data-slot='perfume-quantity'] [role='status']").text()).toBe("5");
    expect(plus!.attributes("disabled")).toBeDefined();
    await minus!.trigger("click");
    await wrapper.get("[data-slot='perfume-add-to-cart']").trigger("click");
    const lines = useCartStore().lines;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ perfumeId: "p1", sizeMl: 10, quantity: 4 });
    expect(wrapper.get("[data-slot='perfume-quantity'] [role='status']").text()).toBe("1");
  });

  it("lays the categories out in a wrapping row", async () => {
    const wrapper = await mountView(detail());
    const facts = wrapper.get("[data-slot='perfume-facts']");
    expect(facts.classes()).toEqual(expect.arrayContaining(["flex", "flex-wrap"]));
    expect(facts.text()).toContain("Unisex");
    expect(facts.text()).toContain("Warm");
    expect(facts.text()).toContain("Daily");
    expect(facts.text()).toContain("Oud");
  });

  it("shows the detail rows table between the buy area and the reviews, and omits it when there are none", async () => {
    const rows = detail({ detailRows: [{ label: { fa: "غلظت", en: "Concentration" }, value: { fa: "ادو پرفیوم", en: "Eau de parfum" } }] });
    const wrapper = await mountView(rows, { reviews: () => h("p", { "data-test": "reviews" }, "reviews") });
    const table = wrapper.get("[data-slot='perfume-detail-rows']");
    expect(table.text()).toContain("Concentration");
    expect(table.text()).toContain("Eau de parfum");
    const html = wrapper.html();
    expect(html.indexOf("perfume-detail-rows")).toBeGreaterThan(html.indexOf("perfume-actions"));
    expect(html.indexOf("perfume-detail-rows")).toBeLessThan(html.indexOf("perfume-reviews"));

    const empty = await mountView(detail());
    expect(empty.find("[data-slot='perfume-detail-rows']").exists()).toBe(false);
  });

  it("shows a thumbnail carousel only for two or more photos, and a thumbnail marks the current photo", async () => {
    const one = await mountView(detail());
    expect(one.find("[data-slot='gallery-thumbs']").exists()).toBe(false);
    const several = await mountView(detail({ images: [image(1), image(2), image(3)] }));
    const thumbs = several.findAll("[data-slot='gallery-thumb']");
    expect(thumbs).toHaveLength(3);
    expect(thumbs[0]!.attributes("aria-current")).toBe("true");
  });

  it("disables everything and shows Unavailable for an unavailable perfume", async () => {
    const wrapper = await mountView(detail({ unavailable: true }));
    expect(wrapper.get("[data-slot='perfume-unavailable-button']").attributes("disabled")).toBeDefined();
    expect(wrapper.find("[data-slot='perfume-add-to-cart']").exists()).toBe(false);
    expect(wrapper.find("[data-slot='perfume-price']").exists()).toBe(false);
    expect(wrapper.get("[data-slot='perfume-size'] input").attributes("disabled")).toBeDefined();
  });
});
