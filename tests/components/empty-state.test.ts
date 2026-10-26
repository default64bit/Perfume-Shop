import { afterEach, describe, expect, it } from "vitest";
import { h } from "vue";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import EmptyState from "~/components/design-system/EmptyState.vue";
import { axeViolations } from "./support/axe";

const mounted: Array<{ unmount: () => void }> = [];
async function mountState(options: Parameters<typeof mountSuspended>[1] = {}) {
  const wrapper = await mountSuspended(EmptyState, { attachTo: document.body, ...options });
  mounted.push(wrapper);
  return wrapper;
}
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("EmptyState kinds", () => {
  it.each(["addresses", "favorites", "wallet"] as const)("draws the %s kind as a 320 px stack with its icon disc", async (kind) => {
    const wrapper = await mountState({ props: { kind, title: "No items yet", description: "Add one to get started." } });
    expect(wrapper.attributes("data-kind")).toBe(kind);
    expect(wrapper.classes()).toContain("w-80");
    const disc = wrapper.find('[data-slot="empty-state-icon"]');
    expect(disc.exists()).toBe(true);
    expect(disc.classes()).toEqual(expect.arrayContaining(["size-24", "rounded-full", "bg-shop-soft"]));
    expect(disc.attributes("aria-hidden")).toBe("true");
    expect(disc.find("svg").exists()).toBe(true);
    expect(wrapper.find("h2").text()).toBe("No items yet");
    expect(wrapper.find("p").text()).toBe("Add one to get started.");
  });

  it("uses a different glyph for each kind", async () => {
    const glyphs = new Set<string>();
    for (const kind of ["addresses", "favorites", "wallet"] as const) {
      const wrapper = await mountState({ props: { kind, title: "t" } });
      glyphs.add(wrapper.find('[data-slot="empty-state-icon"] svg').html());
    }
    expect(glyphs.size).toBe(3);
  });

  it("renders the action slot below the text, and nothing when there is no action", async () => {
    const withAction = await mountState({
      props: { kind: "addresses", title: "No addresses yet" },
      slots: { actions: () => h("button", { type: "button" }, "Add address") },
    });
    const actions = withAction.find('[data-slot="empty-state-actions"]');
    expect(actions.text()).toBe("Add address");
    const without = await mountState({ props: { kind: "favorites", title: "No favorites yet" } });
    expect(without.find('[data-slot="empty-state-actions"]').exists()).toBe(false);
  });

  it("keeps the generic icon-slot layout when no kind is given", async () => {
    const wrapper = await mountState({
      props: { title: "Your cart is empty" },
      slots: { icon: () => h("svg", { "data-test": "bag" }) },
    });
    expect(wrapper.attributes("data-kind")).toBeUndefined();
    expect(wrapper.find('[data-test="bag"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="empty-state-icon"]').exists()).toBe(false);
  });

  it("lets an icon slot replace the built-in glyph of a kind", async () => {
    const wrapper = await mountState({
      props: { kind: "wallet", title: "No transactions yet" },
      slots: { icon: () => h("svg", { "data-test": "custom" }) },
    });
    expect(wrapper.find('[data-slot="empty-state-icon"] [data-test="custom"]').exists()).toBe(true);
  });

  it.each(["ltr", "rtl"] as const)("has no axe violations in %s", async (dir) => {
    document.documentElement.dir = dir;
    try {
      const wrapper = await mountState({
        props: { kind: "favorites", title: "No favorites yet", description: "Save a perfume from its page." },
        slots: { actions: () => h("button", { type: "button" }, "Browse the shop") },
      });
      expect(await axeViolations(wrapper.element)).toEqual([]);
    } finally {
      document.documentElement.dir = "ltr";
    }
  });
});
