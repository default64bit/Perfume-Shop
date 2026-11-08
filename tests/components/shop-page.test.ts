import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { getQuery } from "h3";
import ShopPage from "~/pages/shop/index.vue";
import type { CatalogListPage, ShopPerfumeCard } from "~~/shared/schemas/catalog-list";

const ID_A = "0b7d1c52-3f1e-4c55-9a1e-6a7a2f0d9a01";
const ID_B = "1c8e2d63-4a2f-4d66-8b2f-7b8b3a1e0b02";

const card = (slug: string): ShopPerfumeCard => ({
  id: `id-${slug}`,
  slug,
  name: { fa: `عطر ${slug}`, en: `Scent ${slug}` },
  image: { url: `https://media.test/${slug}.webp`, alt: { fa: `تصویر ${slug}`, en: `Photo ${slug}` }, width: 600, height: 800 },
  fromPriceToman: 180_000,
  listFromPriceToman: 180_000,
  promotionPercentage: null,
  unavailable: false,
  brand: { fa: "برند", en: "Brand" },
  notes: { fa: ["گل"], en: ["Rose"] },
  sizeMl: null,
  rating: { average: null, count: 0 },
});
const batch = (prefix: string, count: number, nextCursor: string | null, unknownIds: string[] = []): CatalogListPage => ({
  items: Array.from({ length: count }, (_, i) => card(`${prefix}-${String(i).padStart(2, "0")}`)),
  nextCursor,
  unknownIds,
});

let requests: Record<string, unknown>[] = [];
let respond: (query: Record<string, unknown>) => Promise<unknown> | unknown = () => batch("a", 3, null);
registerEndpoint("/api/v1/catalog/perfumes", async (event) => {
  const query = getQuery(event) as Record<string, unknown>;
  requests.push(query);
  const out = await respond(query);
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
const names = (w: W) => w.findAll("[data-slot='shop-product'] h2").map((h) => h.text());
const path = () => useRouter().currentRoute.value.fullPath;

describe("shop page", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    requests = [];
    respond = () => batch("a", 3, null);
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("first batch", () => {
    it("shows the heading, the search box and the first batch for the plain shop", async () => {
      const wrapper = await mount("/shop");
      expect(wrapper.get("h1").text()).toBe("همه عطرها");
      expect(wrapper.find("form[role='search']").exists()).toBe(true);
      expect(names(wrapper)).toEqual(["عطر a-00", "عطر a-01", "عطر a-02"]);
      expect(requests).toEqual([{}]);
    });

    it("builds the English page under /en with English copy and links", async () => {
      const wrapper = await mount("/en/shop");
      expect(wrapper.get("h1").text()).toBe("All perfumes");
      expect(wrapper.get("h2 a").attributes("href")).toBe("/en/perfume/a-00");
    });

    it("asks the API for exactly the URL's normalized state, dropping junk and defaults", async () => {
      await mount(`/shop?utm_source=x&sort=newest&gender=women&brand=${ID_B}&brand=${ID_A}&priceMin=abc`);
      expect(requests).toHaveLength(1);
      expect(requests[0]).toEqual({ brand: [ID_A, ID_B], gender: "women" });
    });

    it("shows six skeleton cards while the first request is pending", async () => {
      let release: (value: unknown) => void = () => {};
      respond = () => new Promise((resolve) => (release = resolve));
      const wrapper = await mount();
      expect(wrapper.findAll("[data-slot='shop-skeleton']")).toHaveLength(6);
      release(batch("a", 2, null));
      await settle();
      expect(wrapper.findAll("[data-slot='shop-skeleton']")).toHaveLength(0);
      expect(names(wrapper)).toHaveLength(2);
    });

    it("shows an error with Retry when the first request fails, and recovers on Retry", async () => {
      respond = () => "error";
      const wrapper = await mount();
      expect(wrapper.find("[data-slot='shop-error']").exists()).toBe(true);
      respond = () => batch("a", 2, null);
      await wrapper.get("[data-slot='shop-retry']").trigger("click");
      await settle();
      expect(wrapper.find("[data-slot='shop-error']").exists()).toBe(false);
      expect(names(wrapper)).toHaveLength(2);
    });
  });

  describe("further batches", () => {
    it("loads the next batch with the cursor, appends it, announces it and shows the end row when done", async () => {
      respond = (query) => (query.cursor ? batch("b", 2, null) : batch("a", 3, "cursor-1"));
      const wrapper = await mount("/en/shop");
      expect(wrapper.find("[data-slot='shop-end']").exists()).toBe(false);
      await wrapper.get("[data-slot='shop-load-more']").trigger("click");
      await settle();
      expect(requests).toEqual([{}, { cursor: "cursor-1" }]);
      expect(names(wrapper)).toEqual(["Scent a-00", "Scent a-01", "Scent a-02", "Scent b-00", "Scent b-01"]);
      expect(wrapper.get("[data-slot='shop-live']").text()).toBe("2 more perfumes loaded");
      expect(wrapper.get("[data-slot='shop-end']").text()).toBe("You've seen every perfume.");
      expect(requests).toHaveLength(2);
    });

    it("requests a failing batch once: the failure is shown, never retried behind the shopper's back", async () => {
      respond = (query) => (query.cursor ? "error" : batch("a", 3, "cursor-1"));
      const wrapper = await mount("/en/shop");
      await wrapper.get("[data-slot='shop-load-more']").trigger("click");
      await settle();
      expect(requests.filter((query) => query.cursor)).toHaveLength(1);
      expect(wrapper.find("[data-slot='shop-more-error']").exists()).toBe(true);
    });

    it("requests a failing first batch once as well", async () => {
      respond = () => "error";
      const wrapper = await mount();
      expect(requests).toHaveLength(1);
      expect(wrapper.find("[data-slot='shop-error']").exists()).toBe(true);
    });

    it("keeps the loaded cards on a failed batch and retries it without duplicating anything", async () => {
      let failNext = true;
      respond = (query) => {
        if (!query.cursor) return batch("a", 3, "cursor-1");
        if (failNext) return "error";
        return batch("b", 2, null);
      };
      const wrapper = await mount("/en/shop");
      await wrapper.get("[data-slot='shop-load-more']").trigger("click");
      await settle();
      expect(names(wrapper)).toHaveLength(3);
      expect(wrapper.find("[data-slot='shop-more-error']").exists()).toBe(true);
      failNext = false;
      await wrapper.get("[data-slot='shop-more-retry']").trigger("click");
      await settle();
      expect(wrapper.find("[data-slot='shop-more-error']").exists()).toBe(false);
      const loaded = names(wrapper);
      expect(loaded).toHaveLength(5);
      expect(new Set(loaded).size).toBe(5);
    });
  });

  describe("URL state", () => {
    it("starts a fresh sequence when the state changes and never appends a stale response", async () => {
      const releases: Array<(value: unknown) => void> = [];
      respond = (query) => (query.sort === "oldest" ? batch("new", 2, null) : new Promise((resolve) => releases.push(resolve)));
      const wrapper = await mount("/shop");
      await useRouter().push("/shop?sort=oldest");
      await settle();
      expect(names(wrapper)).toEqual(["عطر new-00", "عطر new-01"]);
      releases.forEach((release) => release(batch("stale", 3, null)));
      await settle();
      expect(names(wrapper)).toEqual(["عطر new-00", "عطر new-01"]);
      expect(requests.map((query) => query.cursor)).toEqual([undefined, undefined]);
    });

    it("restores the same state from a copied URL: the request matches the URL's search, filters and sort", async () => {
      await mount(`/shop?q=${encodeURIComponent("گل رز")}&gender=women&sort=cheapest&priceMax=400000`);
      expect(requests[0]).toEqual({ q: "گل رز", gender: "women", priceMax: "400000", sort: "cheapest" });
    });
  });

  describe("search box", () => {
    it("shows the URL's search text, and a submit keeps the filters, replaces q and pushes history", async () => {
      const wrapper = await mount(`/shop?q=oud&gender=women&sort=cheapest`);
      const router = useRouter();
      const push = vi.spyOn(router, "push");
      const replace = vi.spyOn(router, "replace");
      expect((wrapper.get("input[name='q']").element as HTMLInputElement).value).toBe("oud");
      await wrapper.get("input[name='q']").setValue("rose");
      await wrapper.get("form").trigger("submit");
      await settle();
      expect(path()).toBe("/shop?q=rose&gender=women&sort=cheapest");
      expect(push).toHaveBeenCalled();
      expect(replace).not.toHaveBeenCalled();
    });

    it("removes q, keeping the filters, when the box is cleared and submitted", async () => {
      const wrapper = await mount(`/shop?q=oud&brand=${ID_A}`);
      await wrapper.get("input[name='q']").setValue("");
      await wrapper.get("form").trigger("submit");
      await settle();
      expect(path()).toBe(`/shop?brand=${ID_A}`);
    });

    it("searches under /en with the English prefix", async () => {
      const wrapper = await mount("/en/shop");
      await wrapper.get("input[name='q']").setValue("oud");
      await wrapper.get("form").trigger("submit");
      await settle();
      expect(path()).toBe("/en/shop?q=oud");
    });
  });

  describe("empty results", () => {
    beforeEach(() => {
      respond = () => batch("none", 0, null);
    });

    it("shows the empty state and clears filters with replace, keeping the search and sort", async () => {
      const wrapper = await mount(`/shop?q=oud&gender=women&available=1&sort=cheapest`);
      expect(wrapper.find("[data-slot='empty-state']").exists()).toBe(true);
      const replace = vi.spyOn(useRouter(), "replace");
      await wrapper.get("[data-slot='shop-clear-filters']").trigger("click");
      await settle();
      expect(path()).toBe("/shop?q=oud&sort=cheapest");
      expect(replace).toHaveBeenCalled();
    });

    it("clears the search, keeping the filters", async () => {
      const wrapper = await mount(`/shop?q=oud&gender=women`);
      await wrapper.get("[data-slot='shop-clear-search']").trigger("click");
      await settle();
      expect(path()).toBe("/shop?gender=women");
    });

    it("offers no clear actions when nothing is filtered or searched", async () => {
      const wrapper = await mount("/shop");
      expect(wrapper.find("[data-slot='shop-clear-filters']").exists()).toBe(false);
      expect(wrapper.find("[data-slot='shop-clear-search']").exists()).toBe(false);
    });
  });

  describe("ids that match no entity", () => {
    it("rewrites the URL without them using replace, and does not fetch again", async () => {
      respond = () => batch("a", 3, null, [ID_A]);
      const wrapper = await mount(`/shop?brand=${ID_A}&brand=${ID_B}&gender=women`);
      const replaced = path();
      expect(replaced).toBe(`/shop?brand=${ID_B}&gender=women`);
      expect(requests).toHaveLength(1);
      expect(names(wrapper)).toHaveLength(3);
    });

    it("leaves the URL alone when every id is known", async () => {
      respond = () => batch("a", 3, null, []);
      await mount(`/shop?brand=${ID_A}`);
      expect(path()).toBe(`/shop?brand=${ID_A}`);
    });
  });
});
