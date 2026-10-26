import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import CartPopover from "~/components/shop/CartPopover.vue";
import { useHeaderOverlayStore } from "~/stores/header-overlay";

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flushPromises();
};
const trigger = (wrapper: Awaited<ReturnType<typeof mount>>) => wrapper.find("button[aria-haspopup]");
const panel = () => document.querySelector('[data-slot="cart-popover-panel"]');
const mounted: { unmount: () => void }[] = [];
async function mount(props: Record<string, unknown> = {}, slots: Record<string, string> = {}) {
  const wrapper = await mountSuspended(CartPopover, { props, slots, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}

describe("cart popover shell", () => {
  beforeEach(() => useHeaderOverlayStore().closeAll());
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
  });

  it("opens from the trigger, exposes aria-expanded and closes on Escape", async () => {
    const wrapper = await mount();
    expect(trigger(wrapper).attributes("aria-expanded")).toBe("false");
    await trigger(wrapper).trigger("click");
    await settle();
    expect(panel()).not.toBeNull();
    expect(trigger(wrapper).attributes("aria-expanded")).toBe("true");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(panel()).toBeNull();
  });

  it("shows the empty state and no badge when the count is zero", async () => {
    const wrapper = await mount({ count: 0, status: "ready" });
    expect(wrapper.find('[data-slot="cart-badge"]').exists()).toBe(false);
    await trigger(wrapper).trigger("click");
    await settle();
    expect(panel()?.querySelector('[data-slot="cart-empty"]')).not.toBeNull();
  });

  it("shows a badge with the count and renders the slot for a filled cart", async () => {
    const wrapper = await mount({ count: 3, status: "ready" }, { default: '<p id="filled">Three lines</p>' });
    expect(wrapper.find('[data-slot="cart-badge"]').text()).toContain("۳"); // Persian digits in the default locale
    await trigger(wrapper).trigger("click");
    await settle();
    expect(panel()?.querySelector("#filled")?.textContent).toBe("Three lines");
    expect(panel()?.querySelector('[data-slot="cart-empty"]')).toBeNull();
  });

  it("shows a skeleton while loading and never flashes the empty state", async () => {
    const wrapper = await mount({ count: 0, status: "loading" });
    await trigger(wrapper).trigger("click");
    await settle();
    expect(panel()?.querySelector('[data-slot="cart-loading"]')).not.toBeNull();
    expect(panel()?.querySelector('[data-slot="cart-empty"]')).toBeNull();
  });

  it("closes when another header overlay opens, and opening it closes the other", async () => {
    const wrapper = await mount();
    const overlays = useHeaderOverlayStore();
    await trigger(wrapper).trigger("click");
    await settle();
    overlays.open("avatar");
    await settle();
    expect(panel()).toBeNull();
    expect(overlays.active).toBe("avatar");
    await trigger(wrapper).trigger("click");
    await settle();
    expect(overlays.active).toBe("cart");
  });
});
