import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import CartPopover from "~/components/shop/CartPopover.vue";
import PerfumeDetailView from "~/components/shop/PerfumeDetailView.vue";
import { useCartMotionStore } from "~/stores/cart-motion";
import { useCartStore } from "~/stores/cart";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

const detail = (over: Partial<PerfumeDetail> = {}): PerfumeDetail => ({
  id: "p1", slug: "royal", name: { fa: "رویال", en: "Royal" }, description: { fa: "d", en: "d" }, brand: { fa: "b", en: "b" },
  gender: "both", temperature: "warm", notes: [], occasions: [], detailRows: [],
  images: [{ url: "https://m/a.webp", alt: { fa: "ع", en: "pic" }, width: 600, height: 800 }],
  sizes: [{ ml: 10, priceToman: 180_000, listPriceToman: 180_000 }, { ml: 30, priceToman: 450_000, listPriceToman: 450_000 }],
  promotion: null, unavailable: false, rating: { average: null, count: 0 }, ...over,
});

interface FakeAnimation { onfinish: (() => void) | null; oncancel: (() => void) | null; keyframes: unknown }
let animations: FakeAnimation[] = [];
function installAnimate() {
  (Element.prototype as unknown as { animate: unknown }).animate = function (keyframes: unknown) {
    const animation: FakeAnimation = { onfinish: null, oncancel: null, keyframes };
    animations.push(animation);
    return animation;
  };
}
const setReduced = (on: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: on && query.includes("prefers-reduced-motion"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
const rect = (left: number, top: number, w: number, h: number) => ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

describe("add to cart control and motion", () => {
  const mounted: { unmount: () => void }[] = [];
  beforeEach(async () => {
    localStorage.clear();
    toastError.mockClear();
    animations = [];
    const cart = useCartStore();
    cart.$reset();
    cart.hydrated = true;
    useCartMotionStore().$reset();
    installAnimate();
    setReduced(false);
    await useNuxtApp().$i18n.setLocale("en");
  });
  afterEach(async () => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
    delete (Element.prototype as unknown as { animate?: unknown }).animate;
    await useNuxtApp().$i18n.setLocale("fa");
  });

  async function mountPair(d = detail()) {
    const header = await mountSuspended(CartPopover, { route: "/en", attachTo: document.body });
    const view = await mountSuspended(PerfumeDetailView, { props: { detail: d }, route: "/en/perfume/royal", attachTo: document.body });
    mounted.push(header, view);
    await flushPromises();
    // Layout: the gallery on the left, the cart control top right.
    vi.spyOn(document.querySelector("[data-slot='perfume-gallery']")!, "getBoundingClientRect").mockReturnValue(rect(100, 300, 400, 400));
    vi.spyOn(document.querySelector("[data-cart-target]")!, "getBoundingClientRect").mockReturnValue(rect(1300, 20, 44, 44));
    return { header, view };
  }
  const add = (view: Awaited<ReturnType<typeof mountPair>>["view"]) => view.get("[data-slot='perfume-add-to-cart']").trigger("click");
  const badge = () => document.querySelector("[data-slot='cart-badge']");
  const flights = () => document.querySelectorAll("[data-slot='cart-flight']");

  it("adds the selected size at the detail's price with no toast and no dialog", async () => {
    const { view } = await mountPair();
    await view.findAll("input[type='radio']")[1]!.setValue(true);
    await add(view);
    expect(useCartStore().lines).toMatchObject([{ perfumeId: "p1", sizeMl: 30, unitPriceToman: 450_000, quantity: 1 }]);
    expect(toastError).not.toHaveBeenCalled();
    expect(document.querySelector("[data-slot='cart-popover-panel']")).toBeNull();
  });

  it("flies a 72 px thumbnail of the primary image, aria-hidden and inert, and removes it when it lands", async () => {
    const { view } = await mountPair();
    await add(view);
    expect(flights()).toHaveLength(1);
    const ghost = flights()[0] as HTMLImageElement;
    expect(ghost.getAttribute("src")).toBe("https://m/a.webp");
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    expect(ghost.style.pointerEvents).toBe("none");
    expect(ghost.style.width).toBe("72px");
    expect(Number(ghost.style.zIndex)).toBeGreaterThan(50);
    const frames = animations[0]!.keyframes as { transform: string }[];
    expect(frames[0]!.transform).toContain("translate(264.00px, 464.00px)"); // image centre (300,500) minus 36
    expect(frames.at(-1)!.transform).toContain("translate(1286.00px, 6.00px)"); // cart centre (1322,42) minus 36
    animations[0]!.onfinish!();
    expect(flights()).toHaveLength(0);
  });

  it("counts the bottle at the moment of landing, not at the click, and rings the bell with eight sparkles", async () => {
    const { view } = await mountPair();
    await add(view);
    await flushPromises();
    expect(useCartStore().totalBottles).toBe(1);
    expect(badge()).toBeNull(); // still in the air
    animations[0]!.onfinish!();
    await flushPromises();
    expect(badge()?.textContent?.trim()).toBe("1");
    expect(document.querySelectorAll("[data-slot='cart-sparkle']")).toHaveLength(8);
    // The bell is the second animation started (after the flight), then eight sparkles.
    expect(animations).toHaveLength(1 + 1 + 8);
  });

  it("plays one flight per click and reaches 3 as they land", async () => {
    const { view } = await mountPair();
    await add(view);
    await add(view);
    await add(view);
    expect(flights()).toHaveLength(3);
    expect(useCartStore().lines[0]!.quantity).toBe(3);
    animations[0]!.onfinish!();
    await flushPromises();
    expect(badge()?.textContent?.trim()).toBe("1");
    animations.filter((a) => a.onfinish).slice(1, 3).forEach((a) => a.onfinish!());
    await flushPromises();
    expect(badge()?.textContent?.trim()).toBe("3");
  });

  it("plays no flight and toasts for a rejected add (maximum)", async () => {
    const { view } = await mountPair();
    const cart = useCartStore();
    for (let i = 0; i < 5; i += 1) cart.add(detail(), 10);
    await add(view);
    expect(flights()).toHaveLength(0);
    expect(animations).toHaveLength(0);
    expect(toastError).toHaveBeenCalledWith("Maximum 5 per bottle size");
    expect(cart.lines[0]!.quantity).toBe(5);
  });

  it("shows only a disabled Unavailable button for an unavailable perfume, which cannot add", async () => {
    const { view } = await mountPair(detail({ unavailable: true }));
    expect(view.find("[data-slot='perfume-add-to-cart']").exists()).toBe(false);
    expect(view.get("[data-slot='perfume-unavailable-button']").attributes("disabled")).toBeDefined();
  });

  describe("reduced motion", () => {
    it("flies, rings and sparkles nothing: the counter changes at once with a brief colour ring", async () => {
      setReduced(true);
      const { view } = await mountPair();
      await add(view);
      await flushPromises();
      expect(flights()).toHaveLength(0);
      expect(animations).toHaveLength(0);
      expect(document.querySelectorAll("[data-slot='cart-sparkle']")).toHaveLength(0);
      expect(badge()?.textContent?.trim()).toBe("1");
      expect(badge()?.getAttribute("data-ring")).toBe("true");
      expect(useCartMotionStore().inflight).toBe(0);
    });

    it("still announces the new count in the live region", async () => {
      setReduced(true);
      const { view, header } = await mountPair();
      await add(view);
      await flushPromises();
      expect(header.get("[data-slot='cart-live']").text()).toBe("Cart: 1 bottle");
    });

    it("drops the ring after a moment", async () => {
      vi.useFakeTimers();
      try {
        setReduced(true);
        const motion = useCartMotionStore();
        motion.ring();
        expect(motion.ringAt).toBeGreaterThan(0);
        vi.advanceTimersByTime(700);
        expect(motion.ringAt).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("falls back to the instant counter when no cart control has a box on screen", async () => {
    const { view } = await mountPair();
    vi.mocked(document.querySelector("[data-cart-target]")!.getBoundingClientRect).mockReturnValue(rect(0, 0, 0, 0));
    await add(view);
    await flushPromises();
    expect(flights()).toHaveLength(0);
    expect(badge()?.textContent?.trim()).toBe("1");
  });
});
