import { describe, expect, it } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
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
