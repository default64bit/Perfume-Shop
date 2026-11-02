import { afterEach, describe, expect, it } from "vitest";
import { h } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import PerfumeDetailView from "~/components/shop/PerfumeDetailView.vue";
import PerfumeGallery from "~/components/shop/PerfumeGallery.vue";
import PerfumePage from "~/pages/perfume/[slug].vue";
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
  notes: [
    { id: "n1", name: { fa: "عود", en: "Oud" } },
    { id: "n2", name: { fa: "گل رز", en: "Rose" } },
    { id: "n3", name: { fa: "عنبر", en: "Amber" } },
  ],
  occasions: [
    { id: "o1", name: { fa: "روزانه", en: "Daily" } },
    { id: "o2", name: { fa: "شب", en: "Evening" } },
  ],
  detailRows: [],
  images: [image(1)],
  sizes: [
    { ml: 10, priceToman: 180_000, listPriceToman: 180_000 },
    { ml: 30, priceToman: 450_000, listPriceToman: 450_000 },
    { ml: 50, priceToman: 700_000, listPriceToman: 700_000 },
  ],
  promotion: null,
  unavailable: false,
  rating: { average: null, count: 0 },
  ...over,
});

const mounted: { unmount: () => void }[] = [];
async function mountView(d: PerfumeDetail, route = "/perfume/royal-oud", props: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(PerfumeDetailView, { props: { detail: d, ...props }, route, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

describe("PerfumeDetailView", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    useNuxtApp().$queryClient.clear();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("renders the content in the specified order in Persian with Persian digits", async () => {
    const wrapper = await mountView(detail({ detailRows: [{ label: { fa: "غلظت", en: "Concentration" }, value: { fa: "ادو پرفیوم", en: "EDP" } }] }));
    const order = ["perfume-brand", "perfume-name", "perfume-notes", "perfume-description", "perfume-attributes", "perfume-detail-rows", "perfume-sizes", "perfume-actions"];
    const html = wrapper.html();
    const positions = order.map((slot) => html.indexOf(`data-slot="${slot}"`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(wrapper.get("[data-slot='perfume-brand']").text()).toBe("شانل");
    expect(wrapper.get("[data-slot='perfume-notes']").text()).toContain("عود");
    expect(wrapper.get("[data-slot='perfume-notes']").text()).toContain("عنبر");
    expect(wrapper.get("[data-slot='perfume-attributes']").text()).toBe("یونیسکس · گرم · روزانه · شب");
    expect(wrapper.get("[data-slot='perfume-sizes']").text()).toContain("۱۸۰٬۰۰۰");
    expect(wrapper.get("[data-slot='perfume-detail-rows']").text()).toContain("ادو پرفیوم");
  });

  it("renders English with Western digits, 'Unisex · Warm · Daily · Evening' and a plain-text description with line breaks", async () => {
    const wrapper = await mountView(detail(), "/en/perfume/royal-oud");
    expect(wrapper.get("[data-slot='perfume-attributes']").text()).toBe("Unisex · Warm · Daily · Evening");
    expect(wrapper.get("[data-slot='perfume-name']").text()).toBe("Royal Oud");
    expect(wrapper.get("[data-slot='perfume-notes']").text()).toBe("Oud, Rose, Amber");
    expect(wrapper.get("[data-slot='perfume-sizes']").text()).toContain("180,000");
    const description = wrapper.get("[data-slot='perfume-description']");
    expect(description.text()).toBe("Line one\nLine two");
    expect(description.classes()).toContain("whitespace-pre-line");
  });

  it("never renders the description as HTML", async () => {
    const wrapper = await mountView(detail({ description: { fa: "x", en: "<b>bold</b> <img src=x onerror=alert(1)>" } }), "/en/perfume/royal-oud");
    expect(wrapper.find("[data-slot='perfume-description'] b").exists()).toBe(false);
    expect(wrapper.find("[data-slot='perfume-description'] img").exists()).toBe(false);
  });

  it("omits the details list and its heading when there are no detail rows", async () => {
    const wrapper = await mountView(detail());
    expect(wrapper.find("[data-slot='perfume-detail-rows']").exists()).toBe(false);
  });

  it("takes the heading element as a prop", async () => {
    expect((await mountView(detail())).find("h1[data-slot='perfume-name']").exists()).toBe(true);
    expect((await mountView(detail(), "/perfume/royal-oud", { headingTag: "h2" })).find("h2[data-slot='perfume-name']").exists()).toBe(true);
  });

  it("preselects the smallest enabled size and lets the shopper choose another", async () => {
    const wrapper = await mountView(detail());
    const radios = wrapper.findAll("input[type='radio']");
    expect(radios).toHaveLength(3);
    expect((radios[0]!.element as HTMLInputElement).checked).toBe(true);
    await radios[1]!.setValue(true);
    expect((radios[1]!.element as HTMLInputElement).checked).toBe(true);
    expect(wrapper.get("[data-slot='perfume-sizes'] legend").text()).toBe("حجم بطری، به تومان");
  });

  it("falls back to the smallest remaining size when the selected one is disabled meanwhile", async () => {
    const wrapper = await mountView(detail(), "/en/perfume/royal-oud");
    await wrapper.findAll("input[type='radio']")[1]!.setValue(true);
    await wrapper.setProps({ detail: detail({ sizes: [{ ml: 10, priceToman: 180_000, listPriceToman: 180_000 }, { ml: 50, priceToman: 700_000, listPriceToman: 700_000 }] }) });
    const radios = wrapper.findAll("input[type='radio']");
    expect(radios).toHaveLength(2);
    expect((radios[0]!.element as HTMLInputElement).checked).toBe(true);
  });

  it("shows the promoted price on a size, and no price when the perfume is unavailable", async () => {
    const promoted = detail({
      promotion: { id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", percentage: 30 },
      sizes: [{ ml: 10, priceToman: 126_000, listPriceToman: 180_000 }],
    });
    const wrapper = await mountView(promoted, "/en/perfume/royal-oud");
    expect(wrapper.text()).toContain("126,000");
    expect(wrapper.get("[data-slot='list-price']").text()).toContain("180,000");
    expect(wrapper.get("[data-slot='promotion-pill']").attributes("dir")).toBe("ltr");
    expect(wrapper.get("[data-slot='promotion-pill']").text()).toBe("-30%");
    const unavailable = await mountView(detail({
      unavailable: true,
      promotion: { id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", percentage: 30 },
      sizes: [{ ml: 10, priceToman: 126_000, listPriceToman: 180_000 }],
    }), "/en/perfume/royal-oud");
    expect(unavailable.text()).toContain("Unavailable");
    expect(unavailable.text()).not.toContain("126,000");
    expect(unavailable.find("[data-slot='promotion-pill']").exists()).toBe(false);
  });

  it("shows the unavailable state: red label, disabled sizes and a disabled Unavailable button", async () => {
    const wrapper = await mountView(detail({ unavailable: true }), "/en/perfume/royal-oud");
    expect(wrapper.get("[data-slot='perfume-unavailable']").text()).toBe("Unavailable");
    expect(wrapper.get("[data-slot='perfume-unavailable']").classes()).toContain("text-shop-destructive");
    for (const radio of wrapper.findAll("input[type='radio']")) expect((radio.element as HTMLInputElement).disabled).toBe(true);
    const button = wrapper.get("[data-slot='perfume-unavailable-button']");
    expect(button.attributes("disabled")).toBeDefined();
    expect(button.text()).toBe("Unavailable");
    // The heart still works.
    expect(wrapper.get("[data-slot='favorite']").attributes("disabled")).toBeUndefined();
  });

  it("offers the actions slot with the selected size for an available perfume only", async () => {
    const slot = ({ size }: { size: { ml: number } | null }) => h("button", { "data-slot": "add" }, `add ${size?.ml}`);
    const available = await mountView(detail(), "/en/perfume/royal-oud", {});
    expect(available.find("[data-slot='perfume-unavailable-button']").exists()).toBe(false);
    const withSlot = await mountSuspended(PerfumeDetailView, { props: { detail: detail() }, slots: { actions: slot }, route: "/en/perfume/royal-oud", attachTo: document.body });
    mounted.push(withSlot);
    expect(withSlot.get("[data-slot='add']").text()).toBe("add 10");
    const unavailable = await mountSuspended(PerfumeDetailView, { props: { detail: detail({ unavailable: true }) }, slots: { actions: slot }, route: "/en/perfume/royal-oud", attachTo: document.body });
    mounted.push(unavailable);
    expect(unavailable.find("[data-slot='add']").exists()).toBe(false);
  });
});

describe("PerfumeGallery", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });
  async function mountGallery(count: number, route = "/en/perfume/royal-oud") {
    const wrapper = await mountSuspended(PerfumeGallery, { props: { images: Array.from({ length: count }, (_, i) => image(i + 1)), name: "Royal Oud" }, route, attachTo: document.body });
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
  }

  it("shows no slider chrome with a single image", async () => {
    const wrapper = await mountGallery(1);
    expect(wrapper.findAll("[data-slot='gallery-bullet']")).toHaveLength(0);
    expect(wrapper.findAll("img")).toHaveLength(1);
  });

  it("shows one accessible bullet per image, the first current, and activates one by click", async () => {
    const wrapper = await mountGallery(4);
    const bullets = wrapper.findAll("[data-slot='gallery-bullet']");
    expect(bullets.map((b) => b.attributes("aria-label"))).toEqual(["Image 1 of 4", "Image 2 of 4", "Image 3 of 4", "Image 4 of 4"]);
    expect(bullets[0]!.attributes("aria-current")).toBe("true");
    expect(bullets.filter((b) => b.attributes("aria-current") === "true")).toHaveLength(1);
    expect(wrapper.find("[data-slot='gallery-bullets']").element.tagName).toBe("DIV");
    expect(bullets.every((b) => b.element.tagName === "BUTTON")).toBe(true);
  });

  it("puts images in the given order with their locale alt text and has no thumbnails or counter", async () => {
    const wrapper = await mountGallery(3);
    expect(wrapper.findAll("img").map((img) => img.attributes("alt"))).toEqual(["Photo 1", "Photo 2", "Photo 3"]);
    expect(wrapper.text()).not.toMatch(/\d\s*\/\s*\d/);
  });

  it("uses Persian alt text in the Persian locale", async () => {
    const wrapper = await mountGallery(2, "/perfume/royal-oud");
    expect(wrapper.findAll("img").map((img) => img.attributes("alt"))).toEqual(["عکس 1", "عکس 2"]);
    expect(wrapper.find("[data-slot='gallery-bullet']").attributes("aria-label")).toBe("تصویر 1 از 2");
  });
});

let respond: () => { status: number; body: unknown } = () => ({ status: 200, body: detail() });
registerEndpoint("/api/v1/catalog/perfumes/royal-oud", (event) => {
  const { status, body } = respond();
  event.node.res.statusCode = status;
  return body;
});

describe("perfume page", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    useNuxtApp().$queryClient.clear();
    respond = () => ({ status: 200, body: detail() });
    await useNuxtApp().$i18n.setLocale("fa");
  });
  async function mountPage(route = "/perfume/royal-oud") {
    const wrapper = await mountSuspended(PerfumePage, { route, attachTo: document.body });
    mounted.push(wrapper);
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 30));
    await flushPromises();
    return wrapper;
  }

  it("renders the only h1 with a '< Shop' link to /shop in the active locale", async () => {
    const wrapper = await mountPage("/en/perfume/royal-oud");
    expect(wrapper.findAll("h1")).toHaveLength(1);
    expect(wrapper.get("h1").text()).toBe("Royal Oud");
    const back = wrapper.get("[data-slot='perfume-back']");
    expect(back.attributes("href")).toBe("/en/shop");
    expect(back.text()).toBe("Shop");
  });

  it("links back to the Persian shop", async () => {
    const wrapper = await mountPage();
    expect(wrapper.get("[data-slot='perfume-back']").attributes("href")).toBe("/shop");
    expect(wrapper.get("h1").text()).toBe("رویال عود");
  });

  it("shows a message with Retry on a failed load and recovers on retry", async () => {
    respond = () => ({ status: 500, body: { code: "internal_error" } });
    const wrapper = await mountPage("/en/perfume/royal-oud");
    expect(wrapper.find("[data-slot='perfume-error']").exists()).toBe(true);
    expect(wrapper.find("[data-slot='perfume-detail']").exists()).toBe(false);
    respond = () => ({ status: 200, body: detail() });
    await wrapper.get("[data-slot='perfume-retry']").trigger("click");
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(wrapper.find("h1").text()).toBe("Royal Oud");
  });

  it("shows the skeleton while loading", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    registerEndpoint("/api/v1/catalog/perfumes/slow-one", async () => {
      await gate;
      return detail({ slug: "slow-one" });
    });
    const pending = mountSuspended(PerfumePage, { route: "/en/perfume/slow-one", attachTo: document.body });
    const wrapper = await pending;
    mounted.push(wrapper);
    expect(wrapper.find("[data-slot='perfume-skeleton']").exists()).toBe(true);
    release();
  });

  it("emits Product JSON-LD with the rial AggregateOffer", async () => {
    await mountPage("/en/perfume/royal-oud");
    const ld = [...document.head.querySelectorAll("script[type='application/ld+json']")].map((s) => s.textContent ?? "").find((t) => t.includes("AggregateOffer"));
    expect(ld).toBeDefined();
    expect(JSON.parse(ld!)).toMatchObject({ "@type": "Product", offers: { priceCurrency: "IRR", lowPrice: 1_800_000, highPrice: 7_000_000 } });
  });
});
