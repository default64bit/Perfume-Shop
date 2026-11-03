import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminRowCard from "~/components/admin/AdminRowCard.vue";
import AdminStatCard from "~/components/admin/AdminStatCard.vue";
import AdminTileCard from "~/components/admin/AdminTileCard.vue";
import AdminViewSwitch from "~/components/admin/AdminViewSwitch.vue";
import type { AdminListView } from "~/components/admin/admin-list-view";
import { axeViolations } from "./support/axe";

// The shared parts of the admin card view (admin-shell spec "Table and card views"): the labelled Table |
// Cards switch, the card list with its empty content and Previous/Next footer, and the three card shapes.
const mounted: { unmount: () => void }[] = [];
// The locale comes from the route prefix (Persian is unprefixed); plain locale roots keep the admin gate out of it.
async function mount(component: object, route = "/en") {
  const wrapper = await mountSuspended(component, { attachTo: document.body, route });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("AdminViewSwitch", () => {
  const Host = (start: AdminListView = "table") =>
    defineComponent({
      setup() {
        const view = ref<AdminListView>(start);
        return () => h("div", [h(AdminViewSwitch, { modelValue: view.value, "onUpdate:modelValue": (next: AdminListView) => (view.value = next) }), h("output", view.value)]);
      },
    });
  const buttons = () => [...document.querySelectorAll<HTMLButtonElement>("[data-slot=view-switch] button")];

  it("is a labelled group of a pressed Table and an unpressed Cards button", async () => {
    await mount(Host());
    expect(document.querySelector("[data-slot=view-switch]")?.getAttribute("aria-label")).toBe("View");
    expect(buttons().map((button) => [button.textContent?.trim(), button.getAttribute("aria-pressed")])).toEqual([
      ["Table", "true"],
      ["Cards", "false"],
    ]);
  });

  it("switches to cards and back, and keeps the chosen view when it is clicked again", async () => {
    const wrapper = await mount(Host());
    buttons()[1]!.click();
    await flushPromises();
    expect(wrapper.find("output").text()).toBe("cards");
    expect(buttons()[1]!.getAttribute("aria-pressed")).toBe("true");
    buttons()[1]!.click();
    await flushPromises();
    expect(wrapper.find("output").text()).toBe("cards");
    buttons()[0]!.click();
    await flushPromises();
    expect(wrapper.find("output").text()).toBe("table");
  });

  it("speaks Persian in fa", async () => {
    await mount(Host(), "/");
    expect(document.querySelector("[data-slot=view-switch]")?.getAttribute("aria-label")).toBe("نمایش");
    expect(buttons().map((button) => button.textContent?.trim())).toEqual(["جدول", "کارت‌ها"]);
  });
});

describe("AdminCardList", () => {
  type Item = { id: string; name: string };
  const items = (count: number, from = 1): Item[] => Array.from({ length: count }, (_, i) => ({ id: `id-${from + i}`, name: `Item ${from + i}` }));
  const Host = (list: Item[], total: number, start = 1) =>
    defineComponent({
      setup() {
        const page = ref(start);
        return () =>
          h("div", [
            h(
              AdminCardList<Item>,
              { items: list, total, pageSize: 20, layout: "rows", label: "Brands", page: page.value, "onUpdate:page": (next: number) => (page.value = next) },
              { default: ({ item }: { item: Item }) => h("span", { class: "card" }, item.name), empty: () => h("p", { class: "empty" }, "No brands match") },
            ),
            h("output", String(page.value)),
          ]);
      },
    });

  it("lists one card per record under the list's name, with the table's footer text", async () => {
    const wrapper = await mount(Host(items(20), 45, 2));
    const list = wrapper.find("ul");
    expect(list.attributes("aria-label")).toBe("Brands");
    expect(wrapper.findAll("li .card")).toHaveLength(20);
    expect(wrapper.text()).toContain("Showing 21–40 of 45");
  });

  it("moves to the previous and next page with the same controls as the table", async () => {
    const wrapper = await mount(Host(items(20), 45, 2));
    await wrapper.find("[data-slot=table-next]").trigger("click");
    expect(wrapper.find("output").text()).toBe("3");
    await wrapper.find("[data-slot=table-previous]").trigger("click");
    expect(wrapper.find("output").text()).toBe("2");
  });

  it("disables Previous on the first page and Next on the last", async () => {
    const wrapper = await mount(Host(items(5), 5));
    expect(wrapper.find("[data-slot=table-previous]").attributes("disabled")).toBeDefined();
    expect(wrapper.find("[data-slot=table-next]").attributes("disabled")).toBeDefined();
  });

  it("shows the empty content and no footer when nothing matches", async () => {
    const wrapper = await mount(Host([], 0));
    expect(wrapper.find("ul").exists()).toBe(false);
    expect(wrapper.find(".empty").text()).toBe("No brands match");
    expect(wrapper.find("[data-slot=table-pagination]").exists()).toBe(false);
  });
});

describe("card shapes", () => {
  it("a row card names the record in a heading, shows its facts as labelled values, and keeps a code left to right", async () => {
    const wrapper = await mount(
      defineComponent({
        render: () =>
          h(AdminRowCard, { title: "WELCOME10", code: true, facts: [{ label: "Usage", value: "3 / 50", hint: "1 pending" }] }, { badges: () => h("span", "Active"), actions: () => h("button", { type: "button" }, "Actions") }),
      }),
    );
    const heading = wrapper.find("h2");
    expect(heading.text()).toBe("WELCOME10");
    expect(heading.attributes("dir")).toBe("ltr");
    expect(wrapper.find("dt").text()).toBe("Usage");
    expect(wrapper.find("dd").text()).toContain("3 / 50");
    expect(wrapper.find("dd").text()).toContain("1 pending");
    expect(wrapper.text()).toContain("Active");
    expect(wrapper.find("button").text()).toBe("Actions");
  });

  it("a stat card with a link makes its name the link to the record", async () => {
    const wrapper = await mount(
      defineComponent({
        render: () => h(AdminStatCard, { title: "Support", to: "/en/admin/roles/r1", metric: { value: "3 of 39", label: "Permissions" }, facts: [{ label: "Members", value: "2" }], footer: "Updated · 1 Nov 2026" }),
      }),
    );
    const link = wrapper.find("h2 a");
    expect(link.text()).toBe("Support");
    expect(link.attributes("href")).toBe("/en/admin/roles/r1");
    expect(wrapper.find("[data-slot=card-metric]").text()).toContain("3 of 39");
    expect(wrapper.text()).toContain("Updated · 1 Nov 2026");
  });

  it("a tile card puts the record's image behind its headline, or the section tint without one", async () => {
    const tile = (image: { url: string; alt: string } | null) =>
      defineComponent({ render: () => h(AdminTileCard, { title: "Autumn sale", headline: "20%", image, facts: [{ label: "Applies to", value: "All products" }] }) });
    const withImage = await mount(tile({ url: "https://media.test/images/autumn.webp", alt: "Autumn banner" }));
    const img = withImage.find("[data-slot=tile-top] img");
    expect(img.attributes("src")).toBe("https://media.test/images/autumn.webp");
    expect(img.attributes("alt")).toBe("Autumn banner");
    expect(withImage.find("[data-slot=tile-top]").text()).toBe("20%");
    withImage.unmount();
    mounted.length = 0;
    const without = await mount(tile(null));
    expect(without.find("[data-slot=tile-top] img").exists()).toBe(false);
    expect(without.find("[data-slot=tile-top]").classes().join(" ")).toContain("--admin-hue");
  });

  it("has no axe violations for a list of each card shape", async () => {
    await mount(
      defineComponent({
        render: () =>
          h("main", [
            h("h1", "Cards"),
            h(AdminCardList<{ id: string }>, { items: [{ id: "a" }], total: 1, pageSize: 20, layout: "stats", label: "Cards" }, {
              default: () => [
                h(AdminRowCard, { title: "Dior", facts: [{ label: "Perfumes", value: "3" }] }),
                h(AdminStatCard, { title: "Rose", subtitle: "رز", metric: { value: "4", label: "Perfumes" } }),
                h(AdminTileCard, { title: "Sale", headline: "20%", image: null, facts: [] }),
              ],
            }),
          ]),
      }),
    );
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
