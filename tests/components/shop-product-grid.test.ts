import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import ShopProductGrid from "~/components/shop/ShopProductGrid.vue";
import type { ShopPerfumeCard } from "~~/shared/schemas/catalog-list";

const card = (slug: string, over: Partial<ShopPerfumeCard> = {}): ShopPerfumeCard => ({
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
  ...over,
});
const cards = (...slugs: string[]) => slugs.map((slug) => card(slug));

interface Props {
  items: ShopPerfumeCard[];
  status: "loading" | "error" | "ready";
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  nextPageError: boolean;
  hasFilters: boolean;
  hasQuery: boolean;
  announcement: string;
}
const base: Props = { items: [], status: "ready", hasNextPage: false, isFetchingNextPage: false, nextPageError: false, hasFilters: false, hasQuery: false, announcement: "" };

// A controllable IntersectionObserver: the test decides when the sentinel is near the viewport. Like a
// browser, only a live (not disconnected) observer reports, and observing again reports afresh.
let observers: Array<{ callback: IntersectionObserverCallback; options?: IntersectionObserverInit; closed: boolean }> = [];
class FakeObserver {
  closed = false;
  constructor(public callback: IntersectionObserverCallback, public options?: IntersectionObserverInit) {
    observers.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {
    this.closed = true;
  }
  takeRecords() {
    return [];
  }
}
const live = () => observers.filter((observer) => !observer.closed);
const intersect = async (isIntersecting: boolean) => {
  for (const observer of live()) observer.callback([{ isIntersecting } as IntersectionObserverEntry], observer as never);
  await flushPromises();
};

const mounted: { unmount: () => void }[] = [];
async function mount(props: Partial<Props> = {}, route = "/") {
  const wrapper = await mountSuspended(ShopProductGrid, { props: { ...base, ...props }, route, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

describe("ShopProductGrid", () => {
  beforeEach(() => {
    observers = [];
    vi.stubGlobal("IntersectionObserver", FakeObserver);
  });
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("first load", () => {
    it("shows six skeleton cards in a busy grid and no product cards", async () => {
      const wrapper = await mount({ status: "loading" });
      expect(wrapper.findAll("[data-slot='shop-skeleton']")).toHaveLength(6);
      expect(wrapper.find("[data-slot='shop-product']").exists()).toBe(false);
      expect(wrapper.get("[data-slot='shop-grid']").attributes("aria-busy")).toBe("true");
      expect(wrapper.findAll("[role='status']").map((status) => status.text())).toContain("در حال بارگذاری عطرها");
    });

    it("shows an error with Retry in place of the grid when the first load failed", async () => {
      const wrapper = await mount({ status: "error" }, "/en");
      expect(wrapper.get("[data-slot='shop-error']").text()).toContain("We couldn't load the perfumes.");
      expect(wrapper.find("[data-slot='shop-grid']").exists()).toBe(false);
      await wrapper.get("[data-slot='shop-retry']").trigger("click");
      expect(wrapper.emitted("retry")).toHaveLength(1);
    });
  });

  describe("empty results", () => {
    it("shows the empty state without actions for a plain empty catalog", async () => {
      const wrapper = await mount({}, "/en");
      expect(wrapper.get("[data-slot='empty-state']").text()).toContain("No perfumes found");
      expect(wrapper.text()).toContain("Nothing matches this search. Try a perfume, a brand, or a note.");
      expect(wrapper.find("[data-slot='shop-clear-filters']").exists()).toBe(false);
      expect(wrapper.find("[data-slot='shop-clear-search']").exists()).toBe(false);
    });

    it("offers Clear filters when filters are active and Clear search when a search is set, each emitting", async () => {
      const wrapper = await mount({ hasFilters: true, hasQuery: true }, "/en");
      await wrapper.get("[data-slot='shop-clear-filters']").trigger("click");
      await wrapper.get("[data-slot='shop-clear-search']").trigger("click");
      expect(wrapper.emitted("clearFilters")).toHaveLength(1);
      expect(wrapper.emitted("clearSearch")).toHaveLength(1);
      const onlyFilters = await mount({ hasFilters: true });
      expect(onlyFilters.find("[data-slot='shop-clear-search']").exists()).toBe(false);
    });
  });

  describe("results", () => {
    it("renders one product card per item in a list, with the first cards' images eager", async () => {
      const wrapper = await mount({ items: cards("a", "b", "c") });
      expect(wrapper.findAll("[data-slot='shop-product']")).toHaveLength(3);
      expect(wrapper.findAll("[data-slot='shop-grid'] > li")).toHaveLength(3);
      const loading = wrapper.findAll("img").map((img) => img.attributes("loading"));
      expect(loading).toEqual(["eager", "eager", "lazy"]);
      expect(wrapper.get("[data-slot='shop-grid']").attributes("aria-busy")).toBe("false");
    });

    it("shows a visible Load more button while more results exist, and hides it at the end", async () => {
      const more = await mount({ items: cards("a"), hasNextPage: true }, "/en");
      await more.get("[data-slot='shop-load-more']").trigger("click");
      expect(more.emitted("loadMore")).toHaveLength(1);
      expect(more.find("[data-slot='shop-end']").exists()).toBe(false);
      const end = await mount({ items: cards("a"), hasNextPage: false }, "/en");
      expect(end.find("[data-slot='shop-load-more']").exists()).toBe(false);
      expect(end.get("[data-slot='shop-end']").text()).toBe("You've seen every perfume.");
    });

    it("shows a status row while the next batch loads, hides Load more, and keeps the cards", async () => {
      const wrapper = await mount({ items: cards("a", "b"), hasNextPage: true, isFetchingNextPage: true }, "/en");
      expect(wrapper.get("[data-slot='shop-loading-more']").text()).toContain("Loading more perfumes");
      expect(wrapper.get("[data-slot='shop-loading-more']").attributes("role")).toBe("status");
      expect(wrapper.find("[data-slot='shop-load-more']").exists()).toBe(false);
      expect(wrapper.findAll("[data-slot='shop-product']")).toHaveLength(2);
      expect(wrapper.get("[data-slot='shop-grid']").attributes("aria-busy")).toBe("true");
    });

    it("keeps the loaded cards on a failed batch and offers Retry for that batch", async () => {
      const wrapper = await mount({ items: cards("a", "b"), hasNextPage: true, nextPageError: true }, "/en");
      expect(wrapper.findAll("[data-slot='shop-product']")).toHaveLength(2);
      expect(wrapper.get("[data-slot='shop-more-error']").text()).toContain("We couldn't load more perfumes.");
      expect(wrapper.find("[data-slot='shop-load-more']").exists()).toBe(false);
      await wrapper.get("[data-slot='shop-more-retry']").trigger("click");
      expect(wrapper.emitted("retryMore")).toHaveLength(1);
      expect(wrapper.emitted("retry")).toBeUndefined();
    });

    it("announces the latest batch in a polite live region", async () => {
      const wrapper = await mount({ items: cards("a"), announcement: "۲۴ عطر دیگر بارگذاری شد" });
      const live = wrapper.get("[data-slot='shop-live']");
      expect(live.attributes("aria-live")).toBe("polite");
      expect(live.text()).toBe("۲۴ عطر دیگر بارگذاری شد");
    });
  });

  describe("loading as the sentinel nears the viewport", () => {
    it("observes the sentinel with a 400 px margin", async () => {
      await mount({ items: cards("a"), hasNextPage: true });
      expect(live()).toHaveLength(1);
      expect(live()[0]!.options?.rootMargin).toBe("400px");
    });

    it("asks for the next batch when the sentinel is near and a batch is available", async () => {
      const wrapper = await mount({ items: cards("a"), hasNextPage: true });
      await intersect(true);
      expect(wrapper.emitted("loadMore")).toHaveLength(1);
    });

    it("does not ask while loading, after a failure, at the end, or when the sentinel is far away", async () => {
      const loading = await mount({ items: cards("a"), hasNextPage: true, isFetchingNextPage: true });
      const failed = await mount({ items: cards("a"), hasNextPage: true, nextPageError: true });
      const finished = await mount({ items: cards("a"), hasNextPage: false });
      const far = await mount({ items: cards("a"), hasNextPage: true });
      await intersect(false);
      for (const wrapper of [loading, failed, finished, far]) expect(wrapper.emitted("loadMore")).toBeUndefined();
      await intersect(true);
      expect(loading.emitted("loadMore")).toBeUndefined();
      expect(failed.emitted("loadMore")).toBeUndefined();
      expect(finished.emitted("loadMore")).toBeUndefined();
      expect(far.emitted("loadMore")).toHaveLength(1);
    });

    it("asks again once the previous batch has arrived while the sentinel is still near", async () => {
      const wrapper = await mount({ items: cards("a"), hasNextPage: true });
      await intersect(true);
      await wrapper.setProps({ isFetchingNextPage: true });
      await wrapper.setProps({ isFetchingNextPage: false, items: cards("a", "b") });
      // The new results make the browser report the sentinel's position afresh.
      await intersect(true);
      expect(wrapper.emitted("loadMore")).toHaveLength(2);
    });

    it("does not load from a stale intersection when new results replace a short page", async () => {
      // A one-card search result leaves the sentinel near the viewport, with nothing more to load.
      const wrapper = await mount({ items: cards("only"), hasNextPage: false });
      await intersect(true);
      expect(wrapper.emitted("loadMore")).toBeUndefined();
      // Clearing the search brings back a full page with more batches: the earlier "near" says nothing
      // about this layout, so nothing is requested until the browser reports the sentinel again.
      await wrapper.setProps({ items: cards("a", "b", "c", "d"), hasNextPage: true });
      await flushPromises();
      expect(wrapper.emitted("loadMore")).toBeUndefined();
      await intersect(false);
      expect(wrapper.emitted("loadMore")).toBeUndefined();
      await intersect(true);
      expect(wrapper.emitted("loadMore")).toHaveLength(1);
    });
  });
});
