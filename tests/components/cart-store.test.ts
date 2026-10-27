import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import CartPopover from "~/components/shop/CartPopover.vue";
import { useCartStore } from "~/stores/cart";
import { CART_KEY, CART_TTL_MS } from "~~/shared/utils/cart";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";

const { toastError, toastSuccess } = vi.hoisted(() => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));

const detail = (over: Partial<PerfumeDetail> = {}): PerfumeDetail => ({
  id: "p1",
  slug: "royal",
  name: { fa: "رویال", en: "Royal" },
  description: { fa: "d", en: "d" },
  brand: { fa: "b", en: "b" },
  gender: "both",
  temperature: "warm",
  notes: [],
  occasions: [],
  detailRows: [],
  images: [{ url: "https://m/a.webp", alt: { fa: "ع", en: "pic" }, width: 600, height: 800 }],
  sizes: [{ ml: 10, priceToman: 180_000, listPriceToman: 180_000 }, { ml: 30, priceToman: 450_000, listPriceToman: 450_000 }],
  promotion: null,
  unavailable: false,
  rating: { average: null, count: 0 },
  ...over,
});
const stored = () => JSON.parse(localStorage.getItem(CART_KEY)!);
const fresh = () => {
  const cart = useCartStore();
  cart.$reset();
  return cart;
};

describe("cart store", () => {
  beforeEach(async () => {
    localStorage.clear();
    toastError.mockClear();
    toastSuccess.mockClear();
    await useNuxtApp().$i18n.setLocale("en");
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await useNuxtApp().$i18n.setLocale("fa");
  });

  describe("add rules", () => {
    it("adds a new line at quantity 1 with the detail's price and persists it, with no toast", () => {
      const cart = fresh();
      expect(cart.add(detail(), 30)).toBe("added");
      expect(cart.lines).toHaveLength(1);
      expect(cart.lines[0]).toMatchObject({ perfumeId: "p1", slug: "royal", sizeMl: 30, unitPriceToman: 450_000, quantity: 1, name: { fa: "رویال", en: "Royal" } });
      expect(stored()).toMatchObject({ v: 1, lines: [{ perfumeId: "p1", sizeMl: 30, quantity: 1 }] });
      expect(toastError).not.toHaveBeenCalled();
      expect(toastSuccess).not.toHaveBeenCalled();
    });

    it("increments the same pair and keeps another size as its own line", () => {
      const cart = fresh();
      cart.add(detail(), 10);
      cart.add(detail(), 10);
      cart.add(detail(), 30);
      expect(cart.lines.map((l) => [l.sizeMl, l.quantity])).toEqual([[10, 2], [30, 1]]);
      expect(cart.totalBottles).toBe(3);
    });

    it("shows 'This perfume can't be bought right now' for an unavailable perfume and changes nothing", () => {
      const cart = fresh();
      expect(cart.add(detail({ unavailable: true }), 10)).toBe("unavailable");
      expect(cart.lines).toEqual([]);
      expect(localStorage.getItem(CART_KEY)).toBeNull();
      expect(toastError).toHaveBeenCalledWith("This perfume can't be bought right now");
    });

    it("shows 'Maximum 5 per bottle size' at quantity 5 and stays at 5", () => {
      const cart = fresh();
      for (let i = 0; i < 5; i += 1) cart.add(detail(), 10);
      expect(cart.lines[0]!.quantity).toBe(5);
      expect(cart.add(detail(), 10)).toBe("max");
      expect(cart.lines[0]!.quantity).toBe(5);
      expect(toastError).toHaveBeenCalledWith("Maximum 5 per bottle size");
    });

    it("shows 'Your cart is full' for a 21st line", () => {
      const cart = fresh();
      for (let i = 0; i < 20; i += 1) cart.add(detail({ id: `p${i}` }), 10);
      expect(cart.add(detail({ id: "extra" }), 10)).toBe("full");
      expect(cart.lines).toHaveLength(20);
      expect(toastError).toHaveBeenCalledWith("Your cart is full");
    });

    it("refuses a size the detail no longer lists", () => {
      const cart = fresh();
      expect(cart.add(detail(), 99)).toBe("sizeMissing");
      expect(cart.lines).toEqual([]);
      expect(toastError).toHaveBeenCalledTimes(1);
    });

    it("speaks Persian in the Persian locale", async () => {
      await useNuxtApp().$i18n.setLocale("fa");
      fresh().add(detail({ unavailable: true }), 10);
      expect(toastError).toHaveBeenCalledWith("این عطر در حال حاضر قابل خرید نیست");
    });
  });

  describe("quantity controls", () => {
    it("increments to 5 with the max toast beyond, decrements by one, and removes at 1", () => {
      const cart = fresh();
      cart.add(detail(), 10);
      cart.increment({ perfumeId: "p1", sizeMl: 10 });
      expect(cart.lines[0]!.quantity).toBe(2);
      cart.decrement({ perfumeId: "p1", sizeMl: 10 });
      expect(cart.lines[0]!.quantity).toBe(1);
      cart.decrement({ perfumeId: "p1", sizeMl: 10 });
      expect(cart.lines).toEqual([]);
      expect(localStorage.getItem(CART_KEY)).toBeNull();
      cart.add(detail(), 10);
      for (let i = 0; i < 4; i += 1) cart.increment({ perfumeId: "p1", sizeMl: 10 });
      cart.increment({ perfumeId: "p1", sizeMl: 10 });
      expect(cart.lines[0]!.quantity).toBe(5);
      expect(toastError).toHaveBeenCalledWith("Maximum 5 per bottle size");
    });

    it("removes lines, individually and in a set", () => {
      const cart = fresh();
      cart.add(detail(), 10);
      cart.add(detail(), 30);
      cart.add(detail({ id: "p2" }), 10);
      cart.remove({ perfumeId: "p1", sizeMl: 10 });
      expect(cart.lines.map((l) => `${l.perfumeId}/${l.sizeMl}`)).toEqual(["p1/30", "p2/10"]);
      cart.removeMany([{ perfumeId: "p1", sizeMl: 30 }]);
      expect(cart.lines.map((l) => l.perfumeId)).toEqual(["p2"]);
    });
  });

  describe("persistence", () => {
    it("restores the saved cart on hydrate and resets the expiry on every save", () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_800_000_000_000);
      const cart = fresh();
      cart.add(detail(), 10);
      expect(stored().savedAt).toBe(1_800_000_000_000);
      vi.setSystemTime(1_800_000_000_000 + 6 * 24 * 3_600_000);
      cart.add(detail(), 10);
      expect(stored().savedAt).toBe(1_800_000_000_000 + 6 * 24 * 3_600_000);
      const reloaded = fresh();
      reloaded.hydrate();
      expect(reloaded.lines[0]!.quantity).toBe(2);
      expect(reloaded.hydrated).toBe(true);
    });

    it("loads empty and clears the key when the cart is older than seven days", () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_800_000_000_000);
      fresh().add(detail(), 10);
      vi.setSystemTime(1_800_000_000_000 + CART_TTL_MS);
      const cart = fresh();
      cart.hydrate();
      expect(cart.lines).toEqual([]);
      expect(localStorage.getItem(CART_KEY)).toBeNull();
    });

    it("discards corrupt JSON silently", () => {
      localStorage.setItem(CART_KEY, "{broken");
      const cart = fresh();
      cart.hydrate();
      expect(cart.lines).toEqual([]);
      expect(localStorage.getItem(CART_KEY)).toBeNull();
      expect(toastError).not.toHaveBeenCalled();
    });

    it("clamps quantities and drops invalid lines on load", () => {
      const good = { perfumeId: "p1", slug: "s", name: { fa: "a", en: "a" }, image: { url: "u", alt: { fa: "", en: "" }, width: 1, height: 1 }, sizeMl: 10, unitPriceToman: 1000 };
      localStorage.setItem(CART_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), lines: [{ ...good, quantity: 50 }, { ...good, perfumeId: 7, quantity: 1 }] }));
      const cart = fresh();
      cart.hydrate();
      expect(cart.lines.map((l) => l.quantity)).toEqual([5]);
    });

    it("does not read storage until hydrate: the server and first client render see an empty cart", () => {
      localStorage.setItem(CART_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), lines: [] }));
      const cart = fresh();
      expect(cart.hydrated).toBe(false);
      expect(cart.lines).toEqual([]);
    });
  });

  describe("tabs", () => {
    it("follows another tab's save, its removal and a storage clear", () => {
      const cart = fresh();
      const other = fresh();
      other.add(detail(), 10);
      const saved = localStorage.getItem(CART_KEY);
      const mine = fresh();
      mine.onStorage({ key: CART_KEY, newValue: saved });
      expect(mine.totalBottles).toBe(1);
      mine.onStorage({ key: "unrelated", newValue: "x" });
      expect(mine.totalBottles).toBe(1);
      mine.onStorage({ key: CART_KEY, newValue: null });
      expect(mine.lines).toEqual([]);
      mine.onStorage({ key: CART_KEY, newValue: saved });
      mine.onStorage({ key: null, newValue: null });
      expect(mine.lines).toEqual([]);
      expect(cart).toBeDefined();
    });

    it("ignores a corrupt value from another tab", () => {
      const cart = fresh();
      cart.add(detail(), 10);
      cart.onStorage({ key: CART_KEY, newValue: "{broken" });
      expect(cart.lines).toEqual([]);
    });
  });

  describe("blocked or full storage", () => {
    it("keeps the cart in memory and shows an error toast on a failed save", () => {
      const spy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
      try {
        const cart = fresh();
        expect(cart.add(detail(), 10)).toBe("added");
        expect(cart.lines).toHaveLength(1);
        expect(toastError).toHaveBeenCalledWith("We couldn't save your cart in this browser.");
        cart.add(detail(), 10);
        expect(cart.lines[0]!.quantity).toBe(2);
      } finally {
        spy.mockRestore();
      }
    });

    it("hydrates to an empty cart when reading storage throws", () => {
      const spy = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });
      try {
        const cart = fresh();
        cart.hydrate();
        expect(cart.lines).toEqual([]);
        expect(cart.hydrated).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });
  });
});

describe("cart counter in the header", () => {
  const badge = (w: Awaited<ReturnType<typeof mountSuspended>>) => w.find('[data-slot="cart-badge"]');
  const live = (w: Awaited<ReturnType<typeof mountSuspended>>) => w.find('[data-slot="cart-live"]');
  beforeEach(() => localStorage.clear());
  afterEach(async () => {
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the total bottles including unavailable lines, hides at 0, and announces changes politely", async () => {
    await useNuxtApp().$i18n.setLocale("en");
    const cart = fresh();
    cart.hydrate();
    const wrapper = await mountSuspended(CartPopover, { route: "/en", attachTo: document.body });
    expect(badge(wrapper).exists()).toBe(false);
    expect(live(wrapper).text()).toBe("");
    expect(live(wrapper).attributes("aria-live")).toBe("polite");
    cart.add(detail(), 10);
    cart.add(detail(), 10);
    await flushPromises();
    expect(badge(wrapper).text()).toBe("2");
    expect(live(wrapper).text()).toBe("Cart: 2 bottles");
    cart.decrement({ perfumeId: "p1", sizeMl: 10 });
    await flushPromises();
    expect(live(wrapper).text()).toBe("Cart: 1 bottle");
    cart.decrement({ perfumeId: "p1", sizeMl: 10 });
    await flushPromises();
    expect(badge(wrapper).exists()).toBe(false);
    expect(live(wrapper).text()).toBe("Cart: no bottles");
    wrapper.unmount();
  });

  it("caps the badge at 99+ and uses Persian digits in Persian", async () => {
    await useNuxtApp().$i18n.setLocale("fa");
    const cart = fresh();
    cart.hydrate();
    const wrapper = await mountSuspended(CartPopover, { route: "/", attachTo: document.body });
    for (let i = 0; i < 20; i += 1) {
      cart.add(detail({ id: `p${i}` }), 10);
      for (let q = 0; q < 4; q += 1) cart.increment({ perfumeId: `p${i}`, sizeMl: 10 });
    }
    await flushPromises();
    expect(cart.totalBottles).toBe(100);
    expect(badge(wrapper).text()).toBe("۹۹+");
    expect(live(wrapper).text()).toBe("سبد خرید: ۱۰۰ بطری");
    wrapper.unmount();
  });

  it("does not announce the stored cart when the page loads", async () => {
    await useNuxtApp().$i18n.setLocale("en");
    fresh().add(detail(), 10);
    const cart = fresh();
    const wrapper = await mountSuspended(CartPopover, { route: "/en", attachTo: document.body });
    cart.hydrate();
    await flushPromises();
    expect(badge(wrapper).text()).toBe("1");
    expect(live(wrapper).text()).toBe("");
    wrapper.unmount();
  });
});
