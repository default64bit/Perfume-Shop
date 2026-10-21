import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import ShopPriceRange from "~/components/shop/ShopPriceRange.vue";

const bounds = { min: 100_000, max: 400_000 };
const mounted: { unmount: () => void }[] = [];

async function mount(props: { range?: [number, number]; route?: string } = {}) {
  const wrapper = await mountSuspended(ShopPriceRange, { props: { bounds, range: props.range ?? [100_000, 400_000] }, route: props.route ?? "/en", attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}
const thumbs = (w: Awaited<ReturnType<typeof mount>>) => w.findAll("[role='slider']");
// A real key press goes to the focused knob; Reka picks the knob to move from the last focus.
const press = async (thumb: ReturnType<Awaited<ReturnType<typeof mount>>["findAll"]>[number], key: string) => {
  await thumb.trigger("focus");
  await thumb.trigger("keydown", { key });
};

describe("ShopPriceRange", () => {
  afterEach(async () => {
    vi.useRealTimers();
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("has two named knobs with the bounds, the step and the amount with its unit", async () => {
    const wrapper = await mount({ range: [150_000, 250_000] });
    const [low, high] = thumbs(wrapper);
    expect(low!.attributes("aria-label")).toBe("Minimum price");
    expect(high!.attributes("aria-label")).toBe("Maximum price");
    expect([low!.attributes("aria-valuenow"), low!.attributes("aria-valuemin"), low!.attributes("aria-valuemax")]).toEqual(["150000", "100000", "400000"]);
    expect(low!.attributes("aria-valuetext")).toBe("150,000 Toman");
    expect(high!.attributes("aria-valuetext")).toBe("250,000 Toman");
    expect(wrapper.get("[data-slot='shop-price-low']").text()).toBe("150,000 Toman");
    expect(wrapper.get("[data-slot='shop-price-high']").text()).toBe("250,000 Toman");
  });

  it("shows Persian digits and تومان in Persian", async () => {
    const wrapper = await mount({ range: [150_000, 400_000], route: "/" });
    expect(wrapper.get("[data-slot='shop-price-low']").text()).toBe("۱۵۰٬۰۰۰ تومان");
    expect(thumbs(wrapper)[0]!.attributes("aria-label")).toBe("کمترین قیمت");
  });

  it("moves a knob by one 10,000 step per arrow key and shows it at once, but commits only after 300 ms of quiet", async () => {
    const wrapper = await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const [low] = thumbs(wrapper);
    await press(low!, "ArrowRight");
    await press(low!, "ArrowRight");
    expect(wrapper.get("[data-slot='shop-price-low']").text()).toBe("120,000 Toman");
    vi.advanceTimersByTime(299);
    expect(wrapper.emitted("commit")).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(wrapper.emitted("commit")).toEqual([[[120_000, 400_000]]]);
  });

  it("restarts the wait with every key press and commits only the final position once", async () => {
    const wrapper = await mount();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const [, high] = thumbs(wrapper);
    await press(high!, "ArrowLeft");
    vi.advanceTimersByTime(200);
    await press(high!, "ArrowLeft");
    vi.advanceTimersByTime(200);
    expect(wrapper.emitted("commit")).toBeUndefined();
    vi.advanceTimersByTime(100);
    expect(wrapper.emitted("commit")).toEqual([[[100_000, 380_000]]]);
  });

  it("jumps a knob to its end with Home and End", async () => {
    const wrapper = await mount({ range: [150_000, 250_000] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const [low, high] = thumbs(wrapper);
    await press(low!, "Home");
    await press(high!, "End");
    vi.advanceTimersByTime(300);
    expect(wrapper.emitted("commit")).toEqual([[[100_000, 400_000]]]);
  });

  it("follows the range from the URL and drops a pending commit when it changes (Clear all, Back)", async () => {
    const wrapper = await mount({ range: [150_000, 250_000] });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await press(thumbs(wrapper)[0]!, "ArrowRight");
    await wrapper.setProps({ range: [100_000, 400_000] });
    vi.advanceTimersByTime(500);
    expect(wrapper.emitted("commit")).toBeUndefined();
    expect(wrapper.get("[data-slot='shop-price-low']").text()).toBe("100,000 Toman");
    expect(wrapper.get("[data-slot='shop-price-high']").text()).toBe("400,000 Toman");
  });
});
