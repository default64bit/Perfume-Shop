import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import ShopPage from "~/pages/shop/index.vue";
import type { CatalogListPage } from "~~/shared/schemas/catalog-list";
import type { FilterOptions } from "~~/shared/schemas/filter-options";

const NOTE_A = "2d9f3e74-5b30-4e77-8c30-8c9c4b2f1c03";
const OPTIONS: FilterOptions = {
  brands: [],
  notes: [{ id: NOTE_A, name: { fa: "لیمو", en: "Lemon" } }],
  occasions: [],
  priceBounds: { min: 100_000, max: 500_000 },
};
registerEndpoint("/api/v1/catalog/perfumes", () => ({ items: [], nextCursor: null, unknownIds: [] }) satisfies CatalogListPage);
registerEndpoint("/api/v1/catalog/filter-options", () => OPTIONS);

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(route: string) {
  const wrapper = await mountSuspended(ShopPage, { route, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const path = () => useRouter().currentRoute.value.fullPath;
const $ = (selector: string) => document.body.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...document.body.querySelectorAll<HTMLElement>(selector)];
const click = async (el: HTMLElement | null) => {
  el!.click();
  await settle();
};

describe("mobile filters, sort sheet and active chips", () => {
  beforeEach(() => useNuxtApp().$queryClient.clear());
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("active filter chips", () => {
    it("shows one removable chip per active value, then Clear all, with no result count", async () => {
      await mount(`/en/shop?gender=men&temperature=cold&note=${NOTE_A}&priceMin=100000&priceMax=400000&available=1`);
      const chips = $$("[data-slot='shop-active-chip']");
      expect(chips.map((chip) => chip.textContent?.trim())).toEqual(["Men", "Cold", "Lemon", "100,000–400,000 Toman", "Available only"]);
      expect(chips.map((chip) => chip.getAttribute("aria-label"))).toContain("Remove filter: Men");
      expect($("[data-slot='shop-active-clear']")?.textContent?.trim()).toBe("Clear all");
      expect(document.body.textContent).not.toMatch(/\d+\s+(results|perfumes found)/i);
    });

    it("uses Persian names and digits in the Persian locale", async () => {
      await mount(`/shop?note=${NOTE_A}&priceMin=100000&priceMax=400000`);
      expect($$("[data-slot='shop-active-chip']").map((chip) => chip.textContent?.trim())).toEqual(["لیمو", "۱۰۰٬۰۰۰–۴۰۰٬۰۰۰ تومان"]);
    });

    it("shows no chips row when nothing is active", async () => {
      await mount("/en/shop");
      expect($("[data-slot='shop-active-filters']")).toBeNull();
    });

    it("removes only the clicked filter, replacing the history entry", async () => {
      await mount("/en/shop?gender=men&temperature=cold&q=oud");
      await click($$("[data-slot='shop-active-chip']")[0]!);
      expect(path()).toBe("/en/shop?q=oud&temperature=cold");
    });

    it("removes both price bounds with the price chip and clears available with its chip", async () => {
      await mount("/en/shop?priceMin=100000&priceMax=400000&available=1");
      await click($$("[data-slot='shop-active-chip']")[0]!);
      expect(path()).toBe("/en/shop?available=1");
      await click($$("[data-slot='shop-active-chip']")[0]!);
      expect(path()).toBe("/en/shop");
    });

    it("Clear all removes every filter but keeps q and sort", async () => {
      await mount("/en/shop?gender=men&available=1&q=oud&sort=cheapest");
      await click($("[data-slot='shop-active-clear']"));
      expect(path()).toBe("/en/shop?q=oud&sort=cheapest");
    });
  });

  describe("filter drawer", () => {
    it("opens as a dialog titled Filters with a close button and a footer, and shows the active-group badge", async () => {
      await mount("/en/shop?gender=men&gender=women&available=1");
      const opener = $("[data-slot='shop-filters-open']")!;
      expect(opener.textContent?.replace(/\s+/g, "")).toBe("Filters2active");
      expect($("[data-slot='shop-filters-badge']")?.textContent?.trim()).toBe("2");
      await click(opener);
      const dialog = $("[role='dialog']")!;
      expect(dialog).not.toBeNull();
      expect(dialog.getAttribute("data-slot")).toBe("shop-filter-drawer");
      expect(dialog.querySelector("[data-slot='shop-drawer-close']")?.getAttribute("aria-label")).toBe("Close");
      expect(dialog.textContent).toContain("Filters");
      expect(dialog.querySelector("[data-slot='shop-drawer-clear']")?.textContent?.trim()).toBe("Clear all");
      expect(dialog.querySelector("[data-slot='shop-drawer-show']")?.textContent?.trim()).toBe("Show results");
      expect(dialog.querySelector("[data-slot='shop-drawer-body']")).not.toBeNull();
    });

    it("has no badge without active filters", async () => {
      await mount("/en/shop");
      expect($("[data-slot='shop-filters-badge']")).toBeNull();
      expect($("[data-slot='shop-filters-open']")?.textContent?.trim()).toBe("Filters");
    });

    it("applies a filter live while open, and Show results only closes", async () => {
      await mount("/en/shop");
      await click($("[data-slot='shop-filters-open']"));
      const men = $$("[role='dialog'] [data-slot='shop-chip']").find((chip) => chip.textContent?.trim() === "Men")!;
      await click(men);
      expect(path()).toBe("/en/shop?gender=men");
      expect($("[role='dialog']")).not.toBeNull();
      await click($("[data-slot='shop-drawer-show']"));
      expect($("[role='dialog']")).toBeNull();
      expect(path()).toBe("/en/shop?gender=men");
    });

    it("Clear all in the footer clears the filters and keeps the drawer open", async () => {
      await mount("/en/shop?gender=men&q=oud");
      await click($("[data-slot='shop-filters-open']"));
      await click($("[data-slot='shop-drawer-clear']"));
      expect(path()).toBe("/en/shop?q=oud");
      expect($("[role='dialog']")).not.toBeNull();
    });

    it("closes with the close button", async () => {
      await mount("/en/shop");
      await click($("[data-slot='shop-filters-open']"));
      await click($("[data-slot='shop-drawer-close']"));
      expect($("[role='dialog']")).toBeNull();
    });
  });

  describe("sort sheet", () => {
    it("opens a radiogroup of the seven sorts with the current one checked", async () => {
      await mount("/en/shop?sort=cheapest");
      await click($("[data-slot='shop-sort-open']"));
      const dialog = $("[role='dialog']")!;
      expect(dialog.getAttribute("data-slot")).toBe("shop-sort-sheet");
      const radios = [...dialog.querySelectorAll("[role='radio']")];
      expect(radios.map((r) => r.textContent?.trim())).toEqual(["Suggested", "Popular", "Best seller", "Cheapest", "Most expensive", "Newest", "Oldest"]);
      expect(radios.filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent?.trim())).toEqual(["Cheapest"]);
      expect(dialog.querySelector("[role='radiogroup']")).not.toBeNull();
    });

    it("choosing an option applies it with replace and closes the sheet", async () => {
      await mount("/en/shop?gender=men");
      await click($("[data-slot='shop-sort-open']"));
      await click($("[data-slot='shop-sort-option-oldest']"));
      expect($("[role='dialog']")).toBeNull();
      expect(path()).toBe("/en/shop?gender=men&sort=oldest");
      expect($("[data-slot='shop-sort-open']")?.getAttribute("aria-label")).toBe("Sort: Oldest");
    });

    it("moves focus with the arrow keys", async () => {
      await mount("/en/shop");
      await click($("[data-slot='shop-sort-open']"));
      const first = $("[data-slot='shop-sort-option-suggested']")!;
      first.focus();
      first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      expect(document.activeElement).toBe($("[data-slot='shop-sort-option-popular']"));
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
      expect(document.activeElement).toBe($("[data-slot='shop-sort-option-oldest']"));
    });
  });
});
