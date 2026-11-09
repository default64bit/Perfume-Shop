import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import ShopPage from "~/pages/shop/index.vue";
import type { CatalogListPage } from "~~/shared/schemas/catalog-list";
import type { FilterOptions } from "~~/shared/schemas/filter-options";

const BRAND_A = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";
const BRAND_B = "1c8e2d63-4a2f-4d66-8b2f-7b8b3a1e0b02";
const NOTE_A = "2d9f3e74-5b30-4e77-8c30-8c9c4b2f1c03";
const NOTE_B = "3ea04f85-6c41-4f88-9d41-9dad5c3a2d04";
const OCCASION_A = "4fb15096-7d52-4099-8e52-8ebe6d4b3e05";
const image = (name: string) => ({ url: `https://media.test/${name}.webp`, alt: { fa: `نشان ${name}`, en: `${name} logo` }, width: 96, height: 36 });

const OPTIONS: FilterOptions = {
  brands: [
    { id: BRAND_A, name: { fa: "برند الف", en: "Alpha" }, image: image("alpha") },
    { id: BRAND_B, name: { fa: "برند ب", en: "Beta" } },
  ],
  notes: [
    { id: NOTE_A, name: { fa: "لیمو", en: "Lemon" }, image: image("lemon") },
    { id: NOTE_B, name: { fa: "گل رز", en: "Rose" } },
  ],
  occasions: [{ id: OCCASION_A, name: { fa: "روزانه", en: "Daily" } }],
  priceBounds: { min: 150_000, max: 295_000 },
};

let options: () => FilterOptions | "error" = () => OPTIONS;
let requests: Record<string, unknown>[] = [];
let optionRequests = 0;
registerEndpoint("/api/v1/catalog/perfumes", (event) => {
  const asked = getQuery(event) as Record<string, unknown>;
  requests.push(asked);
  // An id nobody knows (the stale one below) is ignored and reported, as the real endpoint does.
  const unknownIds = asked.brand === "5ac26107-8e63-41aa-9f63-9fcf7e5c4f06" ? ["5ac26107-8e63-41aa-9f63-9fcf7e5c4f06"] : [];
  return { items: [], nextCursor: null, unknownIds } satisfies CatalogListPage;
});
registerEndpoint("/api/v1/catalog/filter-options", (event) => {
  optionRequests += 1;
  const out = options();
  if (out === "error") {
    event.node.res.statusCode = 500;
    return { code: "internal_error" };
  }
  return out;
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(route = "/shop") {
  const wrapper = await mountSuspended(ShopPage, { route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type W = Awaited<ReturnType<typeof mount>>;
const query = () => useRouter().currentRoute.value.query;
// A button's accessible label: its text without decorative (aria-hidden) parts such as a note's initial.
const labelOf = (el: Element) => {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll("[aria-hidden='true']").forEach((node) => node.remove());
  return (clone.textContent ?? "").replace(/\s+/g, " ").trim();
};
const button = (w: W, text: string) => {
  const found = w.findAll("button").find((b) => labelOf(b.element) === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found;
};
const pressed = (w: W, text: string) => button(w, text).attributes("aria-pressed");

describe("shop filter rail", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    options = () => OPTIONS;
    requests = [];
    optionRequests = 0;
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("groups and options", () => {
    it("offers every group with the options from the endpoint, in Persian by default", async () => {
      const wrapper = await mount("/shop");
      const rail = wrapper.get("aside[data-slot='shop-filters']");
      expect(rail.attributes("aria-label")).toBe("فیلترها");
      for (const text of ["زنانه", "مردانه", "یونیسکس", "سرد", "گرم", "روزانه", "لیمو", "گل رز", "برند الف", "برند ب"]) expect(button(wrapper, text).exists()).toBe(true);
      expect(rail.text()).toContain("دسته‌بندی");
      expect(rail.text()).toContain("فقط موجود");
      expect(rail.get("[data-slot='shop-price']").exists()).toBe(true);
      expect(optionRequests).toBe(1);
    });

    it("shows English labels and orders nothing itself (the endpoint orders)", async () => {
      const wrapper = await mount("/en/shop");
      expect(wrapper.get("aside").attributes("aria-label")).toBe("Filters");
      expect(wrapper.findAll("[data-slot='shop-note']").map((n) => labelOf(n.element))).toEqual(["Lemon", "Rose"]);
      expect(wrapper.findAll("[data-slot='shop-brand']").map((n) => n.text())).toEqual(["Alpha", "Beta"]);
    });

    it("gives a note without an image a swatch and a brand without an image a text-only card", async () => {
      const wrapper = await mount("/en/shop");
      const [lemon, rose] = wrapper.findAll("[data-slot='shop-note']");
      expect(lemon!.find("img").exists()).toBe(true);
      expect(lemon!.find("[data-slot='note-swatch']").exists()).toBe(false);
      expect(rose!.find("img").exists()).toBe(false);
      expect(rose!.get("[data-slot='note-swatch']").text()).toBe("R");
      const [alpha, beta] = wrapper.findAll("[data-slot='shop-brand']");
      expect(alpha!.find("img").exists()).toBe(true);
      expect(beta!.find("img").exists()).toBe(false);
      expect(beta!.get("[data-slot='brand-text']").text()).toBe("Beta");
    });

    it("omits a group with no options and the price control when nothing is published", async () => {
      options = () => ({ brands: [], notes: [], occasions: [], priceBounds: { min: null, max: null } });
      const wrapper = await mount("/en/shop");
      expect(wrapper.find("#shop-filter-occasion").exists()).toBe(false);
      expect(wrapper.find("#shop-filter-notes").exists()).toBe(false);
      expect(wrapper.find("#shop-filter-brands").exists()).toBe(false);
      expect(wrapper.find("[data-slot='shop-price']").exists()).toBe(false);
      expect(wrapper.find("#shop-filter-category").exists()).toBe(true);
    });

    it("keeps the static groups usable when the options fail and offers Retry", async () => {
      options = () => "error";
      const wrapper = await mount("/en/shop");
      expect(wrapper.get("[data-slot='shop-filters-error']").text()).toContain("We couldn't load the filters.");
      expect(wrapper.find("[data-slot='shop-note']").exists()).toBe(false);
      await button(wrapper, "Women").trigger("click");
      await settle();
      expect(query().gender).toBe("women");
      options = () => OPTIONS;
      await wrapper.get("[data-slot='shop-filters-error'] button").trigger("click");
      await settle();
      expect(wrapper.find("[data-slot='shop-note']").exists()).toBe(true);
      expect(wrapper.find("[data-slot='shop-filters-error']").exists()).toBe(false);
    });
  });

  describe("selection through the URL", () => {
    it("shows what the URL carries as pressed", async () => {
      const wrapper = await mount(`/en/shop?gender=men&temperature=cold&brand=${BRAND_B}&note=${NOTE_A}&occasion=${OCCASION_A}&available=1`);
      expect(["Men", "Cold", "Beta", "Lemon", "Daily"].map((text) => pressed(wrapper, text))).toEqual(Array(5).fill("true"));
      expect(["Women", "Unisex", "Warm", "Alpha", "Rose"].map((text) => pressed(wrapper, text))).toEqual(Array(5).fill("false"));
      expect(wrapper.get("[role='switch']").attributes("aria-checked")).toBe("true");
      expect(wrapper.get("#shop-available-help").text()).toBe("Unavailable perfumes are hidden.");
    });

    it("colour codes the title of every group that has a selection, each with its own accent", async () => {
      const wrapper = await mount(`/en/shop?gender=men&brand=${BRAND_B}&available=1&priceMin=10000`);
      const title = (id: string) => wrapper.get(`aside[data-slot='shop-filters'] #${id}`);
      expect(title("shop-filter-category").classes()).toContain("text-shop-accent-lavender");
      expect(title("shop-filter-brands").classes()).toContain("text-shop-accent-sky");
      expect(title("shop-available-label").classes()).toContain("text-shop-accent-peach");
      expect(wrapper.get("aside[data-slot='shop-filters'] [data-slot='price-title']").classes()).toContain("text-shop-accent-mint");
      for (const id of ["shop-filter-temperature", "shop-filter-occasion", "shop-filter-notes"]) {
        expect(title(id).attributes("data-active")).toBeUndefined();
        expect(title(id).classes().some((name) => name.startsWith("text-shop-accent"))).toBe(false);
      }
    });

    it("shows no coloured title when nothing is selected", async () => {
      const wrapper = await mount("/en/shop");
      expect(wrapper.findAll("aside[data-slot='shop-filters'] [data-active]")).toHaveLength(0);
    });

    it("adds two values of one group to the URL and removes one again, replacing the history entry", async () => {
      const wrapper = await mount("/en/shop");
      const before = window.history.length;
      await button(wrapper, "Women").trigger("click");
      await settle();
      await button(wrapper, "Men").trigger("click");
      await settle();
      expect(query().gender).toEqual(["men", "women"]);
      expect(pressed(wrapper, "Women")).toBe("true");
      expect(pressed(wrapper, "Men")).toBe("true");
      await button(wrapper, "Women").trigger("click");
      await settle();
      expect(query().gender).toBe("men");
      expect(window.history.length).toBe(before);
    });

    it("combines groups (AND) and keeps the search and sort", async () => {
      const wrapper = await mount("/en/shop?q=oud&sort=cheapest");
      await button(wrapper, "Cold").trigger("click");
      await button(wrapper, "Alpha").trigger("click");
      await settle();
      expect(query()).toMatchObject({ q: "oud", sort: "cheapest", temperature: "cold", brand: BRAND_A });
    });

    it("loads the first batch of the new state with the filters in the request", async () => {
      const wrapper = await mount("/en/shop");
      requests = [];
      await button(wrapper, "Rose").trigger("click");
      await settle();
      expect(requests).toEqual([{ note: NOTE_B }]);
    });

    it("writes available=1 with the switch and removes it when off", async () => {
      const wrapper = await mount("/en/shop");
      expect(wrapper.get("#shop-available-help").text()).toBe("Unavailable perfumes stay listed.");
      await wrapper.get("[role='switch']").trigger("click");
      await settle();
      expect(query().available).toBe("1");
      await wrapper.get("[role='switch']").trigger("click");
      await settle();
      expect(query().available).toBeUndefined();
    });
  });

  describe("Clear all", () => {
    it("is absent without filters", async () => {
      const wrapper = await mount("/en/shop?q=oud&sort=popular");
      expect(wrapper.find("[data-slot='shop-filters-clear']").exists()).toBe(false);
    });

    it("removes every filter, the price range and availability but keeps the search and sort", async () => {
      const wrapper = await mount(`/en/shop?q=oud&sort=popular&gender=men&brand=${BRAND_A}&priceMin=160000&available=1`);
      await wrapper.get("[data-slot='shop-filters-clear']").trigger("click");
      await settle();
      expect(query()).toEqual({ q: "oud", sort: "popular" });
      expect(wrapper.find("[data-slot='shop-filters-clear']").exists()).toBe(false);
      expect(pressed(wrapper, "Men")).toBe("false");
    });

    it("appears once a price range is set, even with no other filter", async () => {
      const wrapper = await mount("/en/shop?priceMax=250000");
      expect(wrapper.find("[data-slot='shop-filters-clear']").exists()).toBe(true);
    });
  });

  describe("price", () => {
    it("shows the URL's range, with the knobs at the ends when absent", async () => {
      const wrapper = await mount("/en/shop?priceMin=170000");
      expect(wrapper.get("[data-slot='shop-price-low']").text()).toBe("170,000 Toman");
      // The bounds 150,000 to 295,000 round out to 150,000 to 300,000.
      expect(wrapper.get("[data-slot='shop-price-high']").text()).toBe("300,000 Toman");
    });

    it("commits a knob move to the URL after the debounce and omits a knob resting at its bound", async () => {
      const wrapper = await mount("/en/shop");
      const [low, high] = wrapper.findAll("[role='slider']");
      await high!.trigger("focus");
      await high!.trigger("keydown", { key: "ArrowLeft" });
      await new Promise((resolve) => setTimeout(resolve, 400));
      await settle();
      expect(query().priceMax).toBe("290000");
      expect(query().priceMin).toBeUndefined();
      await low!.trigger("focus");
      await low!.trigger("keydown", { key: "ArrowRight" });
      await new Promise((resolve) => setTimeout(resolve, 400));
      await settle();
      expect(query()).toMatchObject({ priceMin: "160000", priceMax: "290000" });
      await high!.trigger("focus");
      await high!.trigger("keydown", { key: "End" });
      await new Promise((resolve) => setTimeout(resolve, 400));
      await settle();
      expect(query().priceMax).toBeUndefined();
      expect(query().priceMin).toBe("160000");
    });
  });

  describe("sort", () => {
    it("shows the URL's sort, Newest by default", async () => {
      const wrapper = await mount("/en/shop");
      expect(wrapper.get("[data-slot='shop-sort']").text()).toBe("Newest");
      expect(wrapper.get("[data-slot='shop-sort']").attributes("aria-label")).toBe("Sort: Newest");
    });

    it("shows the sort named in Persian", async () => {
      const wrapper = await mount("/shop?sort=bestseller");
      expect(wrapper.get("[data-slot='shop-sort']").text()).toBe("پرفروش");
    });
  });

  describe("results announcement", () => {
    it("does not announce the silent removal of an id that matches nothing", async () => {
      useNuxtApp().$queryClient.clear();
      const stale = "5ac26107-8e63-41aa-9f63-9fcf7e5c4f06";
      const w = await mount(`/en/shop?brand=${stale}`);
      // The endpoint below reports the id as unknown, the page drops it from the URL.
      expect(w.get("[data-slot='shop-live']").text()).toBe("");
    });

    it("announces that the results updated after a filter changes, not on first load", async () => {
      const wrapper = await mount("/en/shop");
      expect(wrapper.get("[data-slot='shop-live']").text()).toBe("");
      await button(wrapper, "Cold").trigger("click");
      await settle();
      expect(wrapper.get("[data-slot='shop-live']").text()).toBe("Results updated");
    });
  });
});
