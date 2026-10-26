import { describe, expect, it } from "vitest";
import { h } from "vue";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { axeViolations } from "./support/axe";
import ShopButton from "~/components/design-system/ShopButton.vue";
import { Button } from "@/components/ui/button";

describe("button loading state", () => {
  it("keeps the label in layout and overlays a spinner, so size cannot change", async () => {
    const idle = await mountSuspended(ShopButton, { slots: { default: "Send code" } });
    const busy = await mountSuspended(ShopButton, { props: { loading: true }, slots: { default: "Send code" } });
    expect(idle.find('[data-slot="button-spinner"]').exists()).toBe(false);
    const spinner = busy.find('[data-slot="button-spinner"]');
    expect(spinner.exists()).toBe(true);
    expect(spinner.classes()).toContain("animate-spin");
    expect(spinner.classes()).toContain("absolute");
    // The label is still rendered (invisible), which is what reserves the width and height.
    expect(busy.text()).toContain("Send code");
    expect(busy.find('[data-slot="button-label"]').classes()).toContain("invisible");
  });

  it("is disabled and aria-busy while loading, and ignores clicks", async () => {
    let clicks = 0;
    const busy = await mountSuspended(ShopButton, { props: { loading: true }, attrs: { onClick: () => (clicks += 1) } });
    expect(busy.attributes("disabled")).toBeDefined();
    expect(busy.attributes("aria-busy")).toBe("true");
    await busy.trigger("click");
    expect(clicks).toBe(0);
  });

  it("lets a caller's height class replace the default height", async () => {
    const wrapper = await mountSuspended(ShopButton, { attrs: { class: "h-11.5 w-full" } });
    expect(wrapper.classes()).toContain("h-11.5");
    expect(wrapper.classes()).not.toContain("h-10.25");
  });

  it("gives the shadcn Button the same loading behavior", async () => {
    const busy = await mountSuspended(Button, { props: { loading: true }, slots: { default: "Save" } });
    expect(busy.attributes("disabled")).toBeDefined();
    expect(busy.attributes("aria-busy")).toBe("true");
    expect(busy.find('[data-slot="button-spinner"]').exists()).toBe(true);
    expect(busy.text()).toContain("Save");
  });
});

describe("button variants", () => {
  it("is the primary pill by default", async () => {
    const wrapper = await mountSuspended(ShopButton, { slots: { default: "Save" } });
    expect(wrapper.attributes("data-variant")).toBe("primary");
    expect(wrapper.classes()).toContain("bg-shop-inverse");
  });

  it("draws the outline variant with the card fill and a border instead of the inverse fill", async () => {
    const wrapper = await mountSuspended(ShopButton, { props: { variant: "outline" }, slots: { default: "Add address" } });
    expect(wrapper.attributes("data-variant")).toBe("outline");
    expect(wrapper.classes()).toEqual(expect.arrayContaining(["bg-shop-surface", "text-shop-ink", "border", "border-shop-line"]));
    expect(wrapper.classes()).not.toContain("bg-shop-inverse");
    expect(wrapper.classes()).not.toContain("text-shop-inverse-ink");
  });

  it("keeps loading and disabled behavior in the outline variant", async () => {
    let clicks = 0;
    const busy = await mountSuspended(ShopButton, {
      props: { variant: "outline", loading: true },
      slots: { default: "Add address" },
      attrs: { onClick: () => (clicks += 1) },
    });
    expect(busy.attributes("disabled")).toBeDefined();
    expect(busy.attributes("aria-busy")).toBe("true");
    expect(busy.find('[data-slot="button-spinner"]').exists()).toBe(true);
    await busy.trigger("click");
    expect(clicks).toBe(0);
    const off = await mountSuspended(ShopButton, { props: { variant: "outline", disabled: true }, slots: { default: "Add address" } });
    expect(off.attributes("disabled")).toBeDefined();
  });

  it("renders an optional leading icon before the label, hidden from assistive technology", async () => {
    const wrapper = await mountSuspended(ShopButton, {
      props: { variant: "outline" },
      slots: { icon: () => h("svg", { "data-test": "plus" }), default: "Add address" },
    });
    const icon = wrapper.find('[data-slot="button-icon"]');
    expect(icon.exists()).toBe(true);
    expect(icon.attributes("aria-hidden")).toBe("true");
    expect(icon.find('[data-test="plus"]').exists()).toBe(true);
    const label = wrapper.find('[data-slot="button-label"]');
    expect(label.element.contains(icon.element)).toBe(true);
    expect(label.text()).toBe("Add address");
    expect(label.element.firstElementChild).toBe(icon.element);
  });

  it("has no icon wrapper when no icon is given", async () => {
    const wrapper = await mountSuspended(ShopButton, { slots: { default: "Save" } });
    expect(wrapper.find('[data-slot="button-icon"]').exists()).toBe(false);
  });
});

describe("button accessibility", () => {
  it.each([
    ["ltr", false],
    ["rtl", true],
  ] as const)("has no axe violations for either variant, with an icon and while loading (%s, dark=%s)", async (dir, dark) => {
    document.documentElement.dir = dir;
    document.documentElement.classList.toggle("dark", dark);
    try {
      for (const props of [{ variant: "primary" }, { variant: "outline" }, { variant: "outline", loading: true }, { variant: "outline", disabled: true }] as const) {
        const wrapper = await mountSuspended(ShopButton, {
          props,
          slots: { icon: () => h("svg", { viewBox: "0 0 24 24" }), default: "Add address" },
          attachTo: document.body,
        });
        expect(await axeViolations(wrapper.element)).toEqual([]);
        wrapper.unmount();
      }
    } finally {
      document.documentElement.dir = "ltr";
      document.documentElement.classList.remove("dark");
    }
  });
});

